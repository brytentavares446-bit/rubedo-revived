import { world, system } from "@minecraft/server";
/** @typedef {import("@minecraft/server").Player} Player */
/** @typedef {import("@minecraft/server").Entity} Entity */
import { BETA } from "./beta.js";
import { skipNotice } from "./utils.js";

/**
 * One hook for melee attacks, used by the reach and combat checks.
 * With the beta API, checks run in playerItemAttackEntity *before* the hit
 * lands and can cancel it. On the stable build they run in the cancellable
 * entityHurt before-event instead. Older games run them after the hit and
 * can only flag. If the beta event ever misses a hit, the after-event runs the checks
 * so nothing slips through.
 *
 * @typedef {{ cancel: () => void, canCancel: boolean, aim?: import("@minecraft/server").Vector3 }} AttackCtx
 * @typedef {(player: Player, target: Entity, ctx: AttackCtx) => void} AttackHandler
 */

/** @type {AttackHandler[]} */
const handlers = [];
/** @param {AttackHandler} fn */
export function onAttack(fn) {
  handlers.push(fn);
}

/** Pairs already checked by the before-event this tick: "playerId|targetId" */
const checked = new Set();
let checkedTick = -1;

function run(player, target, ctx) {
  skipNotice(player, ["reach", "combat"]);
  for (const h of handlers) {
    try {
      h(player, target, ctx);
    } catch (e) {
      console.warn(`[Rubedo] attack check error: ${e}`);
    }
  }
}

if (BETA.attack) {
  /** @type {any} */ (world.beforeEvents).playerItemAttackEntity.subscribe((ev) => {
    if (checkedTick !== system.currentTick) {
      checked.clear();
      checkedTick = system.currentTick;
    }
    checked.add(`${ev.player.id}|${ev.target.id}`);
    run(ev.player, ev.target, { cancel: () => (ev.cancel = true), canCancel: true, aim: ev.aimDirection });
  });
}

// Stable (2.10+): no attack before-event, but entityHurt can be cancelled
// before the damage lands. Melee hits by players run the checks here, so
// reach and killaura hits are blocked on the normal build too.
else if (BETA.hurt) {
  world.beforeEvents.entityHurt.subscribe((ev) => {
    const attacker = ev.damageSource.damagingEntity;
    if (attacker?.typeId !== "minecraft:player" || ev.damageSource.cause !== "entityAttack") return;
    if (checkedTick !== system.currentTick) {
      checked.clear();
      checkedTick = system.currentTick;
    }
    checked.add(`${attacker.id}|${ev.hurtEntity.id}`);
    run(/** @type {Player} */ (attacker), ev.hurtEntity, { cancel: () => (ev.cancel = true), canCancel: true });
  });
}

world.afterEvents.entityHitEntity.subscribe(({ damagingEntity, hitEntity }) => {
  if (damagingEntity.typeId !== "minecraft:player") return;
  const key = `${damagingEntity.id}|${hitEntity.id}`;
  if (checkedTick === system.currentTick && checked.has(key)) return;
  run(/** @type {Player} */ (damagingEntity), hitEntity, { cancel: () => {}, canCancel: false });
});
