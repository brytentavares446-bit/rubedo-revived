import { world, system, InputPermissionCategory } from "@minecraft/server";
import { onAttack } from "../core/attack.js";
import { COMBAT } from "../config.js";
import { flag, exempt, moduleOn, gameModeOf, isValid, pvpRelaxed, effectLevel } from "../core/utils.js";
import { hitbox } from "./reach.js";
import { isFullSolid, TP_TAG, idleTicks, recentPositions } from "./movement.js";
import { usesTouch } from "./place.js";
import { isFrozen } from "../moderation/freeze.js";

/**
 * Anti KillAura / AutoClicker (new in Rubedo Revived)
 * --------------------------------------------------------------------------
 * - Hitting a target far outside your view direction
 * - Hitting many different targets within a few ticks
 * - More than maxCps hits per second
 * - GhostHand: hitting through a full solid block (every line from
 *   your eyes to the target goes through stone, logs, dirt…)
 * With the beta API the offending hits are cancelled, not just flagged.
 * --------------------------------------------------------------------------
 */

/**
 * Is a full solid block in the way on the straight line from a to b?
 * The last bit next to the target is skipped (it may stand in a doorway),
 * and so is the block the target point itself is in (a mob pushed half into
 * a wall can still be hit).
 * @param {import("@minecraft/server").Dimension} dim @param {import("@minecraft/server").Vector3} a @param {import("@minecraft/server").Vector3} b
 */
function blockedLine(dim, a, b) {
  const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const steps = Math.ceil(len / 0.1);
  const end = { x: Math.floor(b.x), y: Math.floor(b.y), z: Math.floor(b.z) };
  for (let i = 1; i < steps - 1; i++) {
    const t = i / steps;
    const at = { x: Math.floor(a.x + (b.x - a.x) * t), y: Math.floor(a.y + (b.y - a.y) * t), z: Math.floor(a.z + (b.z - a.z) * t) };
    if (at.x === end.x && at.y === end.y && at.z === end.z) continue;
    try {
      const blk = dim.getBlock(at);
      if (blk && isFullSolid(blk.typeId)) return blk.typeId;
    } catch {}
  }
  return undefined;
}

/**
 * The block between the attacker and every part of the target (middle, top,
 * feet and nearest point), or undefined if any of them can be seen.
 * @param {import("@minecraft/server").Player} player @param {import("@minecraft/server").Entity} target
 */
function throughBlock(player, target) {
  const eye = player.getHeadLocation();
  const dim = player.dimension;
  const eyeBlock = dim.getBlock({ x: Math.floor(eye.x), y: Math.floor(eye.y), z: Math.floor(eye.z) });
  if (eyeBlock && isFullSolid(eyeBlock.typeId)) return undefined; // their head is in a block: phase handles that
  const [hw, h] = hitbox(target.typeId);
  /** @param {import("@minecraft/server").Vector3} t */
  const points = (t) => [
    { x: Math.max(t.x - hw, Math.min(eye.x, t.x + hw)), y: Math.max(t.y, Math.min(eye.y, t.y + h)), z: Math.max(t.z - hw, Math.min(eye.z, t.z + hw)) },
    { x: t.x, y: t.y + h / 2, z: t.z },
    { x: t.x, y: t.y + h - 0.1, z: t.z },
    { x: t.x, y: t.y + 0.1, z: t.z },
  ];
  /** The edges of the hitbox: only a corner of it may stick out from behind a wall @param {import("@minecraft/server").Vector3} t */
  const corners = (t) => {
    const c = [];
    for (const y of [t.y + 0.1, t.y + h / 2, t.y + h - 0.1]) for (const [ox, oz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) c.push({ x: t.x + ox * (hw - 0.05), y, z: t.z + oz * (hw - 0.05) });
    return c;
  };
  let hit;
  for (const p of points(target.location)) {
    hit = blockedLine(dim, eye, p);
    if (!hit) return undefined;
  }
  for (const p of corners(target.location)) if (!blockedLine(dim, eye, p)) return undefined;
  // Lag: the attacker saw them where they were a moment ago (a player
  // stepping behind a wall can still be hit for a few ticks)
  if (target.typeId === "minecraft:player") {
    for (const at of recentPositions(target.id, 6)) {
      for (const p of [...points(at), ...corners(at)]) if (!blockedLine(dim, eye, p)) return undefined;
    }
  }
  return hit;
}

/** @type {Map<string, {hits: number[], targets: {id: string, t: number, yaw: number}[], buf: number, ghost?: number}>} */
const state = new Map();

onAttack((player, hitEntity, ctx) => {
  if (!isValid(hitEntity) || !moduleOn("combat") || exempt(player, "combat") || gameModeOf(player) === "creative") return;

  const now = system.currentTick;
  let s = state.get(player.id);
  if (!s) state.set(player.id, (s = { hits: [], targets: [], buf: 0 }));
  const blocked = ctx.canCancel ? " (blocked)" : "";
  // PvP combat control on Relaxed: only obvious hackers
  const relaxed = pvpRelaxed(player);
  const maxAngle = relaxed ? Math.max(COMBAT.maxAngle, 140) : COMBAT.maxAngle;
  const maxTargets = relaxed ? Math.max(COMBAT.maxTargets, 4) : COMBAT.maxTargets;
  const maxCps = relaxed ? Math.max(COMBAT.maxCps, 25) : COMBAT.maxCps;

  // Angle between aim and target
  const eye = player.getHeadLocation();
  const t = hitEntity.location;
  const [, h] = hitbox(hitEntity.typeId);
  const v = { x: t.x - eye.x, y: t.y + h / 2 - eye.y, z: t.z - eye.z };
  const len = Math.hypot(v.x, v.y, v.z);
  if (len > 1.5) {
    const view = player.getViewDirection();
    const dot = (v.x * view.x + v.y * view.y + v.z * view.z) / len;
    const angle = (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
    if (angle > maxAngle) {
      ctx.cancel(); // nobody hits what's behind them
      if (++s.buf >= 3) {
        s.buf = 1;
        flag(player, "combat", `killaura: hit target ${angle.toFixed(0)}° off-view${blocked}`);
      }
    } else s.buf = Math.max(0, s.buf - 0.5);
  }

  // GhostHand: hitting through a wall
  const wall = throughBlock(player, hitEntity);
  if (wall) {
    ctx.cancel();
    if ((s.ghost = (s.ghost ?? 0) + 1) >= (relaxed ? 4 : 2)) {
      s.ghost = 0;
      flag(player, "combat", `ghosthand: hit ${hitEntity.typeId.replace("minecraft:", "")} through ${wall.replace("minecraft:", "").replace(/_/g, " ")}${blocked}`);
    }
  } else s.ghost = Math.max(0, (s.ghost ?? 0) - 0.5);

  // Multi-target
  // Killaura hits everyone around you; a real player in a crowd (a mob farm,
  // a team fight) hits targets bunched up in front. So the targets must be
  // spread at least 60° apart around them (120° on touch controls: you can
  // tap anything on the screen).
  s.targets = s.targets.filter((x) => now - x.t <= COMBAT.targetWindowTicks);
  s.targets.push({ id: hitEntity.id, t: now, yaw: Math.atan2(v.z, v.x) });
  const distinct = new Set(s.targets.map((x) => x.id)).size;
  let spread = 0;
  for (const a of s.targets) {
    for (const b of s.targets) {
      if (a.id === b.id) continue;
      let d = Math.abs(a.yaw - b.yaw);
      if (d > Math.PI) d = 2 * Math.PI - d;
      spread = Math.max(spread, (d * 180) / Math.PI);
    }
  }
  if (distinct >= maxTargets && spread >= (usesTouch(player) ? 120 : 60)) {
    ctx.cancel();
    s.targets = [];
    flag(player, "combat", `killaura: ${distinct} targets in ${COMBAT.targetWindowTicks} ticks${blocked}`, 2);
  }

  // CPS: hits past the limit are cancelled
  s.hits = s.hits.filter((x) => now - x < 20);
  s.hits.push(now);
  if (s.hits.length > maxCps) {
    ctx.cancel();
    if (s.hits.length === maxCps + 1) flag(player, "combat", `autoclicker: >${maxCps} CPS${blocked}`);
  }
});

world.afterEvents.playerLeave.subscribe(({ playerId }) => state.delete(playerId));

/**
 * Velocity (anti-knockback)
 * --------------------------------------------------------------------------
 * A hit always knocks you back a bit (even full netherite only cuts it by
 * 40%). Anti-knockback hacks don't move AT ALL. After a melee hit we watch
 * the player for a few ticks; not moving even a tiny bit, COMBAT.velocityBuffer
 * hits in a row, is flagged. Skipped when a block behind them stops the
 * knockback, in cobwebs, riding, frozen, with movement turned off, when
 * the hit can't hurt them (0 damage, Resistance V or more), when a command
 * block holds them in place (the rubedo:tp tag), or when their game stopped
 * sending anything (2 seconds without moving or turning before the hit).
 * Lag: a laggy player doesn't move either (nothing reaches the server), but
 * then everything they missed arrives at once. So each still hit waits one
 * more second: a sudden catch-up jump in that time means it was lag.
 * --------------------------------------------------------------------------
 */
const VELOCITY_TICKS = 6;
/** Ticks to wait for a lag catch-up after a still hit */
const LAG_WAIT = 20;
/** A jump this big in one tick (blocks, sideways) is a lag catch-up, not walking or sprinting */
const CATCH_UP = 0.7;
/**
 * @type {Map<string, {from: import("@minecraft/server").Vector3, until: number, moved: number, zeroHits: number, pending: boolean,
 *   prev?: import("@minecraft/server").Vector3, judging: {at: number, lagged: boolean}[]}>}
 */
const kb = new Map();

/** Would something stop the knockback? @param {import("@minecraft/server").Player} p @param {import("@minecraft/server").Entity} attacker */
function knockbackBlocked(p, attacker) {
  const { x, y, z } = p.location;
  let dx = x - attacker.location.x,
    dz = z - attacker.location.z;
  const len = Math.hypot(dx, dz) || 1;
  dx /= len;
  dz /= len;
  const STOPS = /fence|wall|pane|door|glass|leaves|slab|stairs|bars|web/;
  for (const h of [0.1, 1.1, 1.7]) {
    for (const d of [0, 0.7]) {
      try {
        const b = p.dimension.getBlock({ x: Math.floor(x + dx * d), y: Math.floor(y + h), z: Math.floor(z + dz * d) });
        if (!b || b.isAir || b.isLiquid) continue;
        if (d === 0 && /web/.test(b.typeId)) return true; // stuck in a cobweb
        if (d > 0 && (isFullSolid(b.typeId) || STOPS.test(b.typeId))) return true;
      } catch {
        return true;
      }
    }
  }
  return false;
}

world.afterEvents.entityHurt.subscribe(({ hurtEntity, damageSource, damage }) => {
  if (!COMBAT.velocity || hurtEntity.typeId !== "minecraft:player" || damageSource.cause !== "entityAttack") return;
  // A hit that can't hurt them (Resistance V or more, like a spawn or shop
  // that makes players safe) doesn't knock them back either
  if (!(damage > 0) || effectLevel(/** @type {import("@minecraft/server").Player} */ (hurtEntity), "resistance") >= 5) return;
  const attacker = damageSource.damagingEntity;
  const p = /** @type {import("@minecraft/server").Player} */ (hurtEntity);
  if (!attacker || !isValid(attacker) || !isValid(p) || !moduleOn("combat") || exempt(p, "combat") || pvpRelaxed(p)) return;
  const gm = gameModeOf(p);
  if (gm === "creative" || gm === "spectator") return;
  let s = kb.get(p.id);
  if (s?.pending) return; // already watching the last hit
  try {
    if (p.getComponent("minecraft:riding")) return;
    if (p.inputPermissions?.isPermissionCategoryEnabled?.(InputPermissionCategory.Movement) === false) return;
  } catch {}
  if (isFrozen(p) || knockbackBlocked(p, attacker)) return;
  // Held in place by a command block (tag @p add rubedo:tp), or their game
  // stopped sending anything (a phone switched to another app, a frozen game:
  // not moving or turning at all for 2 seconds before the hit)
  if (p.hasTag(TP_TAG) || idleTicks(p) >= 40) return;
  if (!s) kb.set(p.id, (s = { from: { ...p.location }, until: 0, moved: 0, zeroHits: 0, pending: false, judging: [] }));
  s.from = { ...p.location };
  if (!s.judging.length) s.prev = { ...p.location };
  s.until = system.currentTick + VELOCITY_TICKS;
  s.moved = 0;
  s.pending = true;
});

system.runInterval(() => {
  if (!kb.size) return;
  const now = system.currentTick;
  for (const [id, s] of kb) {
    if (!s.pending && !s.judging.length) continue;
    const p = world.getPlayers().find((q) => q.id === id);
    if (!p || !isValid(p)) {
      kb.delete(id);
      continue;
    }
    const l = p.location;
    // A sudden jump: everything they missed arrived at once (lag)
    const step = s.prev ? Math.hypot(l.x - s.prev.x, l.z - s.prev.z) : 0;
    s.prev = { ...l };
    if (step >= CATCH_UP) for (const j of s.judging) j.lagged = true;
    while (s.judging.length && now >= s.judging[0].at) {
      const j = /** @type {{at: number, lagged: boolean}} */ (s.judging.shift());
      if (j.lagged) continue; // lag, not anti-knockback
      if (++s.zeroHits >= COMBAT.velocityBuffer && COMBAT.velocity) {
        flag(/** @type {import("@minecraft/server").Player} */ (p), "combat", `velocity: didn't move after ${s.zeroHits} hits (anti-knockback)`);
      }
    }
    if (!s.pending) continue;
    s.moved = Math.max(s.moved, Math.hypot(l.x - s.from.x, l.y - s.from.y, l.z - s.from.z));
    if (now < s.until) continue;
    s.pending = false;
    if (s.moved >= 0.02) {
      s.zeroHits = 0;
      s.judging = [];
      continue;
    }
    // Didn't move: wait a moment to see if it was lag
    s.judging.push({ at: now + LAG_WAIT, lagged: false });
  }
}, 1);

world.afterEvents.playerLeave.subscribe(({ playerId }) => kb.delete(playerId));
