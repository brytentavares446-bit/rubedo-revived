import { world, system, Player, BlockTypes } from "@minecraft/server";
import { DEFAULT_REGION_PERMISSIONS } from "../config.js";
import { db_regions } from "../core/db.js";
import { isTrusted, isValid, setRegionPvpResolver } from "../core/utils.js";
import { setRegionItemResolver, normalizeId } from "../core/itembans.js";
import { ignoreMove } from "../modules/movement.js";
import { BETA } from "../core/beta.js";

/**
 * Protected regions (port of Rubedo's Region model). Regions are x/z
 * rectangles covering the full world height. Each region has switches for
 * what members may do inside: mine, place, doors & switches, containers,
 * other blocks, PvP, and whether explosions destroy blocks. Staff and higher
 * can always build. Manage them in Rubedo Settings → Regions or -region.
 */

/** @typedef {{key: string, name: string, from: {x:number,z:number}, to: {x:number,z:number}, dimension: string, permissions: typeof DEFAULT_REGION_PERMISSIONS, by?: string, date?: number, pvpMode?: "normal" | "relaxed", antiGrief?: Record<string, {explode?: boolean, breakBlocks?: boolean}>, items?: {sync?: boolean, allowed?: string[], banned?: string[]}}} RegionData */

/**
 * A region's explosion rule for one exploding thing. Regions are protected by
 * default: nothing explodes and no blocks break inside, until switched on.
 * (Older regions with the Explosions switch on keep exploding and breaking blocks.)
 * @param {RegionData} r @param {string} source
 */
export function regionExplosionRule(r, source) {
  const own = r.antiGrief?.[source] ?? {};
  const old = !!r.permissions.explosions;
  return { explode: own.explode ?? old, breakBlocks: own.breakBlocks ?? old };
}

/** @param {RegionData} region @param {string} source @param {"explode" | "breakBlocks"} field @param {boolean} value */
export function setRegionExplosionRule(region, source, field, value) {
  region.antiGrief = { ...(region.antiGrief ?? {}) };
  region.antiGrief[source] = { ...regionExplosionRule(region, source), [field]: value };
  db_regions.set(region.key, region);
  forget();
}

export const PERMISSION_KEYS = Object.keys(DEFAULT_REGION_PERMISSIONS);

/** Older regions get the new switches with their default value. @param {RegionData} r */
function withDefaults(r) {
  return { ...r, permissions: { ...DEFAULT_REGION_PERMISSIONS, ...(r.permissions ?? {}) } };
}

/** Things members do inside a region (explosions aren't a member action) */
export const MEMBER_SWITCHES = ["break", "place", "doorsAndSwitches", "openContainers", "useBlocks", "pvp"];

/**
 * Is a member allowed to do this in the region? When Entering is blocked,
 * nothing a member does is allowed there (not even from the edge).
 * @param {RegionData} r @param {string} key
 */
export function allowed(r, key) {
  if (MEMBER_SWITCHES.includes(key) && r.permissions.enter === false) return false;
  return !!(/** @type {any} */ (r.permissions)[key]);
}

/** @returns {RegionData[]} */
export function getAllRegions() {
  return db_regions.values().map(withDefaults);
}

/** @param {string} key */
export function getRegion(key) {
  const r = db_regions.get(key);
  return r ? withDefaults(r) : undefined;
}

/** @param {string} key */
export function deleteRegion(key) {
  const had = db_regions.delete(key);
  forget();
  return had;
}

export function createRegion(from, to, dimension, name, by = "") {
  const key = Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
  /** @type {RegionData} */
  const region = { key, name: name || key, from, to, dimension, permissions: { ...DEFAULT_REGION_PERMISSIONS }, by, date: Date.now() };
  db_regions.set(key, region);
  forget();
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

/** Players standing in a region right now. @param {RegionData} r */
export function playersIn(r) {
  return world.getPlayers().filter((p) => p.dimension.id === r.dimension && regionAt(p.location, p.dimension.id)?.key === r.key);
}

export function removeRegionAt(loc, dimension) {
  const region = regionAt(loc, dimension);
  if (region) db_regions.delete(region.key);
  forget();
  return region;
}

/**
 * PvP combat control for this region only: "normal", "relaxed", or undefined
 * (use Nerd Settings). @param {RegionData} region @param {"normal" | "relaxed" | undefined} mode
 */
export function setRegionPvpMode(region, mode) {
  if (mode) region.pvpMode = mode;
  else delete region.pvpMode;
  db_regions.set(region.key, region);
  forget();
}
setRegionPvpResolver((player) => regionAt(player.location, player.dimension.id)?.pvpMode);

/** A region's banned items (synced with the world's by default) @param {RegionData} r */
export function regionItems(r) {
  return { sync: r.items?.sync ?? true, allowed: r.items?.allowed ?? [], banned: r.items?.banned ?? [] };
}
/**
 * Change a region's banned items. @param {RegionData} region
 * @param {{sync?: boolean, allow?: string, unallow?: string, ban?: string, unban?: string}} change
 */
export function setRegionItems(region, change) {
  const cur = regionItems(region);
  const id = (/** @type {string} */ x) => (x.includes("*") ? x.toLowerCase() : normalizeId(x));
  if (change.sync !== undefined) cur.sync = change.sync;
  if (change.allow) cur.allowed = [...new Set([...cur.allowed, id(change.allow)])];
  if (change.unallow) cur.allowed = cur.allowed.filter((x) => x !== id(/** @type {string} */ (change.unallow)));
  if (change.ban) cur.banned = [...new Set([...cur.banned, id(change.ban)])];
  if (change.unban) cur.banned = cur.banned.filter((x) => x !== id(/** @type {string} */ (change.unban)));
  region.items = cur;
  db_regions.set(region.key, region);
  forget();
}
setRegionItemResolver(
  (player) => {
    const r = regionAtCached(player.location, player.dimension.id);
    return r ? regionItems(r) : undefined;
  },
  () => cachedRegions().map(regionItems),
);

/** @param {RegionData} region @param {string} key @param {boolean} value */
export function setRegionPermission(region, key, value) {
  region.permissions[key] = value;
  db_regions.set(region.key, region);
  forget();
}

// ── Protection ─────────────────────────────────────────────────────
const DOORS_SWITCHES = /door|trapdoor|button|lever|fence_gate/;
const CONTAINERS = /chest|barrel|shulker_box|furnace|smoker|hopper|dispenser|dropper|brewing_stand|crafter|ender_chest/;

/** Regions cached per tick so busy servers don't re-read storage constantly */
let cache = { tick: -1, regions: /** @type {RegionData[]} */ ([]) };
/** A region changed: read them again next time. */
function forget() {
  cache = { tick: -1, regions: [] };
}
/**
 * Regions are read from storage once and kept in memory; any change through
 * Rubedo refreshes them right away (forget()). They're also re-read every 10
 * seconds in case they were edited another way (-database).
 */
function cachedRegions() {
  if (cache.tick < 0 || system.currentTick - cache.tick >= 200) cache = { tick: system.currentTick, regions: getAllRegions() };
  return cache.regions;
}
/** regionAt, but from a cache refreshed when regions change @param {{x:number,z:number}} loc @param {string} dimension */
export function regionAtCached(loc, dimension) {
  return cachedRegions().find(
    (r) =>
      r.dimension === dimension &&
      loc.x >= Math.min(r.from.x, r.to.x) && loc.x <= Math.max(r.from.x, r.to.x) + 1 &&
      loc.z >= Math.min(r.from.z, r.to.z) && loc.z <= Math.max(r.from.z, r.to.z) + 1,
  );
}

world.beforeEvents.playerBreakBlock.subscribe((ev) => {
  if (isTrusted(ev.player)) return;
  const region = regionAtCached(ev.block.location, ev.dimension.id);
  if (region && !allowed(region, "break")) ev.cancel = true;
});

/** Is this item a block that gets placed? @param {string | undefined} id */
function isBlockItem(id) {
  if (!id) return false;
  try {
    return !!BlockTypes.get(id);
  } catch {
    return false;
  }
}

world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
  if (isTrusted(ev.player)) return;
  const region = regionAtCached(ev.block.location, ev.block.dimension.id);
  if (!region) return;
  const id = ev.block.typeId;
  const p = { place: allowed(region, "place"), doorsAndSwitches: allowed(region, "doorsAndSwitches"), openContainers: allowed(region, "openContainers"), useBlocks: allowed(region, "useBlocks") };
  // Sneaking with a block in hand = placing it, even against a door or chest
  const placing = isBlockItem(ev.itemStack?.typeId) && (ev.player.isSneaking || !(DOORS_SWITCHES.test(id) || CONTAINERS.test(id)));
  if (placing) {
    if (!p.place) ev.cancel = true;
    return;
  }
  if (DOORS_SWITCHES.test(id)) {
    if (!p.doorsAndSwitches) ev.cancel = true;
    return;
  }
  if (CONTAINERS.test(id)) {
    if (!p.openContainers) ev.cancel = true;
    return;
  }
  if (!p.useBlocks) ev.cancel = true; // crafting tables, anvils, beds, using items on blocks
});

// Explosions inside regions: see antigrief.js (each region has its own
// explode / break blocks switches for every exploding thing)

/** Should this hit be blocked by a no-PvP region? */
function pvpBlocked(hurtEntity, attacker) {
  if (hurtEntity.typeId !== "minecraft:player" || attacker?.typeId !== "minecraft:player") return false;
  if (isTrusted(/** @type {Player} */ (attacker))) return false;
  const region = regionAtCached(hurtEntity.location, hurtEntity.dimension.id);
  return !!region && !allowed(region, "pvp");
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

// ── Entering ───────────────────────────────────────────────────────
// Regions with "enter" off push members back out to where they just were
// (or, if they were already inside, to the nearest edge). Checked 4×/second.

/** @type {Map<string, {x: number, y: number, z: number, dim: string}>} last spot outside a closed region */
const lastOutside = new Map();
/** @type {Map<string, number>} */
const lastNotice = new Map();

/** Just outside the nearest edge of a region. @param {RegionData} r @param {{x: number, y: number, z: number}} loc */
function nearestOutside(r, loc) {
  const minX = Math.min(r.from.x, r.to.x), maxX = Math.max(r.from.x, r.to.x) + 1;
  const minZ = Math.min(r.from.z, r.to.z), maxZ = Math.max(r.from.z, r.to.z) + 1;
  const options = [
    { d: loc.x - minX, x: minX - 1.5, z: loc.z },
    { d: maxX - loc.x, x: maxX + 1.5, z: loc.z },
    { d: loc.z - minZ, x: loc.x, z: minZ - 1.5 },
    { d: maxZ - loc.z, x: loc.x, z: maxZ + 1.5 },
  ].sort((a, b) => a.d - b.d);
  return { x: options[0].x, y: loc.y, z: options[0].z };
}

system.runInterval(() => {
  // Nothing to do (and no cost) unless some region has Entering blocked
  if (!cachedRegions().some((x) => x.permissions.enter === false)) return;
  for (const p of world.getPlayers()) {
    if (!isValid(p) || isTrusted(p)) continue;
    const dim = p.dimension.id;
    const r = regionAtCached(p.location, dim);
    if (!r || r.permissions.enter) {
      const { x, y, z } = p.location;
      lastOutside.set(p.id, { x, y, z, dim });
      continue;
    }
    const back = lastOutside.get(p.id);
    const useBack = !!back && back.dim === dim && !regionAtCached(back, dim);
    let to = useBack && back ? back : nearestOutside(r, p.location);
    if (!useBack) {
      // pushed to the edge: stand on top of the ground there
      try {
        const top = p.dimension.getTopmostBlock?.({ x: to.x, z: to.z });
        if (top) to = { ...to, y: Math.max(to.y, top.location.y + 1) };
      } catch {}
    }
    try {
      ignoreMove(p);
      p.teleport({ x: to.x, y: to.y, z: to.z });
    } catch {}
    const now = system.currentTick;
    if (now - (lastNotice.get(p.id) ?? -100) >= 40) {
      lastNotice.set(p.id, now);
      try {
        p.onScreenDisplay.setActionBar(`§cYou can't enter §f${r.name}`);
      } catch {}
    }
  }
}, 5);

world.afterEvents.playerLeave.subscribe(({ playerId }) => {
  lastOutside.delete(playerId);
  lastNotice.delete(playerId);
});
