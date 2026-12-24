import { world } from "@minecraft/server";
import { COMBAT } from "../config.js";
import { flag, exempt, moduleOn, gameModeOf, isValid, pvpRelaxed } from "../core/utils.js";
import { BETA } from "../core/beta.js";
import { onAttack } from "../core/attack.js";
import { recentPositions } from "./movement.js";

/**
 * Minecraft Bedrock Anti Reach
 * @license MIT
 * @author Smell of curry, Visual1mpact (original), Rubedo Revived
 * --------------------------------------------------------------------------
 * Cancels block interacting, breaking and placing further than
 * maxBlockReach (7, as in the original). Melee hits are now measured from
 * the eyes to the target's hitbox. With the beta API, hits and block
 * placements beyond reach are cancelled before they happen.
 * --------------------------------------------------------------------------
 */

/** @param {import("@minecraft/server").Player} player @param {import("@minecraft/server").Vector3} b */
function blockDistance(player, b) {
  const e = player.getHeadLocation();
  return Math.hypot(b.x + 0.5 - e.x, b.y + 0.5 - e.y, b.z + 0.5 - e.z);
}

/** @param {import("@minecraft/server").Player} p */
const skip = (p) => !moduleOn("reach") || exempt(p, "reach") || gameModeOf(p) === "creative";

world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
  if (ev.cancel || skip(ev.player)) return;
  const d = blockDistance(ev.player, ev.block.location);
  if (d > COMBAT.maxBlockReach) {
    ev.cancel = true;
    if (ev.isFirstEvent) flag(ev.player, "reach", `used block ${d.toFixed(1)} blocks away`);
  }
});

world.beforeEvents.playerBreakBlock.subscribe((ev) => {
  if (ev.cancel || skip(ev.player)) return;
  const d = blockDistance(ev.player, ev.block.location);
  if (d > COMBAT.maxBlockReach) {
    ev.cancel = true;
    flag(ev.player, "reach", `broke block ${d.toFixed(1)} blocks away`);
  }
});

if (BETA.place) {
  /** @type {any} */ (world.beforeEvents).playerPlaceBlock.subscribe((ev) => {
    if (ev.cancel || skip(ev.player)) return;
    const d = blockDistance(ev.player, ev.block.location);
    if (d > COMBAT.maxBlockReach) {
      ev.cancel = true;
      flag(ev.player, "reach", `placed block ${d.toFixed(1)} blocks away`);
    }
  });
} else {
  world.afterEvents.playerPlaceBlock.subscribe(({ player, block }) => {
    if (skip(player)) return;
    const d = blockDistance(player, block.location);
    if (d > COMBAT.maxBlockReach) {
      block.setType("minecraft:air");
      flag(player, "reach", `placed block ${d.toFixed(1)} blocks away`);
    }
  });
}

// Approximate hitboxes [half width, height]; unknown mobs get a generous default.
const HITBOX = {
  "minecraft:player": [0.3, 1.8],
  "minecraft:zombie": [0.3, 1.9],
  "minecraft:skeleton": [0.3, 1.9],
  "minecraft:creeper": [0.3, 1.7],
  "minecraft:spider": [0.7, 0.9],
  "minecraft:enderman": [0.3, 2.9],
  "minecraft:iron_golem": [0.7, 2.9],
  "minecraft:ravager": [1.0, 2.2],
  "minecraft:ghast": [2.0, 4.0],
  "minecraft:happy_ghast": [2.0, 4.0],
  "minecraft:wither": [0.5, 3.5],
  "minecraft:warden": [0.45, 2.9],
  "minecraft:elder_guardian": [1.0, 2.0],
  "minecraft:horse": [0.7, 1.6],
  "minecraft:camel": [0.85, 2.4],
  "minecraft:camel_husk": [0.85, 2.4],
  "minecraft:sniffer": [1.0, 1.75],
  "minecraft:creaking": [0.45, 2.7],
  "minecraft:slime": [1.05, 2.1],
  "minecraft:magma_cube": [1.05, 2.1],
};
// Huge, or not mobs at all (paintings, item frames): never checked
const SKIP = new Set(["minecraft:ender_dragon", "minecraft:ender_crystal", "minecraft:end_crystal", "minecraft:painting", "minecraft:item_frame", "minecraft:glow_item_frame", "minecraft:leash_knot"]);
export const hitbox = (typeId) => HITBOX[typeId] ?? [0.75, 2.0];

/** Distance from a player's eyes to an entity's hitbox (at `t`, or where it is now) */
export function entityDistance(player, target, t = target.location) {
  const eye = player.getHeadLocation();
  const [hw, h] = hitbox(target.typeId);
  const cx = Math.max(t.x - hw, Math.min(eye.x, t.x + hw));
  const cy = Math.max(t.y, Math.min(eye.y, t.y + h));
  const cz = Math.max(t.z - hw, Math.min(eye.z, t.z + hw));
  return Math.hypot(eye.x - cx, eye.y - cy, eye.z - cz);
}

/** Spears reach further than other weapons (4.5 blocks instead of 3) @param {import("@minecraft/server").Player} player */
function holdsSpear(player) {
  try {
    return !!player.getComponent("minecraft:equippable")?.getEquipment(/** @type {any} */ ("Mainhand"))?.typeId.endsWith("_spear");
  } catch {
    return false;
  }
}

onAttack((player, target, ctx) => {
  if (!isValid(player) || !isValid(target) || skip(player) || SKIP.has(target.typeId)) return;
  // Lag: the attacker saw a player target where it was a moment ago (3 ticks)
  let dist = entityDistance(player, target);
  if (target.typeId === "minecraft:player") for (const at of recentPositions(target.id, 3)) dist = Math.min(dist, entityDistance(player, target, at));
  // PvP combat control on Relaxed: 5.5 blocks against players
  let max = pvpRelaxed(player) && target.typeId === "minecraft:player" ? Math.max(COMBAT.maxEntityReach, 5.5) : COMBAT.maxEntityReach;
  if (holdsSpear(player)) max += 1.5;
  if (dist > max) {
    ctx.cancel();
    flag(player, "reach", `hit ${target.typeId.replace("minecraft:", "")} ${dist.toFixed(2)} blocks away${ctx.canCancel ? " (blocked)" : ""}`);
  }
});
