import { world, system, Player, CustomCommandParamType as T, CustomCommandSource } from "@minecraft/server";
import { antiBotChat } from "./moderation/antibot.js";
import { LIVE } from "./config.js";
import { rankTag } from "./moderation/roles.js";
import { isUnlocked } from "./core/unlock.js";
import { BETA } from "./core/beta.js";
import { moduleOn, exempt, flag } from "./core/utils.js";
import { toMs } from "./core/time.js";
import { getMute } from "./moderation/mute.js";
import { checkSpam } from "./moderation/spam.js";
import { getChatMode, sendToChannel } from "./moderation/chatmode.js";
import { COMMANDS, ENUMS, execute, usage, canUse, bestExample } from "./commands.js";
import { PROFANITY } from "./lang/profanity.js";

/*
|--------------------------------------------------------------------------
| Chat (beta API: world.beforeEvents.chatSend)
|--------------------------------------------------------------------------
| 1. "-" commands, parsed like original Rubedo: arguments split on spaces,
|    "quoted strings" stay together. A final text argument (like a reason)
|    takes the rest of the message, so quotes are optional there.
| 2. Mutes (commands still work while muted, like the original).
| 3. Staff/admin chat channels (-chat).
| 4. Optional profanity filter (module "chatFilter", off by default).
*/

/** Lookup table: "region permission set" -> command */
const PATHS = new Map();
for (const cmd of COMMANDS) {
  PATHS.set(cmd.name, cmd);
  for (const alias of cmd.aliases ?? []) PATHS.set(alias, cmd);
}
const MAX_PATH_WORDS = Math.max(...[...PATHS.keys()].map((k) => k.split(" ").length));

/** Split chat into arguments, keeping "quoted strings" together */
export function tokenize(text) {
  return (text.match(/"[^"]*"|\S+/g) ?? []).map((t) => t.replace(/^"(.*)"$/, "$1"));
}

/**
 * Find the player a chat command means, starting at tokens[i]. The name can
 * be typed in full (spaces and all, no quotes needed), or just the start of
 * it: "-kick Talk" finds "Talking Ben3117". If the start fits more than one
 * player, it asks for more instead of guessing.
 * @param {string[]} tokens @param {number} i
 * @returns {{players: Player[], used: number} | {error: string}}
 */
export function resolvePlayer(tokens, i) {
  const online = world.getPlayers();
  const max = Math.min(5, tokens.length - i);
  const cand = (/** @type {number} */ n) => tokens.slice(i, i + n).join(" ").replace(/^@/, "").toLowerCase();
  // 1. Full name, longest first ("Talking Ben3117 griefing" → "Talking Ben3117")
  for (let n = max; n >= 1; n--) {
    const found = online.filter((p) => p.name.toLowerCase() === cand(n));
    if (found.length) return { players: found, used: n };
  }
  // 2. The start of a name ("Talk" or "talking b")
  for (let n = max; n >= 1; n--) {
    const c = cand(n);
    if (c.length < 2) continue;
    const found = online.filter((p) => p.name.toLowerCase().startsWith(c));
    if (found.length === 1) return { players: found, used: n };
    if (found.length > 1) return { error: `"${tokens.slice(i, i + n).join(" ")}" matches ${found.length} players: ${found.map((p) => p.name).join(", ")}. Type more of the name.` };
  }
  // 3. Part of a name, 3+ letters ("ben31")
  const c1 = cand(1);
  if (c1.length >= 3) {
    const found = online.filter((p) => p.name.toLowerCase().includes(c1));
    if (found.length === 1) return { players: found, used: 1 };
    if (found.length > 1) return { error: `"${tokens[i]}" matches ${found.length} players: ${found.map((p) => p.name).join(", ")}. Type more of the name.` };
  }
  return { error: `Player "${tokens[i]}" is not online` };
}

/**
 * Convert chat tokens to typed arguments for a command.
 * @returns {{args: any[]} | {error: string}}
 */
function parseArgs(cmd, tokens, sender) {
  const params = [...(cmd.mandatory ?? []).map((p) => [...p, false]), ...(cmd.optional ?? []).map((p) => [...p, true])];
  const args = [];
  let i = 0;
  for (let pi = 0; pi < params.length; pi++) {
    const [name, type, optional] = params[pi];
    const isLast = pi === params.length - 1;
    let tok = tokens[i];
    if (tok === undefined) {
      if (optional) break;
      return { error: `Missing <${name.replace("rubedo:", "")}>` };
    }
    switch (type) {
      case T.PlayerSelector: {
        if (tok === "@s") args.push([sender]);
        else if (tok === "@a") args.push(world.getPlayers());
        else {
          const res = resolvePlayer(tokens, i);
          if ("error" in res) return { error: res.error };
          args.push(res.players);
          i += res.used - 1;
        }
        break;
      }
      case T.Integer:
        if (!/^-?\d+$/.test(tok)) return { error: `"${tok}" is not a whole number (${name})` };
        args.push(parseInt(tok));
        break;
      case T.Float:
        if (isNaN(Number(tok))) return { error: `"${tok}" is not a number (${name})` };
        args.push(Number(tok));
        break;
      case T.Boolean:
        if (!/^(true|false)$/i.test(tok)) return { error: `${name} must be true or false` };
        args.push(tok.toLowerCase() === "true");
        break;
      case T.Enum: {
        const values = ENUMS[name] ?? [];
        const match = values.find((v) => v.toLowerCase() === tok.toLowerCase());
        if (match) args.push(match);
        // time units also accept the original's short forms: mins, hrs, d, ...
        else if (name === "rubedo:timeunit" && toMs(1, tok)) args.push(tok.toLowerCase());
        else return { error: `"${tok}" must be one of: ${values.join(", ")}` };
        break;
      }
      default: // String: the last one takes the rest of the message
        if (isLast && tokens.length > i + 1) {
          args.push(tokens.slice(i).join(" "));
          i = tokens.length;
          continue;
        }
        args.push(tok);
    }
    i++;
  }
  return { args };
}

/** @param {Player} sender @param {string} message */
function handleCommand(sender, message) {
  const tokens = tokenize(message.slice(LIVE.chatPrefix.length).trim());
  if (!tokens.length) return;

  // Longest matching path wins: "region permission set" before "region"
  let cmd;
  let used = 0;
  for (let n = Math.min(MAX_PATH_WORDS, tokens.length); n >= 1 && !cmd; n--) {
    cmd = PATHS.get(tokens.slice(0, n).join(" ").toLowerCase());
    if (cmd) used = n;
  }
  const origin = /** @type {import("@minecraft/server").CustomCommandOrigin} */ ({
    sourceType: CustomCommandSource.Entity,
    sourceEntity: sender,
    initiator: sender,
  });
  const send = (msg) => system.run(() => sender.sendMessage(msg));

  // Like the original, non-staff don't learn that staff commands exist
  if (!cmd || !canUse(cmd, origin)) return send(`§cUnknown command: ${tokens[0]}. Please check that the command exists and that you have permission to use it. Type ${LIVE.chatPrefix}help`);

  const parsed = parseArgs(cmd, tokens.slice(used), sender);
  if ("error" in parsed) {
    const ex = bestExample(cmd);
    return send(`§c${parsed.error}\n§7Usage: §f${usage(cmd)}${ex ? `\n§7Example: ${ex}` : ""}${cmd.examples ? `\n§7More: §f${LIVE.chatPrefix}examples ${cmd.name}` : ""}`);
  }

  const result = execute(cmd, origin, parsed.args);
  if (result?.message) send(result.message);
}

const PROFANITY_RE = new RegExp(
  `(^|[^\\p{L}\\d])(${PROFANITY.map((w) => w.trim()).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})($|[^\\p{L}\\d])`,
  "iu",
);

if (BETA.chat) {
  /** @type {any} */ (world.beforeEvents).chatSend.subscribe((data) => {
    const { sender, message } = data;
    // Until /function rubedo/start, Rubedo doesn't touch chat at all:
    // "-" messages are just normal chat, no commands, filters or ranks.
    if (!isUnlocked()) return;

    // 0. Anti-Bot: bots that never spawned, and players still on the CAPTCHA
    if (antiBotChat(sender, message)) {
      data.cancel = true;
      return;
    }

    // 1. Commands
    if (message.startsWith(LIVE.chatPrefix)) {
      data.cancel = true;
      try {
        handleCommand(sender, message);
      } catch (e) {
        console.warn(`[Rubedo] chat command error: ${e}`);
      }
      return;
    }

    // 2. Mutes
    const muteData = getMute(sender);
    if (muteData) {
      data.cancel = true;
      system.run(() => sender.sendMessage("§cYou are muted and cannot send messages, please try again later"));
      return;
    }

    // 3. Spam and slow mode (staff aren't limited)
    const spam = checkSpam(sender, message);
    if (spam) {
      data.cancel = true;
      system.run(() => sender.sendMessage(spam));
      return;
    }

    // 4. Staff / admin chat channels
    const mode = getChatMode(sender);
    if (mode !== "normal") {
      data.cancel = true;
      system.run(() => sendToChannel(sender, mode, message));
      return;
    }

    // 5. Profanity filter
    if (moduleOn("chatFilter") && !exempt(sender, "chatFilter") && PROFANITY_RE.test(message)) {
      data.cancel = true;
      system.run(() => sender.sendMessage("§cYour message was blocked by the chat filter"));
      flag(sender, "chatFilter", "blocked message");
      return;
    }

    // 6. Role in front of the name: "[Owner] <Steve> hi"
    const rank = LIVE.showRolesInChat ? rankTag(sender) : "";
    if (rank) {
      data.cancel = true;
      const line = `${rank}§r <${sender.name}> ${message}`;
      system.run(() => world.sendMessage(line));
    }
  });
}
