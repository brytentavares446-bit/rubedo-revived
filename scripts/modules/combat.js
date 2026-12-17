import { world, system } from "@minecraft/server";
import { onAttack } from "../core/attack.js";
import { COMBAT } from "../config.js";
import { flag, exempt, moduleOn, gameModeOf, isValid } from "../core/utils.js";
import { hitbox } from "./reach.js";
import { isFullSolid } from "./movement.js";

/**
 * Anti KillAura / AutoClicker (new in Rubedo Revived)
 * --------------------------------------------------------------------------
 * - Hitting a target far outside your view direction
 * - Hitting many different targets within a few ticks
 * - More than maxCps hits per second
 * - GhostHand [BETA]: hitting through a full solid block (every line from
 *   your eyes to the target goes through stone, logs, dirt…)
 * With the beta API the offending hits are cancelled, not just flagged.
 * --------------------------------------------------------------------------
 */

/**
 * Is a full solid block in the way on the straight line from a to b?
 * The last bit next to the target is skipped (it may stand in a doorway).
 * @param {import("@minecraft/server").Dimension} dim @param {import("@minecraft/server").Vector3} a @param {import("@minecraft/server").Vector3} b
 */
function blockedLine(dim, a, b) {
  const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const steps = Math.ceil(len / 0.1);
  for (let i = 1; i < steps - 1; i++) {
    const t = i / steps;
    try {
      const blk = dim.getBlock({ x: Math.floor(a.x + (b.x - a.x) * t), y: Math.floor(a.y + (b.y - a.y) * t), z: Math.floor(a.z + (b.z - a.z) * t) });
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
  const t = target.location;
  const [hw, h] = hitbox(target.typeId);
  const near = { x: Math.max(t.x - hw, Math.min(eye.x, t.x + hw)), y: Math.max(t.y, Math.min(eye.y, t.y + h)), z: Math.max(t.z - hw, Math.min(eye.z, t.z + hw)) };
  let hit;
  for (const p of [near, { x: t.x, y: t.y + h / 2, z: t.z }, { x: t.x, y: t.y + h - 0.1, z: t.z }, { x: t.x, y: t.y + 0.1, z: t.z }]) {
    hit = blockedLine(dim, eye, p);
    if (!hit) return undefined;
  }
  return hit;
}

/** @type {Map<string, {hits: number[], targets: {id: string, t: number}[], buf: number, ghost?: number}>} */
const state = new Map();

onAttack((player, hitEntity, ctx) => {
  if (!isValid(hitEntity) || !moduleOn("combat") || exempt(player, "combat") || gameModeOf(player) === "creative") return;

  const now = system.currentTick;
  let s = state.get(player.id);
  if (!s) state.set(player.id, (s = { hits: [], targets: [], buf: 0 }));
  const blocked = ctx.canCancel ? " (blocked)" : "";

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
    if (angle > COMBAT.maxAngle) {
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
    if ((s.ghost = (s.ghost ?? 0) + 1) >= 2) {
      s.ghost = 0;
      flag(player, "combat", `ghosthand: hit ${hitEntity.typeId.replace("minecraft:", "")} through ${wall.replace("minecraft:", "").replace(/_/g, " ")}${blocked}`);
    }
  } else s.ghost = Math.max(0, (s.ghost ?? 0) - 0.5);

  // Multi-target
  s.targets = s.targets.filter((x) => now - x.t <= COMBAT.targetWindowTicks);
  s.targets.push({ id: hitEntity.id, t: now });
  const distinct = new Set(s.targets.map((x) => x.id)).size;
  if (distinct >= COMBAT.maxTargets) {
    ctx.cancel();
    s.targets = [];
    flag(player, "combat", `killaura: ${distinct} targets in ${COMBAT.targetWindowTicks} ticks${blocked}`, 2);
  }

  // CPS: hits past the limit are cancelled
  s.hits = s.hits.filter((x) => now - x < 20);
  s.hits.push(now);
  if (s.hits.length > COMBAT.maxCps) {
    ctx.cancel();
    if (s.hits.length === COMBAT.maxCps + 1) flag(player, "combat", `autoclicker: >${COMBAT.maxCps} CPS${blocked}`);
  }
});

world.afterEvents.playerLeave.subscribe(({ playerId }) => state.delete(playerId));
