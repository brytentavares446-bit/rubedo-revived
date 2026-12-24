import { world, system, Player, PlayerPermissionLevel } from "@minecraft/server";
import { STAFF_TAG, ADMIN_TAG, CO_OWNER_TAG, OWNER_TAG, PREFIX, MODULES, VL_DECAY, LIVE, JOIN_GRACE, isBetaFlag } from "../config.js";
import { db_settings } from "./db.js";
import { isUnlocked } from "./unlock.js";

/** @param {import("@minecraft/server").Entity | undefined} entity */
export function isValid(entity) {
  try {
    return !!entity && entity.isValid;
  } catch {
    return false;
  }
}

/**
 * A real game operator. Must be exactly Operator: PlayerPermissionLevel.Custom (3)
 * is a *member* whose individual permissions were tweaked, not an operator.
 * @param {Player} player
 */
export function isOperator(player) {
  try {
    return player.playerPermissionLevel === PlayerPermissionLevel.Operator;
  } catch {
    return false;
  }
}

/** Role levels: what each role can do */
export const LEVEL = { member: 0, staff: 1, admin: 2, coowner: 3, owner: 4 };
/** Custom roles have a tag "rubedo:role:<id>" */
export const CUSTOM_ROLE_TAG = "rubedo:role:";

/** @typedef {{id: string, name: string, color: string, level: number}} CustomRole */
/** @type {CustomRole[] | undefined} */
let customCache;
/** Custom roles (cached; they're checked often). @returns {CustomRole[]} */
export function customRoles() {
  if (!customCache) {
    const v = db_settings.get("roles.custom");
    customCache = Array.isArray(v) ? v : [];
  }
  return customCache;
}
/** @param {CustomRole[]} list */
export function saveCustomRoles(list) {
  db_settings.set("roles.custom", list);
  customCache = list;
}
/** The one Owner. @returns {{id: string, name: string} | undefined} */
export function ownerRecord() {
  return db_settings.get("roles.owner") ?? undefined;
}

/** The custom role a player has, if any. @param {Player} player */
export function customRoleOf(player) {
  const tag = player.getTags().find((t) => t.startsWith(CUSTOM_ROLE_TAG));
  if (!tag) return undefined;
  const id = tag.slice(CUSTOM_ROLE_TAG.length);
  return customRoles().find((r) => r.id === id);
}

/**
 * What a player may do: 0 member, 1 staff, 2 admin, 3 co-owner, 4 owner.
 * @param {Player} player
 */
export function permLevel(player) {
  // A player still loading in (or already gone) can't be read yet: treat them as a member
  if (!isValid(player)) return LEVEL.member;
  if (player.hasTag(OWNER_TAG) && ownerRecord()?.id === player.id) return LEVEL.owner;
  if (player.hasTag(CO_OWNER_TAG) || player.hasTag(OWNER_TAG)) return LEVEL.coowner;
  if (player.hasTag(ADMIN_TAG)) return LEVEL.admin;
  let lvl = player.hasTag(STAFF_TAG) ? LEVEL.staff : LEVEL.member;
  const custom = customRoleOf(player);
  if (custom) lvl = Math.max(lvl, Math.min(custom.level, LEVEL.admin));
  if (LIVE.operatorsAreStaff && isOperator(player)) lvl = Math.max(lvl, LEVEL.staff);
  return lvl;
}

/** Rubedo admin (/function rubedo/op): may op/deop others. Co-Owners and the Owner are admins too. @param {Player} player */
export function isAdmin(player) {
  return permLevel(player) >= LEVEL.admin;
}

/** Rubedo staff: may use moderation commands and gets alerts. Admins are staff too. @param {Player} player */
export function isStaff(player) {
  return permLevel(player) >= LEVEL.staff;
}

/**
 * Skips anti-cheat checks: staff, plus game operators (they could /give or
 * /gamemode anyway), unless Nerd Settings says to check operators too, or
 * Beta testing is on.
 * @param {Player} player
 */
export function isTrusted(player) {
  return isStaff(player) || (isOperator(player) && !(LIVE.checkOperators || LIVE.alertsToEveryone));
}

/** Anti-cheat whitelist tags (see moderation/whitelist.js) */
export const WL_FULL = "rubedo:wl:full"; // every check skips them
export const WL_AUTO = "rubedo:wl:auto"; // fly + gamemode only
export const WL_GM = "rubedo:wl:gm"; // fly + gamemode, given automatically with creative/spectator from the menu
export const WL_ORES = "rubedo:wl:ores"; // no Ore Alerts for this player (e.g. a legit strip-miner)
export const WL_FLY = "rubedo:wl:fly"; // survival flying turned on from the menu: the fly check skips them
/** The checks the auto whitelist skips */
export const AUTO_WHITELIST_CHECKS = ["fly", "gamemode"];

/** Players still loading in: id -> {min, max} tick. See JOIN_GRACE in config.js. */
const joining = new Map();
/** Players held in place by Rubedo (sky jail): checks except nuker/crasher ignore them. */
const held = new Set();
/** @param {string} id @param {boolean} on */
export function setHeld(id, on) {
  if (on) held.add(id);
  else held.delete(id);
}
/** End a player's join grace now (tests, or when they're clearly in). @param {Player} player */
export function endJoinGrace(player) {
  joining.delete(player.id);
}
/** Is this player still in their join grace? @param {Player} player */
export function isJoining(player) {
  return joining.has(player.id);
}
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (!initialSpawn) return;
  const now = system.currentTick;
  joining.set(player.id, { min: now + JOIN_GRACE.seconds * 20, max: now + JOIN_GRACE.maxSeconds * 20 });
});
world.afterEvents.playerLeave.subscribe(({ playerId }) => joining.delete(playerId));
system.runInterval(() => {
  if (!joining.size) return;
  const now = system.currentTick;
  for (const p of world.getPlayers()) {
    const g = joining.get(p.id);
    if (!g || now < g.min) continue;
    let ground = false;
    try {
      ground = p.isOnGround;
    } catch {}
    if (ground || now >= g.max) joining.delete(p.id);
  }
}, 5);

/** "full", "auto", "gm" (auto, from a gamemode change) or undefined. @param {Player} player */
export function whitelistOf(player) {
  if (player.hasTag(WL_FULL)) return "full";
  if (player.hasTag(WL_AUTO)) return "auto";
  if (player.hasTag(WL_GM)) return "gm";
  return undefined;
}

/**
 * Should this anti-cheat check skip the player? Staff and operators always;
 * whitelisted players for the checks their whitelist covers.
 * Players still loading in (not readable yet) are skipped: the check sees them a moment later.
 * @param {Player} player @param {string} check @param {{ignoreJoin?: boolean}} [opts] ignoreJoin: don't count join grace
 */
export function exempt(player, check, opts = {}) {
  if (!isValid(player)) return true;
  if (isTrusted(player)) return true;
  if (((!opts.ignoreJoin && joining.has(player.id)) || held.has(player.id)) && !JOIN_GRACE.ignoredChecksExcept.includes(check)) return true;
  if (check === "fly" && player.hasTag(WL_FLY)) return true;
  const wl = whitelistOf(player);
  if (wl === "full") return true;
  return !!wl && AUTO_WHITELIST_CHECKS.includes(check);
}

/** @param {Player} player */
export function gameModeOf(player) {
  try {
    return String(player.getGameMode()).toLowerCase();
  } catch {
    return "survival";
  }
}

/** @param {Player} player @param {string} id */
export function effectLevel(player, id) {
  try {
    const e = player.getEffect(id);
    return e ? e.amplifier + 1 : 0;
  } catch {
    return 0;
  }
}

/** @type {((player: Player) => string | undefined) | undefined} */
let regionPvpMode;
/** region.js tells us a region's own PvP combat control setting @param {(player: Player) => string | undefined} fn */
export function setRegionPvpResolver(fn) {
  regionPvpMode = fn;
}
/**
 * PvP combat control is on Relaxed for this player: combat checks only catch
 * obvious hackers. A region's own setting wins over Nerd Settings.
 * @param {Player} [player]
 */
export function pvpRelaxed(player) {
  let mode;
  try {
    if (player) mode = regionPvpMode?.(player);
  } catch {}
  return (mode === "normal" || mode === "relaxed" ? mode : LIVE.pvpMode) === "relaxed";
}

/** Is a module enabled? (in-game toggles override config) @param {keyof typeof MODULES} name */
export function moduleOn(name) {
  if (!isUnlocked()) return false; // nothing runs until /function rubedo/start
  const override = db_settings.get(`module.${name}`);
  return typeof override === "boolean" ? override : !!MODULES[name]?.enabled;
}

/** Modules whose punishment can be changed in game */
export const PUNISHABLE = /** @type {(keyof typeof MODULES)[]} */ (Object.keys(MODULES).filter((n) => "vl" in /** @type {any} */ (MODULES)[n]));
/** Chat checks: the only ones that can mute */
export const CHAT_MODULES = ["chatFilter", "spam"];
/** Violations before punishing, for checks that had none in config.js (e.g. placing) */
const DEFAULT_VL = 10;

/**
 * A module's settings with its punishment as chosen in game
 * (Rubedo Settings → Auto Mod), falling back to config.js.
 * @param {keyof typeof MODULES | string} name
 * @returns {{action?: string, vl?: number, banMinutes?: number, muteMinutes?: number, [k: string]: any}}
 */
export function moduleConfig(name) {
  const base = /** @type {any} */ (MODULES)[name] ?? {};
  const o = db_settings.get(`action.${name}`);
  if (!o || typeof o.action !== "string") return base;
  return { ...base, action: o.action, banMinutes: o.banMinutes ?? 0, muteMinutes: base.muteMinutes ?? 5, vl: base.vl || DEFAULT_VL };
}

/**
 * Set a module's punishment in game. Same as config.js = the override is removed.
 * @param {string} name @param {string} action "none" | "mute" | "kick" | "ban" @param {number} [banMinutes] 0 = forever
 */
export function setModuleAction(name, action, banMinutes = 0) {
  const base = /** @type {any} */ (MODULES)[name] ?? {};
  const same = (base.action ?? "none") === action && (action !== "ban" || (base.banMinutes ?? 0) === banMinutes);
  if (same) db_settings.delete(`action.${name}`);
  else db_settings.set(`action.${name}`, action === "ban" ? { action, banMinutes } : { action });
}

/** Message Rubedo admins only (tag "Op"), e.g. settings changes. @param {string} msg */
export function alertAdmins(msg) {
  for (const p of world.getPlayers()) if (isAdmin(p)) p.sendMessage(`${PREFIX} ${msg}`);
}

/** @param {string} msg */
export function alertStaff(msg) {
  for (const p of world.getPlayers()) if (isStaff(p)) p.sendMessage(`${PREFIX} ${msg}`);
}

export const BETA_TESTING_REMINDER = "§e⚠ Beta testing is ON! §7Everyone sees anti-cheat alerts and operators are checked. To turn it off: §fRubedo Settings → Nerd Settings → General§7.";

/**
 * Remind that Beta testing is on: everyone every 10 minutes (testers are
 * often Members while testing, and everyone sees the alerts anyway), and
 * Staff when they close Rubedo Settings.
 * @param {Player} [only]
 */
export function remindBetaTesting(only) {
  if (!LIVE.alertsToEveryone) return;
  for (const p of only ? [only] : world.getPlayers()) if (isValid(p)) p.sendMessage(`${PREFIX} ${BETA_TESTING_REMINDER}`);
}
system.runInterval(() => remindBetaTesting(), 12000);

/**
 * An anti-cheat alert (a flag or an automatic punishment): Staff and up, or
 * everyone while "Beta testing" is on
 * (Nerd Settings → General), so testers with the Member role can see them.
 * @param {string} msg
 */
export function alertCheck(msg) {
  if (!LIVE.alertsToEveryone) return alertStaff(msg);
  for (const p of world.getPlayers()) p.sendMessage(`${PREFIX} ${msg}`);
}

/** Wildcard match: "minecraft:*_spawn_egg" */
export function wildcard(pattern, text) {
  if (!pattern.includes("*")) return pattern === text;
  return new RegExp("^" + pattern.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$").test(text);
}

/**
 * Kick a player with a multi-line reason (from original Rubedo utils.kick).
 * @param {Player} player
 * @param {string[]} message
 * @param {() => void} [onFail] called if the kick fails (e.g. world host)
 * @param {() => void} [onOk] called once they've been kicked
 */
export function kick(player, message = [], onFail, onOk) {
  system.run(() => {
    const name = player.name.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    try {
      const res = world.getDimension("overworld").runCommand(`kick "${name}" §r\n${message.join("\n")}`);
      if (res.successCount === 0) onFail?.();
      else onOk?.();
    } catch {
      onFail?.();
    }
  });
}

// ─────────────────────────── Violations ───────────────────────────

/** @type {Map<string, Record<string, number>>} */
const violations = new Map();
/** @type {{time: string, line: string}[]} */
export const flagLog = [];
/** @type {Map<string, number>} */
const lastAlert = new Map();

/** @type {(player: Player, module: string) => void} */
let punishHandler = () => {};
/** Set by moderation/ban.js so utils doesn't import it (avoids a cycle). */
export function setPunishHandler(fn) {
  punishHandler = fn;
}

export function getViolations(player) {
  return violations.get(player.id) ?? {};
}
export function clearViolations(player) {
  if (player) violations.delete(player.id);
  else violations.clear();
}

/** @type {((player: Player, module: string) => void) | undefined} */
let flagListener;
/** Called for every flag (Player History counts them). @param {(player: Player, module: string) => void} fn */
export function setFlagListener(fn) {
  flagListener = fn;
}

/**
 * "at 120.4, -58.0, 340.7 (overworld) · 16:38:09 UTC · tick 123456" for Beta testing.
 * @param {Player} player
 */
function flagWhere(player) {
  try {
    const { x, y, z } = player.location;
    const dim = player.dimension.id.replace("minecraft:", "");
    const t = new Date().toISOString().slice(11, 19);
    return `at ${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)} (${dim}) · ${t} UTC · tick ${system.currentTick}`;
  } catch {
    return "";
  }
}

/**
 * Record a failed check. Safe to call from before-events (side effects are deferred).
 * @param {Player} player
 * @param {keyof typeof MODULES} module
 * @param {string} detail
 */
export function flag(player, module, detail, weight = 1) {
  const vls = violations.get(player.id) ?? {};
  vls[module] = (vls[module] ?? 0) + weight;
  try {
    flagListener?.(player, module);
  } catch {}
  violations.set(player.id, vls);
  const vl = vls[module];

  // Beta testing: exactly where and when, to track down bugs
  const where = LIVE.alertsToEveryone ? flagWhere(player) : "";
  const beta = isBetaFlag(module, detail);
  const line = `${player.name} failed ${module}${beta ? " [BETA]" : ""} (${detail}) VL ${vl.toFixed(1)}${where ? ` ${where}` : ""}`;
  console.warn(`[Rubedo] ${line}`);
  flagLog.push({ time: new Date().toISOString(), line });
  if (flagLog.length > 100) flagLog.shift();

  const key = `${player.id}:${module}`;
  const now = system.currentTick;
  const alert = now - (lastAlert.get(key) ?? -1e9) >= 20;
  if (alert) lastAlert.set(key, now);

  const cfg = moduleConfig(module);
  const punish = LIVE.autoPunish && cfg && cfg.action && cfg.action !== "none" && cfg.vl && vl >= cfg.vl;

  system.run(() => {
    if (alert) alertCheck(`§e${player.name}§7 failed §c${module}${beta ? " §e[BETA]" : ""}§7 (${detail}) §8VL ${vl.toFixed(2)}${where ? `\n  §8${where}` : ""}`);
    if (punish && isValid(player)) {
      vls[module] = 0;
      punishHandler(player, module);
    }
  });
}

system.runInterval(() => {
  for (const vls of violations.values()) {
    for (const k of Object.keys(vls)) {
      vls[k] = Math.max(0, vls[k] - VL_DECAY.amount);
      if (vls[k] === 0) delete vls[k];
    }
  }
}, VL_DECAY.intervalTicks);

world.afterEvents.playerLeave.subscribe(({ playerId }) => violations.delete(playerId));

/** Players Rubedo itself just teleported (menu buttons, freeze, sky jail): not a hack */
const rubedoTeleports = new Map();
/** Call right before Rubedo teleports a player. @param {import("@minecraft/server").Player} player */
export function noteTeleport(player) {
  try {
    rubedoTeleports.set(player.id, system.currentTick);
  } catch {}
}
/** Did Rubedo teleport this player in the last few ticks? @param {string} id */
export function teleportedByRubedo(id, ticks = 10) {
  const t = rubedoTeleports.get(id);
  return t !== undefined && system.currentTick - t <= ticks;
}

/**
 * Why the anti-cheat skips this player for a check (undefined = it doesn't).
 * Only the reasons a tester can fix: their role, creative/spectator, a whitelist.
 * @param {Player} player @param {string} check
 */
export function skipReason(player, check) {
  if (!isValid(player)) return undefined;
  const lvl = permLevel(player);
  if (lvl >= LEVEL.staff) return `you're ${["Member", "Staff", "Admin", "Co-Owner", "Owner"][lvl]} (staff are never checked). To test, run /function rubedo/deop`;
  const gm = gameModeOf(player);
  if (gm === "creative" || gm === "spectator") return `you're in ${gm}`;
  if (exempt(player, check, { ignoreJoin: true }) && !held.has(player.id)) return "you're whitelisted";
  return undefined;
}

/** When each player was last told (key: "id|checks") */
const skipTold = new Map();
/**
 * Beta testing only: tell a player, at most once a minute, that the checks for
 * what they just did skip them, and why. @param {Player} player @param {string[]} checks
 */
export function skipNotice(player, checks) {
  if (!LIVE.alertsToEveryone || !isValid(player)) return;
  const list = checks.filter((c) => moduleOn(/** @type {any} */ (c)) && skipReason(player, c));
  if (!list.length) return;
  const key = `${player.id}|${list.join(",")}`;
  const now = system.currentTick;
  if (now - (skipTold.get(key) ?? -1e9) < 1200) return;
  skipTold.set(key, now);
  const names = list.join(", ");
  const reason = skipReason(player, list[0]);
  system.run(() => {
    try {
      player.sendMessage(`§e[Beta testing] §7Rubedo isn't checking you for §f${names}§7: ${reason}.`);
    } catch {}
  });
}
