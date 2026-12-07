import { world, system, Player, PlayerPermissionLevel } from "@minecraft/server";
import { STAFF_TAG, ADMIN_TAG, PREFIX, MODULES, VL_DECAY, OPERATORS_ARE_STAFF } from "../config.js";
import { db_settings } from "./db.js";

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

/** Rubedo admin (/function rubedo/op): may op/deop others. @param {Player} player */
export function isAdmin(player) {
  return player.hasTag(ADMIN_TAG);
}

/** Rubedo staff: may use moderation commands and gets alerts. Admins are staff too. @param {Player} player */
export function isStaff(player) {
  return player.hasTag(STAFF_TAG) || isAdmin(player) || (OPERATORS_ARE_STAFF && isOperator(player));
}

/** Skips anti-cheat checks: staff, plus game operators (they can't be hacked into op). @param {Player} player */
export function isTrusted(player) {
  return isStaff(player) || isOperator(player);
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

/** Is a module enabled? (in-game toggles override config) @param {keyof typeof MODULES} name */
export function moduleOn(name) {
  const override = db_settings.get(`module.${name}`);
  return typeof override === "boolean" ? override : !!MODULES[name]?.enabled;
}

/** Message Rubedo admins only (tag "Op"), e.g. settings changes. @param {string} msg */
export function alertAdmins(msg) {
  for (const p of world.getPlayers()) if (isAdmin(p)) p.sendMessage(`${PREFIX} ${msg}`);
}

/** @param {string} msg */
export function alertStaff(msg) {
  for (const p of world.getPlayers()) if (isStaff(p)) p.sendMessage(`${PREFIX} ${msg}`);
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
 */
export function kick(player, message = [], onFail) {
  system.run(() => {
    const name = player.name.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    try {
      const res = world.getDimension("overworld").runCommand(`kick "${name}" §r\n${message.join("\n")}`);
      if (res.successCount === 0) onFail?.();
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

/**
 * Record a failed check. Safe to call from before-events (side effects are deferred).
 * @param {Player} player
 * @param {keyof typeof MODULES} module
 * @param {string} detail
 */
export function flag(player, module, detail, weight = 1) {
  const vls = violations.get(player.id) ?? {};
  vls[module] = (vls[module] ?? 0) + weight;
  violations.set(player.id, vls);
  const vl = vls[module];

  const line = `${player.name} failed ${module} (${detail}) VL ${vl.toFixed(1)}`;
  console.warn(`[Rubedo] ${line}`);
  flagLog.push({ time: new Date().toISOString(), line });
  if (flagLog.length > 100) flagLog.shift();

  const key = `${player.id}:${module}`;
  const now = system.currentTick;
  const alert = now - (lastAlert.get(key) ?? -1e9) >= 20;
  if (alert) lastAlert.set(key, now);

  const cfg = MODULES[module];
  const punish = cfg && cfg.action && cfg.action !== "none" && cfg.vl && vl >= cfg.vl;

  system.run(() => {
    if (alert) alertStaff(`§e${player.name}§7 failed §c${module}§7 (${detail}) §8VL ${vl.toFixed(1)}`);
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
