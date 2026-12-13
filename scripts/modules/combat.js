import { world, system } from "@minecraft/server";
import { onAttack } from "../core/attack.js";
import { COMBAT } from "../config.js";
import { flag, exempt, moduleOn, gameModeOf, isValid } from "../core/utils.js";
import { hitbox } from "./reach.js";

/**
 * Anti KillAura / AutoClicker (new in Rubedo Revived)
 * --------------------------------------------------------------------------
 * - Hitting a target far outside your view direction
 * - Hitting many different targets within a few ticks
 * - More than maxCps hits per second
 * With the beta API the offending hits are cancelled, not just flagged.
 * --------------------------------------------------------------------------
 */

/** @type {Map<string, {hits: number[], targets: {id: string, t: number}[], buf: number}>} */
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
