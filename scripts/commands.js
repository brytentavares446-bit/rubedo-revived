import { system, world, CommandPermissionLevel, CustomCommandParamType as T, CustomCommandStatus, CustomCommandSource, Player } from "@minecraft/server";
import { MODULES, VERSION, PREFIX, LIVE } from "./config.js";
import { db_bans, db_mutes, db_settings, TABLES } from "./core/db.js";
import { db_items, saveItem, deserializeItem } from "./core/itemdb.js";
import { toMs, formatMs, TIME_UNITS } from "./core/time.js";
import { isStaff, kick, flagLog, getViolations, clearViolations, moduleOn, alertAdmins } from "./core/utils.js";
import { CHAT_MODES, setChatMode, toggleChatMode } from "./moderation/chatmode.js";
import { BETA, betaSummary, getTPS } from "./core/beta.js";
import { ban, unban } from "./moderation/ban.js";
import { mute, unmute, MUTE_SUPPORTED } from "./moderation/mute.js";
import { freeze, unfreeze } from "./moderation/freeze.js";
import { createRegion, getAllRegions, regionAt, removeRegionAt, setRegionPermission, PERMISSION_KEYS } from "./moderation/region.js";
import { toggleSpectate } from "./moderation/spectate.js";
import { showInventory, inventoryLines } from "./moderation/inv.js";
import { op, deop, deopBlocked, listStaff, canOp, canPunish } from "./moderation/staff.js";
import { giveGuiItem, openGui } from "./gui/chestgui.js";
import { openSettingsMenu } from "./gui/menu.js";
import { fileReport, openReports, clearReports } from "./moderation/report.js";
import { reportDuplicate } from "./core/instance.js";
import { setWhitelist, whitelistBlocked, listWhitelist, WL_KINDS } from "./moderation/whitelist.js";
import { skyJail, releaseSkyJail, jailOf, jailed } from "./moderation/skyjail.js";
import { addPunishment } from "./moderation/history.js";
import { setRegistration } from "./core/selfcheck.js";
import { isUnlocked, LOCKED } from "./core/unlock.js";
import { logAction, adminLog, actionsBy } from "./core/adminlog.js";
import { allRoles, findRole, roleOf, whyNot, setRole, createRole, deleteRole, roleCounts, COLORS, LEVEL_NAMES } from "./moderation/roles.js";
import { isLockdown, lockdownState, setLockdown } from "./moderation/lockdown.js";
import { getSlowMode, setSlowMode } from "./moderation/spam.js";
import { banItem, unbanItem, allBans, liftedBans, normalizeId } from "./core/itembans.js";

/*
|--------------------------------------------------------------------------
| Commands
|--------------------------------------------------------------------------
| Every command is available two ways:
|   - slash command:  /rubedo:ban Steve 20 minutes "x-ray"   (always works)
|   - chat command:   -ban Steve 20 mins x-ray                (beta API, like original Rubedo)
| plus from the BDS console (rubedo:ban ...).
|
| Handlers run in read-only mode (both slash callbacks and chat before-events),
| so anything that changes the world is deferred with system.run.
*/

/** Enum values, shared by slash autocomplete and chat argument checking */
export const ENUMS = {
  "rubedo:timeunit": TIME_UNITS,
  "rubedo:regionpermission": PERMISSION_KEYS,
  "rubedo:module": Object.keys(MODULES),
  "rubedo:dbaction": ["get", "set", "delete", "clear", "list"],
  "rubedo:dbtable": Object.keys(TABLES),
  "rubedo:itemaction": ["savehand", "get", "list", "delete"],
  "rubedo:guiaction": ["open", "get", "chest"],
  "rubedo:reportaction": ["list", "clear"],
  "rubedo:roleaccess": ["member", "staff", "admin"],
  "rubedo:whitelist": ["auto", "full", "off"],
  "rubedo:chatmode": CHAT_MODES,
  "rubedo:lockdown": ["on", "off", "status"],
};

const ok = (message) => ({ status: CustomCommandStatus.Success, message });
const err = (message) => ({ status: CustomCommandStatus.Failure, message: `§c${message}` });

/** @param {import("@minecraft/server").CustomCommandOrigin} origin */
export const senderOf = (origin) => {
  const e = origin.initiator ?? origin.sourceEntity;
  return e?.typeId === "minecraft:player" ? /** @type {Player} */ (e) : undefined;
};

/** Message sent after a deferred action finishes */
function reply(origin, msg) {
  const p = senderOf(origin);
  if (p) p.sendMessage(msg);
  else console.warn(`[Rubedo] ${msg.replace(/§./g, "")}`);
}

/** Player selector args come in as arrays */
const players = (sel) => (Array.isArray(sel) ? sel : sel ? [sel] : []).filter((p) => p?.typeId === "minecraft:player");
const names = (list) => list.map((t) => t.name).join(", ") || "nobody";
const byName = (origin) => senderOf(origin)?.name ?? "Console";

/** Split targets into ones this origin may punish and protected staff/operators */
function punishable(origin, targets) {
  const allowed = targets.filter((t) => canPunish(origin, t));
  const blocked = targets.filter((t) => !canPunish(origin, t));
  const note = blocked.length ? `\n§e${names(blocked)} §7is staff/operator: only Rubedo admins can do that` : "";
  return { allowed, note };
}

/**
 * @typedef {[string, T]} Param  [name, type]; for Enum the name is the enum id
 * @typedef {[string[], string]} Example  [args, what it does]; multi-word args are quoted as needed
 * @typedef {{name: string, description: string, aliases?: string[], public?: boolean, opOnly?: boolean,
 *   mandatory?: Param[], optional?: Param[], examples?: Example[],
 *   run: (origin: import("@minecraft/server").CustomCommandOrigin, ...args: any[]) => any}} Cmd
 */

/** @type {Cmd[]} */
export const COMMANDS = [
  // ── Smelly API defaults ────────────────────────────────────────────
  {
    name: "help",
    aliases: ["?", "h"],
    public: true,
    description: "Provides help/list of commands",
    optional: [["page", T.String]],
    run: (origin, arg) => ok(helpText(origin, arg)),
  },
  {
    name: "examples",
    aliases: ["ex"],
    description: "Examples of how to ban, kick and mute",
    optional: [["command", T.String]],
    run: (origin, name) => ok(examplesText(origin, name)),
  },
  {
    name: "version",
    aliases: ["v"],
    public: true,
    description: "Get current Rubedo version",
    run: () => ok(`${PREFIX} §fRubedo Revived v${VERSION} §7(original by Smell of curry)\n§7${betaSummary()}`),
  },
  {
    name: "ping",
    public: true,
    description: "Returns the server's current TPS",
    run: () => {
      const tps = getTPS();
      const color = tps >= 18 ? "§a" : tps >= 12 ? "§e" : "§c";
      return ok(`§fPong! Current TPS: ${color}${tps.toFixed(1)}§7/20`);
    },
  },
  {
    name: "test",
    public: true,
    description: "Check that Rubedo is working",
    run: () => ok("§aRubedo is working and configured properly!"),
  },
  {
    name: "database",
    aliases: ["db"],
    description: "Read or edit Rubedo's database tables",
    mandatory: [["rubedo:dbaction", T.Enum], ["rubedo:dbtable", T.Enum]],
    optional: [["key", T.String], ["value", T.String]],
    run: (origin, action, table, key, value) => {
      const t = TABLES[table];
      if (!t) return err(`Unknown table ${table}`);
      if (action === "list") {
        const keys = t.keys();
        return ok(keys.length ? `§e${table}§7: ${keys.join(", ")}` : `§7Table ${table} is empty`);
      }
      if (action === "get") {
        if (!key) return err("Usage: database get <table> <key>");
        const data = t.get(key);
        return data === undefined ? err(`No data could be found for key ${key}`) : ok(`§7${JSON.stringify(data)}`);
      }
      if (action === "set") {
        if (!key || value === undefined) return err("Usage: database set <table> <key> <value>");
        let parsed = value;
        try {
          parsed = JSON.parse(value);
        } catch {}
        system.run(() => {
          t.set(key, parsed);
          reply(origin, `§aSet key "${key}" to ${JSON.stringify(parsed)} on table "${table}"`);
        });
        return undefined;
      }
      if (action === "delete") {
        if (!key) return err("Usage: database delete <table> <key>");
        system.run(() => reply(origin, t.delete(key) ? `§aDeleted ${key} from ${table}` : `§cNo key ${key} in ${table}`));
        return undefined;
      }
      if (action === "clear") {
        system.run(() => reply(origin, `§aCleared table ${table} (${t.clear()} rows)`));
        return undefined;
      }
      return err(`Unknown action ${action}`);
    },
  },
  {
    name: "itemdb",
    aliases: ["itemdatabase"],
    description: "Save held items and give them back later",
    mandatory: [["rubedo:itemaction", T.Enum]],
    optional: [["id", T.String]],
    run: (origin, action, id) => {
      const p = senderOf(origin);
      if (action === "list") {
        const rows = db_items.keys().map((k) => `§e${k}§7: ${db_items.get(k)?.typeId} x${db_items.get(k)?.amount}${db_items.get(k)?.nameTag ? ` "${db_items.get(k).nameTag}"` : ""}`);
        return ok(rows.length ? rows.join("\n") : "§7No saved items");
      }
      if (action === "delete") {
        if (!id) return err("Usage: itemdb delete <id>");
        system.run(() => reply(origin, db_items.delete(id) ? `§aDeleted item ${id}` : `§cNo item with id ${id}`));
        return undefined;
      }
      if (!p) return err("Only players can use this");
      if (action === "savehand") {
        const inv = p.getComponent("minecraft:inventory")?.container;
        const item = inv?.getItem(p.selectedSlotIndex);
        if (!item) return err("You are not holding an item");
        system.run(() => reply(origin, `§a${item.typeId} has been saved with the id "${saveItem(item)}"`));
        return undefined;
      }
      if (action === "get") {
        if (!id) return err("Usage: itemdb get <id>");
        const data = db_items.get(id);
        if (!data) return err(`No item found with the id "${id}"`);
        system.run(() => {
          const leftover = p.getComponent("minecraft:inventory")?.container?.addItem(deserializeItem(data));
          if (leftover) p.dimension.spawnItem(leftover, p.location);
          reply(origin, `§aGave item ${data.typeId}`);
        });
        return undefined;
      }
      return err(`Unknown action ${action}`);
    },
  },

  // ── Staff management (admins (/function rubedo/op) + console only) ──────────────
  {
    name: "op",
    opOnly: true,
    description: "Make a player Rubedo staff (admins only: /function rubedo/op)",
    mandatory: [["player", T.PlayerSelector]],
    run: (origin, sel) => {
      const targets = players(sel);
      if (!targets.length) return err("No matching players online");
      const by = byName(origin);
      system.run(() => targets.forEach((t) => op(t, by)));
      return ok(`§aOpped §e${names(targets)}§a as Rubedo staff`);
    },
  },
  {
    name: "role",
    public: true,
    description: "See your role, someone's role, or give a role: -role <player> <role>",
    optional: [["player", T.PlayerSelector], ["role", T.String]],
    examples: [
      [[], "see your own role"],
      [["Steve", "Admin"], "make Steve an Admin (Co-Owners and the Owner can)"],
      [["Talking Ben3117", "VIP"], "give a custom role"],
    ],
    run: (origin, sel, roleName) => {
      const me = senderOf(origin);
      const list = players(sel);
      if (!sel) {
        if (!me) return err("The console has no role. Use -role <player> <role>");
        const r = roleOf(me);
        return ok(`§7Your role: ${r.color}§l${r.name}§r §7- ${r.desc}`);
      }
      if (list.length !== 1) return err(list.length ? "One player at a time" : "That player isn't online");
      const target = list[0];
      if (!roleName) {
        const r = roleOf(target);
        return ok(`§f${target.name}§7: ${r.color}§l${r.name}§r §7- ${r.desc}`);
      }
      const role = findRole(roleName);
      if (!role) return err(`No role called "${roleName}". Roles: ${allRoles().map((r) => r.name).join(", ")}`);
      const why = whyNot(me, target, role);
      if (why) return err(why);
      const by = byName(origin);
      system.run(() => {
        setRole(target, role, by);
        reply(origin, `§aGave §f${target.name}§a the role ${role.color}${role.name}`);
      });
      return undefined;
    },
  },
  {
    name: "skyjail",
    description: "Send a player to the sky jail (0, 1000, 0, can't move) with a reason. No player = list",
    optional: [["player", T.PlayerSelector], ["reason", T.String]],
    examples: [
      [["Steve", "Griefing spawn"], "Steve is held at 0 1000 0 until you bring him back"],
      [[], "list who is in the sky jail"],
    ],
    run: (origin, sel, reason) => {
      if (!sel) {
        const list = jailed();
        return ok(list.length ? ["§5Sky jail:", ...list.map((r) => `§f${r.name} §7by ${r.by}: ${r.reason}`)].join("\n") : "§7Nobody is in the sky jail");
      }
      const { allowed, note } = punishable(origin, players(sel));
      if (!allowed.length) return err(`Nobody to jail${note}`);
      const by = byName(origin);
      system.run(() => allowed.forEach((t) => skyJail(t, reason ?? "No Reason", by)));
      return ok(`§5Sent §a${names(allowed)}§5 to the sky jail${note}`);
    },
  },
  {
    name: "unskyjail",
    description: "Bring a player back from the sky jail to where they were",
    mandatory: [["player", T.PlayerSelector]],
    run: (origin, sel) => {
      const list = players(sel).filter((t) => jailOf(t));
      if (!list.length) return err("They're not in the sky jail (or not online)");
      const { allowed, note } = punishable(origin, list);
      const by = byName(origin);
      system.run(() => allowed.forEach((t) => releaseSkyJail(t, by)));
      return ok(`§aBrought back §f${names(allowed)}${note}`);
    },
  },
  {
    name: "whitelist",
    aliases: ["exempt"],
    opOnly: true,
    description: "Anti-cheat whitelist: auto (fly + gamemode only), full (every check) or off. No player = list",
    optional: [["player", T.PlayerSelector], ["rubedo:whitelist", T.Enum]],
    examples: [
      [["Steve", "auto"], "Steve can fly / be in creative without being punished"],
      [["Steve", "full"], "every check skips Steve (careful: hacked items too)"],
      [["Steve", "off"], "back to normal"],
      [[], "list who is whitelisted"],
    ],
    run: (origin, sel, kind) => {
      if (!sel) {
        const rows = listWhitelist();
        if (!rows.length) return ok("§7Nobody is whitelisted");
        return ok(["§eWhitelisted:", ...rows.map((r) => `§f${r.name} §7- ${r.kind === "full" ? "§cevery check" : "§efly + gamemode"}${r.kind.includes("gamemode") ? " §8(until survival)" : ""}${r.online ? "" : " §8(offline)"}${r.by ? ` §8by ${r.by}` : ""}`)].join("\n"));
      }
      const list = players(sel);
      if (list.length !== 1) return err(list.length ? "One player at a time" : "That player isn't online");
      const target = list[0];
      const why = whitelistBlocked(senderOf(origin), target);
      if (why) return err(why);
      if (!kind) return err(`Say auto, full or off: -whitelist ${target.name} auto`);
      const by = byName(origin);
      system.run(() => {
        setWhitelist(target, kind, by);
        reply(origin, kind === "off" ? `§a${target.name} is no longer whitelisted` : `§a${target.name} is whitelisted: ${WL_KINDS[/** @type {"auto" | "full"} */ (kind)]}${kind === "full" ? " §c(every check skips them)" : ""}`);
      });
      return undefined;
    },
  },
  {
    name: "roles",
    public: true,
    description: "List every role and who's online with it",
    run: () => {
      const counts = roleCounts();
      return ok(
        allRoles()
          .map((r) => `${r.color}§l${r.name}§r §8(${r.custom ? `custom, ${LEVEL_NAMES[r.level]} access` : `level ${r.level}`})§7 ${r.custom ? "" : `${r.desc} `}§f${(counts[r.id] ?? []).join(", ")}`)
          .join("\n"),
      );
    },
  },
  {
    name: "rolecreate",
    opOnly: true,
    description: "Make a custom role (a chat rank like [VIP]) with member, staff or admin access",
    mandatory: [["name", T.String]],
    optional: [["rubedo:roleaccess", T.Enum], ["color", T.String]],
    examples: [
      [["VIP", "member", "gold"], "a gold [VIP] rank with no extra access"],
      [["Helper", "staff", "aqua"], "[Helper] with staff access (moderation)"],
    ],
    run: (origin, name, access = "member", color = "white") => {
      const c = String(color).toLowerCase().replace(/[^a-z§0-9]/g, "");
      const code = COLORS.find(([n, cc]) => n.toLowerCase().replace(/ /g, "") === c || cc === c || cc === `§${c}`)?.[1];
      if (!code) return err(`Unknown colour "${color}". Colours: ${COLORS.map(([n]) => n.toLowerCase().replace(/ /g, "")).join(", ")}`);
      const me = senderOf(origin);
      const level = ["member", "staff", "admin"].indexOf(access);
      system.run(() => {
        const res = createRole(me, name, code, level);
        reply(origin, typeof res === "string" ? `§c${res}` : `§aMade the role ${res.color}[${res.name}]§a. Give it with -role <player> ${res.name}`);
      });
      return undefined;
    },
  },
  {
    name: "roledelete",
    opOnly: true,
    description: "Delete a custom role (players with it become members)",
    mandatory: [["name", T.String]],
    run: (origin, name) => {
      const role = findRole(name);
      if (!role || !role.custom) return err(`"${name}" isn't a custom role`);
      const me = senderOf(origin);
      system.run(() => {
        const e = deleteRole(me, role.id);
        reply(origin, e ? `§c${e}` : `§aDeleted the role §f[${role.name}]`);
      });
      return undefined;
    },
  },
  {
    name: "deop",
    opOnly: true,
    description: "Remove Rubedo staff from a player (works offline)",
    mandatory: [["name", T.String]],
    run: (origin, name) => {
      const by = byName(origin);
      const blocked = deopBlocked(name, senderOf(origin));
      if (blocked) return err(blocked);
      system.run(() => reply(origin, deop(name, by) ? `§aDeopped §e${name}` : `§c${name} is not Rubedo staff`));
      return undefined;
    },
  },
  {
    name: "ops",
    opOnly: true,
    description: "List Rubedo staff",
    run: () => {
      const rows = listStaff();
      if (!rows.length) return ok("§7No Rubedo staff yet. Use -op <player>");
      return ok(rows.map((r) => `${r.online ? "§a●" : "§7○"} §e${r.name}${r.admin ? " §c[admin]" : ""}§7 (opped by ${r.by})`).join("\n"));
    },
  },

  {
    name: "lockdown",
    aliases: ["panic"],
    opOnly: true,
    description: "Panic mode: kick everyone except admins/operators (admins only)",
    optional: [["rubedo:lockdown", T.Enum]],
    examples: [
      [["on"], "kick everyone except admins and operators, nobody else can join"],
      [["off"], "let players join again"],
    ],
    run: (origin, action) => {
      const st = lockdownState();
      if (!action || action === "status") {
        return ok(st.on ? `§c§lLockdown is ON §r§7(by ${st.by}, ${formatMs(Math.max(1000, Date.now() - (st.since ?? Date.now())))} ago)` : "§aLockdown is off");
      }
      const on = action === "on";
      if (on === isLockdown()) return ok(on ? "§eLockdown is already on" : "§eLockdown is already off");
      const by = byName(origin);
      system.run(() => setLockdown(on, by));
      return ok(on ? "§c§lLockdown on: §r§ckicking everyone except admins and operators" : "§aLockdown off");
    },
  },

  // ── Moderation ─────────────────────────────────────────────────────
  {
    name: "ban",
    description: "Ban players, optionally for a length of time",
    mandatory: [["player", T.PlayerSelector]],
    optional: [["length", T.Integer], ["rubedo:timeunit", T.Enum], ["reason", T.String]],
    examples: [
      [["Steve"], "ban Steve forever"],
      [["Steve", "7", "days", "Using fly hacks"], "ban Steve for 7 days with a reason"],
      [["Smell of curry", "30", "minutes", "Spamming"], "names with spaces go in quotes"],
    ],
    run: (origin, sel, length, unit, reason) => {
      if (!players(sel).length) return err("No matching players online. Use unban for offline players.");
      const { allowed: targets, note } = punishable(origin, players(sel));
      if (!targets.length) return err(note.trim());
      const ms = toMs(length, unit);
      const by = byName(origin);
      system.run(() => targets.forEach((t) => ban(t, ms, reason ?? "No Reason", by)));
      return ok(`§cBanned §a${names(targets)}§c for ${formatMs(ms)}. Reason: "${reason ?? "No Reason"}"${note}`);
    },
  },
  {
    name: "unban",
    description: "Unban a player by name",
    mandatory: [["name", T.String]],
    examples: [[["Steve"], "unban Steve (works while they're offline)"]],
    run: (origin, name) => {
      const by = byName(origin);
      system.run(() => {
        const done = unban(name);
        if (done) logAction(by, "unban", name);
        reply(origin, done ? `§aUnbanned ${name}` : `§cNo ban found for ${name}`);
      });
      return undefined;
    },
  },
  {
    name: "bans",
    description: "List active bans",
    run: () => {
      const bans = db_bans.values().filter((b) => !b.expire || b.expire > Date.now());
      if (!bans.length) return ok("§7No active bans");
      return ok(bans.map((b) => `§e${b.player}§7 - ${b.reason} §8(${b.expire ? formatMs(b.expire - Date.now()) + " left" : "forever"}, by ${b.by})`).join("\n"));
    },
  },
  {
    name: "kick",
    description: "Kick players from the server",
    mandatory: [["player", T.PlayerSelector]],
    optional: [["reason", T.String]],
    examples: [
      [["Steve"], "kick Steve"],
      [["Steve", "Please stop griefing"], "kick Steve with a reason"],
    ],
    run: (origin, sel, reason) => {
      if (!players(sel).length) return err("No matching players online");
      const { allowed: targets, note } = punishable(origin, players(sel));
      if (!targets.length) return err(note.trim());
      const by = byName(origin);
      const why = reason ?? "No Reason";
      system.run(() =>
        targets.forEach((t) => {
          const name = t.name;
          console.warn(`[Rubedo] ${by} kicked ${name}: ${why}`);
          addPunishment(t, "kick", by, why);
          kick(t, [`§cYou have been kicked by §f${by}`, `§7Reason: §f${why}`], () =>
            reply(origin, `§cCouldn't kick ${name} (the world host can't be kicked)`),
          );
        }),
      );
      return ok(`§cKicked §a${names(targets)}§c. Reason: "${why}"${note}`);
    },
  },
  {
    name: "slowmode",
    description: "Seconds players must wait between chat messages (0 = off)",
    optional: [["seconds", T.Integer]],
    examples: [
      [["5"], "everyone waits 5 seconds between messages"],
      [["0"], "turn slow mode off"],
    ],
    run: (origin, seconds) => {
      if (!MUTE_SUPPORTED) return err("Slow mode needs the beta API (chatSend). Enable Beta APIs and use the beta build.");
      if (seconds === undefined) {
        const s = getSlowMode();
        return ok(s ? `§eSlow mode: §f${s}s §ebetween messages` : "§eSlow mode is §aoff");
      }
      const by = byName(origin);
      system.run(() => {
        const s = setSlowMode(seconds);
        reply(origin, s ? `§eSlow mode on: §f${s}s §ebetween messages (staff aren't limited)` : "§aSlow mode off");
        alertAdmins(`§e${by}§7 set slow mode to ${s ? `§f${s}s` : "§aOFF"}`);
      });
      return undefined;
    },
  },
  {
    name: "banitem",
    description: "Ban an item (no item = the one you're holding)",
    optional: [["item", T.String]],
    examples: [
      [["tnt"], "nobody but staff can have TNT"],
      [["minecraft:elytra"], "full item IDs work too"],
      [[], "ban the item in your hand"],
    ],
    run: (origin, item) => {
      let id = item;
      if (!id) {
        const p = senderOf(origin);
        const held = p?.getComponent("minecraft:inventory")?.container?.getItem(p.selectedSlotIndex);
        if (!held) return err("Hold the item you want to ban, or name it: banitem tnt");
        id = held.typeId;
      }
      const typeId = normalizeId(id);
      const by = byName(origin);
      system.run(() => {
        if (!banItem(typeId)) return reply(origin, `§e${typeId} is already banned`);
        reply(origin, `§cBanned item §f${typeId}§c: players who have it lose it`);
        alertAdmins(`§e${by}§7 banned the item §f${typeId}`);
      });
      return undefined;
    },
  },
  {
    name: "unbanitem",
    description: "Unban an item",
    mandatory: [["item", T.String]],
    examples: [
      [["tnt"], "TNT is allowed again"],
      [["minecraft:*_spawn_egg"], "allow all spawn eggs (* = anything)"],
    ],
    run: (origin, item) => {
      const typeId = normalizeId(item);
      const by = byName(origin);
      system.run(() => {
        if (!unbanItem(typeId)) return reply(origin, `§e${typeId} isn't banned`);
        reply(origin, `§aUnbanned item §f${typeId}`);
        alertAdmins(`§e${by}§7 unbanned the item §f${typeId}`);
      });
      return undefined;
    },
  },
  {
    name: "banneditems",
    description: "List banned items",
    run: () => {
      const bans = allBans();
      const custom = bans.filter((b) => b.custom).map((b) => b.id.replace("minecraft:", ""));
      const defaults = bans.filter((b) => !b.custom).map((b) => b.id.replace("minecraft:", ""));
      const lifted = liftedBans().map((id) => id.replace("minecraft:", ""));
      return ok(
        [
          `§eBanned in game (${custom.length}): §f${custom.join(", ") || "none"}`,
          `§7Default bans (${defaults.length}): §8${defaults.join(", ")}`,
          ...(lifted.length ? [`§aUnbanned defaults: §f${lifted.join(", ")}`] : []),
        ].join("\n"),
      );
    },
  },
  {
    name: "mute",
    description: "Mute a player for a length of time",
    mandatory: [["player", T.PlayerSelector]],
    optional: [["length", T.Integer], ["rubedo:timeunit", T.Enum], ["reason", T.String]],
    examples: [
      [["Steve", "10", "minutes", "Spamming chat"], "mute Steve for 10 minutes"],
      [["Steve", "1", "hours"], "mute for 1 hour, no reason"],
      [["Steve"], "mute Steve until unmuted"],
    ],
    run: (origin, sel, length, unit, reason) => {
      if (!MUTE_SUPPORTED) return err("Mute needs the beta API (chatSend). Enable Beta APIs and use the beta build.");
      if (!players(sel).length) return err("No matching players online");
      const { allowed: targets, note } = punishable(origin, players(sel));
      if (!targets.length) return err(note.trim());
      const ms = toMs(length, unit);
      const by = byName(origin);
      system.run(() =>
        targets.forEach((t) => {
          mute(t, ms, reason ?? "No Reason", by);
          t.sendMessage(`§cYou have been muted by §f"${by}"§c for ${formatMs(ms)}. Reason: "${reason ?? "No Reason"}"`);
        }),
      );
      return ok(`§cMuted §a${names(targets)}§c for ${formatMs(ms)}. Reason: "${reason ?? "No Reason"}"${note}`);
    },
  },
  {
    name: "unmute",
    description: "Unmute a player by name",
    mandatory: [["name", T.String]],
    examples: [[["Steve"], "unmute Steve"]],
    run: (origin, name) => {
      const by = byName(origin);
      system.run(() => {
        const done = unmute(name);
        if (done) logAction(by, "unmute", name);
        reply(origin, done ? `§aUnmuted ${name}` : `§cNo mute found for ${name}`);
      });
      return undefined;
    },
  },
  {
    name: "mutes",
    description: "List active mutes",
    run: () => {
      const mutes = db_mutes.values().filter((m) => !m.expire || m.expire > Date.now());
      if (!mutes.length) return ok("§7No active mutes");
      return ok(mutes.map((m) => `§e${m.player}§7 - ${m.reason} §8(${m.expire ? formatMs(m.expire - Date.now()) + " left" : "forever"}, by ${m.by})`).join("\n"));
    },
  },
  {
    name: "freeze",
    description: "Freeze a player so they can't move",
    mandatory: [["player", T.PlayerSelector]],
    optional: [["reason", T.String]],
    run: (origin, sel, reason) => {
      const { allowed: targets, note } = punishable(origin, players(sel));
      if (!targets.length) return err(note.trim() || "No matching players online");
      const by = byName(origin);
      system.run(() =>
        targets.forEach((t) => {
          freeze(t, reason ?? "No Reason", by);
          t.sendMessage(`§cYou have been frozen by §f"${by}"§c. Reason: "${reason ?? "No Reason"}"`);
        }),
      );
      return ok(`§cFroze §a${names(targets)}§c. Reason: "${reason ?? "No Reason"}"${note}`);
    },
  },
  {
    name: "unfreeze",
    description: "Unfreeze a player",
    mandatory: [["player", T.PlayerSelector]],
    run: (origin, sel) => {
      const targets = players(sel);
      const by = byName(origin);
      system.run(() =>
        targets.forEach((t) => {
          unfreeze(t);
          logAction(by, "unfreeze", t.name);
          t.sendMessage("§aYou have been unfrozen");
        }),
      );
      return ok(`§aUnfroze ${names(targets)}`);
    },
  },
  {
    name: "spectate",
    description: "Toggle spectator mode on yourself",
    run: (origin) => {
      const p = senderOf(origin);
      if (!p) return err("Only players can spectate");
      system.run(() => reply(origin, toggleSpectate(p) ? "§aNow spectating" : "§aLeft spectator mode"));
      return undefined;
    },
  },
  {
    name: "gui",
    aliases: ["settings", "menu"],
    description: "Open Rubedo Settings. -gui get gives the GUI diamond, -gui chest opens the chest GUI",
    optional: [["rubedo:guiaction", T.Enum]],
    examples: [
      [[], "open Rubedo Settings (Auto Mod, Banned Items, Reports...)"],
      [["get"], "get the Rubedo GUI diamond: right-click it for the chest GUI"],
      [["chest"], "open the chest GUI (inventories, ender chests, quick ban)"],
    ],
    run: (origin, action = "open") => {
      const p = senderOf(origin);
      if (!p) return err("Only players can use the GUI");
      if (action === "get") {
        system.run(() => giveGuiItem(p));
        return ok("§aHold the §bRubedo GUI§a diamond and right-click to open the chest GUI");
      }
      if (action === "chest") {
        system.run(() => openGui(p)); // waits until chat is closed
        return ok("§aClose chat to see the chest GUI");
      }
      system.run(() => openSettingsMenu(p)); // waits until chat is closed
      return ok("§aClose chat to see Rubedo Settings");
    },
  },
  {
    name: "report",
    public: true,
    description: "Report a player to staff (anyone can use this)",
    mandatory: [["player", T.PlayerSelector], ["reason", T.String]],
    examples: [
      [["Steve", "Flying in survival"], "staff get an alert and can see it in -reports"],
      [["Talking Ben3117", "Spamming chat"], "names with spaces work in chat"],
    ],
    run: (origin, sel, reason) => {
      const p = senderOf(origin);
      if (!p) return err("Only players can report. Staff: use -reports to see them");
      const list = players(sel);
      if (list.length !== 1) return err(list.length ? "Report one player at a time" : "That player isn't online");
      const target = list[0];
      system.run(() => reply(origin, `${PREFIX} ${fileReport(p, target, reason).message}`));
      return undefined;
    },
  },
  {
    name: "reports",
    description: "See player reports (newest first), or -reports clear to dismiss them all",
    optional: [["rubedo:reportaction", T.Enum]],
    examples: [
      [[], "list open reports"],
      [["clear"], "dismiss every report"],
    ],
    run: (origin, action = "list") => {
      if (action === "clear") {
        const by = byName(origin);
        system.run(() => {
          const n = clearReports();
          reply(origin, `§aDismissed ${n} report${n === 1 ? "" : "s"}`);
          if (n) alertAdmins(`§e${by}§7 dismissed all ${n} reports`);
        });
        return undefined;
      }
      const list = openReports();
      if (!list.length) return ok("§aNo open reports");
      const lines = list.slice(0, 10).map((r) => `§c${r.target}§7 by §f${r.by}§8 (${formatMs(Date.now() - r.at)} ago)§7: §f${r.reason}`);
      return ok([`§e${list.length} open report${list.length === 1 ? "" : "s"}:`, ...lines, ...(list.length > 10 ? [`§8...and ${list.length - 10} more (Rubedo Settings → Reports)`] : [])].join("\n"));
    },
  },
  {
    name: "chat",
    description: "Switch your chat: normal, staff (staff + admins see it) or admin (admins only)",
    optional: [["rubedo:chatmode", T.Enum]],
    run: (origin, mode) => {
      const p = senderOf(origin);
      if (!p) return err("Only players have a chat channel");
      if (!BETA.chat) return err("Chat channels need the beta build (Beta APIs)");
      system.run(() => p.sendMessage(`${PREFIX} ${mode ? setChatMode(p, mode) : toggleChatMode(p)}`));
      return undefined;
    },
  },
  {
    name: "inv",
    description: "View the inventory of a player",
    mandatory: [["player", T.PlayerSelector]],
    run: (origin, sel) => {
      const target = players(sel)[0];
      if (!target) return err("Player not found");
      const viewer = senderOf(origin);
      if (!viewer) return ok(inventoryLines(target).join("\n"));
      system.run(() => showInventory(viewer, target));
      return ok("§7Close chat to see the inventory");
    },
  },

  // ── Regions ────────────────────────────────────────────────────────
  {
    name: "regionadd",
    aliases: ["region add"],
    opOnly: true, // Admins and up, like Rubedo Settings → Regions
    description: "Add a protection region (full height, x/z corners)",
    mandatory: [["from_x", T.Integer], ["from_z", T.Integer], ["to_x", T.Integer], ["to_z", T.Integer]],
    optional: [["name", T.String]],
    run: (origin, fx, fz, tx, tz, name) => {
      const dim = senderOf(origin)?.dimension.id ?? "minecraft:overworld";
      system.run(() => {
        const r = createRegion({ x: fx, z: fz }, { x: tx, z: tz }, dim, name, byName(origin));
        reply(origin, `§aCreated region §e${r.name}§a from ${fx} -64 ${fz} to ${tx} 320 ${tz} in ${dim}`);
      });
      return undefined;
    },
  },
  {
    name: "regionremove",
    aliases: ["region remove"],
    opOnly: true,
    description: "Remove the region you're standing in",
    run: (origin) => {
      const p = senderOf(origin);
      if (!p) return err("Only players can use this");
      const loc = p.location;
      const dim = p.dimension.id;
      system.run(() => {
        const r = removeRegionAt(loc, dim);
        reply(origin, r ? `§aRemoved region §e${r.name}` : "§cYou are not in a region");
      });
      return undefined;
    },
  },
  {
    name: "regionlist",
    aliases: ["region list", "region permission list"],
    description: "List all regions and their permissions",
    run: () => {
      const regions = getAllRegions();
      if (!regions.length) return ok("§7No regions have been made yet");
      return ok(regions.map((r) => `§e${r.name}§7: ${r.from.x}, ${r.from.z} -> ${r.to.x}, ${r.to.z} (${r.dimension}) ${JSON.stringify(r.permissions)}`).join("\n"));
    },
  },
  {
    name: "regionperm",
    aliases: ["region permission set", "region perm"],
    opOnly: true,
    description: "Set a permission on the region you're standing in",
    mandatory: [["rubedo:regionpermission", T.Enum], ["value", T.Boolean]],
    run: (origin, key, value) => {
      const p = senderOf(origin);
      if (!p) return err("Only players can use this");
      const region = regionAt(p.location, p.dimension.id);
      if (!region) return err("You are not in a region");
      system.run(() => setRegionPermission(region, key, value));
      return ok(`§aChanged permission ${key} to ${value} in region §e${region.name}`);
    },
  },

  // ── Anti-cheat ─────────────────────────────────────────────────────
  {
    name: "flags",
    description: "Show violation levels and recent flags",
    optional: [["player", T.PlayerSelector]],
    run: (origin, sel) => {
      const lines = [];
      for (const t of sel ? players(sel) : world.getPlayers()) {
        const vls = Object.entries(getViolations(t)).map(([k, v]) => `${k}:${v.toFixed(1)}`);
        lines.push(`§e${t.name}§7 ${vls.length ? vls.join(", ") : "clean"}`);
      }
      lines.push("§6Recent flags:");
      for (const l of flagLog.slice(-10)) lines.push(`§8${l.time.slice(11, 19)}§7 ${l.line}`);
      return ok(lines.join("\n"));
    },
  },
  {
    name: "clearflags",
    description: "Reset violation levels (everyone if no player given)",
    optional: [["player", T.PlayerSelector]],
    run: (origin, sel) => {
      if (sel) players(sel).forEach((t) => clearViolations(t));
      else clearViolations();
      return ok("§aViolation levels reset");
    },
  },
  {
    name: "module",
    description: "Show or toggle an anti-cheat module",
    mandatory: [["rubedo:module", T.Enum]],
    optional: [["enabled", T.Boolean]],
    run: (origin, name, enabled) => {
      if (enabled === undefined) return ok(`§e${name}§7 is ${moduleOn(name) ? "§aon" : "§coff"}`);
      system.run(() => {
        db_settings.set(`module.${name}`, enabled);
        reply(origin, `§7Module §e${name}§7 is now ${enabled ? "§aon" : "§coff"}`);
        alertAdmins(`§e${byName(origin)}§7 turned ${name} ${enabled ? "§aON" : "§cOFF"}`);
      });
      return undefined;
    },
  },
];

// ── Permissions / execution ─────────────────────────────────────────

/** @param {Cmd} cmd @param {import("@minecraft/server").CustomCommandOrigin} origin */
export function canUse(cmd, origin) {
  if (cmd.opOnly) return canOp(origin);
  if (cmd.public || origin.sourceType === CustomCommandSource.Server) return true;
  const p = senderOf(origin);
  return !!p && isStaff(p);
}

/**
 * Run a command with already-parsed arguments.
 * @param {Cmd} cmd @param {import("@minecraft/server").CustomCommandOrigin} origin @param {any[]} args
 */
export function execute(cmd, origin, args) {
  if (!isUnlocked() && origin.sourceType !== CustomCommandSource.Server) return err(LOCKED.replace(/^§c/, ""));
  if (!canUse(cmd, origin)) return err(cmd.opOnly ? "Only Rubedo admins can use this command (/function rubedo/op)" : "You are not Rubedo staff. A Rubedo admin can give you access with -op");
  const who = senderOf(origin)?.name ?? "Console";
  if (!cmd.public) console.warn(`[Rubedo] ${who} ran ${cmd.name} ${args.filter((a) => a !== undefined).map((a) => (Array.isArray(a) ? a.map((p) => p.name).join(",") : a)).join(" ")}`);
  try {
    return cmd.run(origin, ...args);
  } catch (e) {
    console.warn(`[Rubedo] ${cmd.name} failed: ${e}`);
    return err(`Command failed: ${e}`);
  }
}

/** "<player: PlayerSelector> [length: Integer]" */
export function usage(cmd, prefix = LIVE.chatPrefix) {
  const fmt = ([name, type], optional) => {
    const label = type === T.Enum ? `${name.replace("rubedo:", "")}: ${ENUMS[name].join("|")}` : `${name}: ${type === T.PlayerSelector ? "player" : type.toLowerCase()}`;
    return optional ? `[${label}]` : `<${label}>`;
  };
  const params = [...(cmd.mandatory ?? []).map((p) => fmt(p, false)), ...(cmd.optional ?? []).map((p) => fmt(p, true))];
  return `${prefix}${cmd.name} ${params.join(" ")}`.trim();
}

/** Quote an argument with spaces so it stays one argument. */
const quote = (a) => (/\s/.test(a) ? `"${a}"` : a);

/**
 * One example line, e.g. `-ban Steve 7 days Using fly hacks`.
 * In chat the last text argument takes the rest of the line; slash commands
 * need it in quotes.
 * @param {Cmd} cmd @param {Example} ex @param {string} prefix
 */
export function exampleLine(cmd, [args, what], prefix) {
  const slash = prefix.startsWith("/");
  const params = [...(cmd.mandatory ?? []), ...(cmd.optional ?? [])];
  const shown = args.map((a, i) => {
    const last = i === args.length - 1 && params[i]?.[1] === T.String;
    return last && !slash ? a : quote(a);
  });
  return `§f${[prefix + cmd.name, ...shown].join(" ")} §8- ${what}`;
}

/** Example lines for one command ("" when it has none). */
export function examplesFor(cmd, prefix = LIVE.chatPrefix) {
  return (cmd.examples ?? []).map((ex) => exampleLine(cmd, ex, prefix)).join("\n");
}

/** The most complete example of a command, for error messages ("" if none). */
export function bestExample(cmd, prefix = LIVE.chatPrefix) {
  const ex = [...(cmd.examples ?? [])].sort((a, b) => b[0].length - a[0].length)[0];
  return ex ? exampleLine(cmd, ex, prefix) : "";
}

const EXAMPLE_COMMANDS = ["ban", "kick", "mute", "unban", "unmute", "banitem", "unbanitem"];

/** -examples: how to ban, kick and mute (or one command's examples). */
function examplesText(origin, arg) {
  const prefix = BETA.chat ? LIVE.chatPrefix : "/rubedo:";
  const usable = COMMANDS.filter((c) => c.examples && canUse(c, origin));
  if (arg) {
    const name = arg.replace(/^[-/]/, "").replace(/^rubedo:/, "").toLowerCase();
    const cmd = usable.find((c) => c.name === name || c.aliases?.includes(name));
    if (!cmd) return `§cNo examples for ${arg}. Try: ${usable.map((c) => c.name).join(", ")}`;
    return [`§2--- ${prefix}${cmd.name} examples ---`, `§7Usage: §f${usage(cmd, prefix)}`, examplesFor(cmd, prefix)].join("\n");
  }
  const lines = [`§2--- How to ban, kick and mute ---`];
  for (const name of EXAMPLE_COMMANDS) {
    const cmd = usable.find((c) => c.name === name);
    if (!cmd) continue;
    lines.push(`§e${cmd.name}:`, examplesFor(cmd, prefix));
    if (name === "mute" && !MUTE_SUPPORTED) lines.push("§7(mute needs the beta build)");
  }
  if (lines.length === 1) return "§cYou don't have permission to use these commands";
  lines.push(`§7Time units: §f${ENUMS["rubedo:timeunit"].join(", ")}§7. No time = forever.`);
  if (!BETA.chat) lines.push(`§7Player names with spaces: §f"Smell of curry"§7, text with spaces in quotes too.`);
  return lines.join("\n");
}

/** Original -help: paged list, or details for one command. */
function helpText(origin, arg) {
  const prefix = BETA.chat ? LIVE.chatPrefix : "/rubedo:";
  const usable = COMMANDS.filter((c) => canUse(c, origin));
  const PER_PAGE = 10;
  const maxPages = Math.max(1, Math.ceil(usable.length / PER_PAGE));
  if (arg && isNaN(Number(arg))) {
    const name = arg.replace(/^[-/]/, "").replace(/^rubedo:/, "").toLowerCase();
    const cmd = usable.find((c) => c.name === name || c.aliases?.includes(name));
    if (!cmd) return `§cThe command ${arg} does not exist`;
    const lines = [`§e${cmd.name}§7${cmd.aliases?.length ? ` (aliases: ${cmd.aliases.join(", ")})` : ""}`, `§f${cmd.description}`, `§7Usage: §f${usage(cmd, prefix)}`];
    if (BETA.chat) lines.push(`§7Slash: §f${usage(cmd, "/rubedo:")}`);
    if (cmd.examples) lines.push("§7Examples:", examplesFor(cmd, prefix));
    return lines.join("\n");
  }
  const page = Math.min(maxPages, Math.max(1, parseInt(arg ?? "1") || 1));
  const lines = [`§2--- Showing help page ${page} of ${maxPages} (${prefix}help <page>) ---`];
  for (const c of usable.slice((page - 1) * PER_PAGE, page * PER_PAGE)) lines.push(`§e${prefix}${c.name}§7 - ${c.description}`);
  if (BETA.chat) lines.push(`§7Tip: ${LIVE.chatPrefix}help <command> for usage. Slash versions: /rubedo:<command>`);
  if (usable.some((c) => c.name === "ban")) lines.push(`§7How to ban, kick and mute: §f${prefix}examples`);
  return lines.join("\n");
}

// ── Slash command registration ──────────────────────────────────────
/** How command registration went, for the self-check */
export const REGISTRATION = { done: false, ok: 0, failed: /** @type {string[]} */ ([]) };

system.beforeEvents.startup.subscribe(({ customCommandRegistry: reg }) => {
  REGISTRATION.done = true;
  for (const [name, values] of Object.entries(ENUMS)) {
    try {
      reg.registerEnum(name, values);
    } catch (e) {
      reportDuplicate(`a pack that already registered ${name}`);
    }
  }
  for (const cmd of COMMANDS) {
    try {
      registerOne(reg, cmd);
      REGISTRATION.ok++;
    } catch (e) {
      REGISTRATION.failed.push(cmd.name);
      reportDuplicate(`a pack that already registered /rubedo:${cmd.name}`);
      console.warn(`[Rubedo] could not register /rubedo:${cmd.name}: ${e}`);
    }
  }
  setRegistration(REGISTRATION, COMMANDS.length);
});

/** @param {import("@minecraft/server").CustomCommandRegistry} reg @param {Cmd} cmd */
function registerOne(reg, cmd) {
  {
    reg.registerCommand(
      {
        name: `rubedo:${cmd.name}`,
        description: cmd.description,
        permissionLevel: CommandPermissionLevel.Any, // checked with the staff tag, like original Rubedo
        cheatsRequired: false,
        mandatoryParameters: (cmd.mandatory ?? []).map(([name, type]) => ({ name, type })),
        optionalParameters: (cmd.optional ?? []).map(([name, type]) => ({ name, type })),
      },
      (origin, ...args) => execute(cmd, origin, args),
    );
  }
}
