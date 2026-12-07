import { world, system, Player } from "@minecraft/server";
import { DEFAULT_REGION_PERMISSIONS } from "../config.js";
import { db_regions } from "../core/db.js";
import { isTrusted } from "../core/utils.js";
import { BETA } from "../core/beta.js";

/**
 * Protected regions (port of Rubedo's Region model). Regions are x/z
 * rectangles covering the full world height. Inside one, non-staff can't
 * break, place or use blocks, except doors/switches and containers if
 * the region allows them. PvP is blocked unless "pvp" is on, and
 * explosions don't destroy region blocks.
 */

/** @typedef {{key: string, name: string, from: {x:number,z:number}, to: {x:number,z:number}, dimension: string, permissions: typeof DEFAULT_REGION_PERMISSIONS}} RegionData */

export const PERMISSION_KEYS = Object.keys(DEFAULT_REGION_PERMISSIONS);

/** @returns {RegionData[]} */
export function getAllRegions() {
  return db_regions.values();
}

export function createRegion(from, to, dimension, name) {
  const key = Date.now().toString(36);
  /** @type {RegionData} */
  const region = { key, name: name || key, from, to, dimension, permissions: { ...DEFAULT_REGION_PERMISSIONS } };
  db_regions.set(key, region);
  return region;
}

/** @param {{x:number,z:number}} loc @param {string} dimension */
export function regionAt(loc, dimension) {
  return getAllRegions().find(
    (r) =>
      r.dimension === dimension &&
      loc.x >= Math.min(r.from.x, r.to.x) && loc.x <= Math.max(r.from.x, r.to.x) + 1 &&
      loc.z >= Math.min(r.from.z, r.to.z) && loc.z <= Math.max(r.from.z, r.to.z) + 1,
  );
}

export function removeRegionAt(loc, dimension) {
  const region = regionAt(loc, dimension);
  return region ? (db_regions.delete(region.key), region) : undefined;
}

/** @param {RegionData} region @param {string} key @param {boolean} value */
export function setRegionPermission(region, key, value) {
  region.permissions[key] = value;
  db_regions.set(region.key, region);
}

// ── Protection ─────────────────────────────────────────────────────
const DOORS_SWITCHES = /door|trapdoor|button|lever|fence_gate/;
const CONTAINERS = /chest|barrel|shulker_box|furnace|smoker|hopper|dispenser|dropper|brewing_stand|crafter|ender_chest/;

/** Regions cached per tick so busy servers don't re-read storage constantly */
let cache = { tick: -1, regions: /** @type {RegionData[]} */ ([]) };
function regionAtCached(loc, dimension) {
  if (cache.tick !== system.currentTick) cache = { tick: system.currentTick, regions: getAllRegions() };
  return cache.regions.find(
    (r) =>
      r.dimension === dimension &&
      loc.x >= Math.min(r.from.x, r.to.x) && loc.x <= Math.max(r.from.x, r.to.x) + 1 &&
      loc.z >= Math.min(r.from.z, r.to.z) && loc.z <= Math.max(r.from.z, r.to.z) + 1,
  );
}

world.beforeEvents.playerBreakBlock.subscribe((ev) => {
  if (isTrusted(ev.player)) return;
  if (regionAtCached(ev.block.location, ev.dimension.id)) ev.cancel = true;
});

world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
  if (isTrusted(ev.player)) return;
  const region = regionAtCached(ev.block.location, ev.block.dimension.id);
  if (!region) return;
  const id = ev.block.typeId;
  if (DOORS_SWITCHES.test(id) && region.permissions.doorsAndSwitches && !ev.player.isSneaking) return;
  if (CONTAINERS.test(id) && region.permissions.openContainers && !ev.player.isSneaking) return;
  ev.cancel = true; // blocks placing, using items on blocks, opening things
});

world.beforeEvents.explosion.subscribe((ev) => {
  const blocks = ev.getImpactedBlocks();
  const kept = blocks.filter((b) => !regionAtCached(b.location, ev.dimension.id));
  if (kept.length !== blocks.length) ev.setImpactedBlocks(kept);
});

/** Should this hit be blocked by a no-PvP region? */
function pvpBlocked(hurtEntity, attacker) {
  if (hurtEntity.typeId !== "minecraft:player" || attacker?.typeId !== "minecraft:player") return false;
  if (isTrusted(/** @type {Player} */ (attacker))) return false;
  const region = regionAtCached(hurtEntity.location, hurtEntity.dimension.id);
  return !!region && !region.permissions.pvp;
}

if (BETA.hurt) {
  // 1.26.60+ (both builds): cancel the damage before it's dealt (like the original's damage sensor)
  world.beforeEvents.entityHurt.subscribe((ev) => {
    const attacker = ev.damageSource.damagingEntity;
    if (!pvpBlocked(ev.hurtEntity, attacker)) return;
    ev.cancel = true;
    system.run(() => /** @type {Player} */ (attacker).sendMessage("§cPvP is disabled in this region"));
  });
} else {
  // Games older than 1.26.60 (no cancellable entityHurt): heal it back
  world.afterEvents.entityHurt.subscribe(({ hurtEntity, damageSource, damage }) => {
    const attacker = damageSource.damagingEntity;
    if (!pvpBlocked(hurtEntity, attacker)) return;
    const health = hurtEntity.getComponent("minecraft:health");
    if (health) health.setCurrentValue(Math.min(health.effectiveMax, health.currentValue + damage));
    /** @type {Player} */ (attacker).sendMessage("§cPvP is disabled in this region");
  });
}
