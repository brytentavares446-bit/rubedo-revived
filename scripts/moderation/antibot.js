import { world, system, InputPermissionCategory } from "@minecraft/server";
import { ModalFormData } from "@minecraft/server-ui";
import { LIVE, ANTI_BOT, PREFIX } from "../config.js";
import { Table } from "../core/db.js";
import { isStaff, isValid, alertStaff, kick } from "../core/utils.js";
import { ban } from "./ban.js";

/**
 * Anti-Bot (Rubedo Settings → Nerd Settings → General; off by default)
 * --------------------------------------------------------------------------
 * Some bots connect to a world, never spawn in (so they aren't in the player
 * list) and spam ads in chat.
 * - Join without spawning: kicked after ANTI_BOT.spawnSeconds.
 * - CAPTCHA: a new player types a 4-digit code (a form, or chat on the beta
 *   build) before they can move, break, place or chat. Wrong ANTI_BOT.tries
 *   times, or ANTI_BOT.captchaSeconds pass: kicked. Staff skip it, and each
 *   player only does it once.
 * - Chatting before ever spawning (beta build): banned forever.
 * --------------------------------------------------------------------------
 */

/** Players who solved the CAPTCHA, by id */
const db_captcha = new Table("captcha");

/** Connected but not spawned yet: id → { name, at } */
const notSpawned = new Map();
/** Waiting on the CAPTCHA: id → { code, tries, until, showing } */
const pending = new Map();

world.afterEvents.playerJoin?.subscribe(({ playerId, playerName }) => {
  notSpawned.set(playerId, { name: playerName, at: system.currentTick });
});
world.afterEvents.playerLeave.subscribe(({ playerId }) => {
  notSpawned.delete(playerId);
  pending.delete(playerId);
});

world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (!initialSpawn) return;
  notSpawned.delete(player.id);
  if (!LIVE.antiBot || isStaff(player) || db_captcha.get(player.id)) return;
  const code = String(1000 + Math.floor(Math.random() * 9000));
  pending.set(player.id, { code, tries: 0, until: system.currentTick + ANTI_BOT.captchaSeconds * 20, showing: false });
  setMovement(player, false);
  player.sendMessage(`${PREFIX} §eWelcome! To prove you're not a bot, type §f§l${code}§r§e${chatAnswers() ? " in chat or" : ""} in the box that pops up.`);
});

/** On the beta build the code can also be typed in chat */
function chatAnswers() {
  return !!(/** @type {any} */ (world.beforeEvents).chatSend);
}

/** @param {import("@minecraft/server").Player} player @param {boolean} on */
function setMovement(player, on) {
  try {
    player.inputPermissions.setPermissionCategory(InputPermissionCategory.Movement, on);
  } catch {}
}

/** Still has to solve the CAPTCHA? @param {import("@minecraft/server").Player} player */
export function captchaPending(player) {
  return pending.has(player.id);
}

/**
 * Check an answer. Returns true when solved.
 * @param {import("@minecraft/server").Player} player @param {string} answer
 */
function answer(player, answer) {
  const p = pending.get(player.id);
  if (!p) return true;
  if (answer.trim() === p.code) {
    pending.delete(player.id);
    db_captcha.set(player.id, { name: player.name, at: Date.now() });
    setMovement(player, true);
    player.sendMessage(`${PREFIX} §a✔ Thanks! Have fun.`);
    return true;
  }
  if (++p.tries >= ANTI_BOT.tries) {
    pending.delete(player.id);
    alertStaff(`§e${player.name}§7 was kicked: got the CAPTCHA wrong ${p.tries} times §8(Anti-Bot)`);
    kick(player, ["§cYou didn't pass the CAPTCHA.", "§7Rejoin and type the code you're shown."]);
    return false;
  }
  player.sendMessage(`${PREFIX} §cWrong code. Type §f§l${p.code}§r§c (${ANTI_BOT.tries - p.tries} tries left).`);
  return false;
}

/** @param {import("@minecraft/server").Player} player */
function showForm(player) {
  const p = pending.get(player.id);
  if (!p || p.showing) return;
  p.showing = true;
  new ModalFormData()
    .title("Are you a bot?")
    .textField(`Type this code to play: §l${p.code}`, "1234")
    .show(/** @type {any} */ (player))
    .then((res) => {
      p.showing = false;
      if (res.canceled || !res.formValues) return; // shown again in a moment
      answer(player, String(res.formValues[0] ?? ""));
    })
    .catch(() => {
      p.showing = false;
    });
}

/**
 * Chat (beta build). Returns true if the message was handled here and must
 * be cancelled. @param {import("@minecraft/server").Player} sender @param {string} message
 */
export function antiBotChat(sender, message) {
  if (!LIVE.antiBot) return false;
  // Chatting without ever spawning in: a bot
  if (notSpawned.has(sender.id)) {
    const name = notSpawned.get(sender.id)?.name ?? sender.name;
    notSpawned.delete(sender.id);
    system.run(() => {
      try {
        ban(sender, null, "Bot: chatted without spawning in", "Rubedo Anti-Bot");
      } catch {}
      kick(/** @type {any} */ ({ name }), ["§cBots aren't allowed here."]);
      alertStaff(`§e${name}§7 was §cbanned forever§7: chatted without spawning in (a bot) §8(Anti-Bot)`);
    });
    return true;
  }
  if (!pending.has(sender.id)) return false;
  system.run(() => answer(sender, message));
  return true;
}

// Can't break, place or use blocks until solved
world.beforeEvents.playerBreakBlock.subscribe((ev) => {
  if (pending.has(ev.player.id)) ev.cancel = true;
});
/** @type {any} */ (world.beforeEvents).playerPlaceBlock?.subscribe((/** @type {any} */ ev) => {
  if (pending.has(ev.player.id)) ev.cancel = true;
});
world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
  if (pending.has(ev.player.id)) ev.cancel = true;
});

system.runInterval(() => {
  const now = system.currentTick;
  if (!LIVE.antiBot) {
    // Turned off: let everyone waiting go
    for (const id of pending.keys()) {
      const p = world.getPlayers().find((x) => x.id === id);
      if (p) setMovement(p, true);
    }
    pending.clear();
    return;
  }
  // Connected but never spawned: kick by name
  for (const [id, j] of notSpawned) {
    if (now - j.at < ANTI_BOT.spawnSeconds * 20) continue;
    notSpawned.delete(id);
    if (world.getPlayers().some((p) => p.id === id)) continue;
    kick(/** @type {any} */ ({ name: j.name }), ["§cYou didn't load into the world in time.", "§7Rejoin if you're a real player."], undefined, () =>
      alertStaff(`§e${j.name}§7 was kicked: joined but never spawned in (likely a bot) §8(Anti-Bot)`),
    );
  }
  // CAPTCHA: show the box again, kick after the time limit
  for (const player of world.getPlayers()) {
    const p = pending.get(player.id);
    if (!p || !isValid(player)) continue;
    if (now > p.until) {
      pending.delete(player.id);
      alertStaff(`§e${player.name}§7 was kicked: didn't solve the CAPTCHA in time §8(Anti-Bot)`);
      kick(player, ["§cYou didn't solve the CAPTCHA in time.", "§7Rejoin and type the code you're shown."]);
      continue;
    }
    player.onScreenDisplay?.setActionBar(`§eType §f§l${p.code}§r§e to play`);
    showForm(player);
  }
}, 40);
