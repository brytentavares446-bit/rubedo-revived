import { BANNED_ITEMS } from "../config.js";
import { db_settings } from "./db.js";
import { wildcard } from "./utils.js";

/*
|--------------------------------------------------------------------------
| Banned items, editable in game
|--------------------------------------------------------------------------
| BANNED_ITEMS in config.js is the default list. Staff can ban more items
| (-banitem, or the GUI) and unban default ones (-unbanitem). Changes are
| saved in the world, so they survive restarts and pack updates:
|   settings "items.banned":  extra item IDs banned in game
|   settings "items.allowed": default bans that were lifted in game
*/

/** @returns {string[]} */
function read(/** @type {string} */ key) {
  const v = db_settings.get(key);
  return Array.isArray(v) ? v : [];
}

/** "dirt" → "minecraft:dirt" @param {string} id */
export function normalizeId(id) {
  const t = id.trim().toLowerCase();
  return t.includes(":") ? t : `minecraft:${t}`;
}

/** Banned by default (config.js), matching wildcards. @param {string} typeId */
export function defaultBanned(typeId) {
  return BANNED_ITEMS.some((p) => wildcard(p, typeId));
}

/**
 * A region's own banned items: sync (the world's bans count there too, on by
 * default), allowed (world bans let through there only), banned (extra, there only).
 * @typedef {{sync: boolean, allowed: string[], banned: string[]}} RegionItems
 */
/** @type {((player: import("@minecraft/server").Player) => RegionItems | undefined) | undefined} */
let regionItemsOf;
/** @type {(() => RegionItems[]) | undefined} */
let allRegionItems;
/**
 * region.js tells us about regions' banned items
 * @param {(player: import("@minecraft/server").Player) => RegionItems | undefined} at @param {() => RegionItems[]} all
 */
export function setRegionItemResolver(at, all) {
  regionItemsOf = at;
  allRegionItems = all;
}

/**
 * Is this item banned for this player where they are? Inside a region its own
 * list counts (plus the world's, when synced and not allowed there).
 * @param {string} typeId @param {import("@minecraft/server").Player} [player]
 */
export function isItemBannedFor(typeId, player) {
  let r;
  try {
    if (player) r = regionItemsOf?.(player);
  } catch {}
  if (!r) return isItemBanned(typeId);
  if (r.banned.some((p) => wildcard(p, typeId))) return true;
  return r.sync && isItemBanned(typeId) && !r.allowed.some((p) => wildcard(p, typeId));
}

/** Banned in the world but allowed in some region (taken away outside it, not flagged) @param {string} typeId */
export function allowedInARegion(typeId) {
  try {
    return (allRegionItems?.() ?? []).some((r) => !r.sync || r.allowed.some((p) => wildcard(p, typeId)));
  } catch {
    return false;
  }
}

/** @param {string} typeId */
export function isItemBanned(typeId) {
  if (read("items.banned").some((p) => wildcard(p, typeId))) return true;
  if (read("items.allowed").some((p) => wildcard(p, typeId))) return false;
  return defaultBanned(typeId);
}

/** Ban an item. Returns false if it already was. @param {string} id */
export function banItem(id) {
  const typeId = normalizeId(id);
  if (isItemBanned(typeId)) return false;
  db_settings.set("items.allowed", read("items.allowed").filter((x) => x !== typeId));
  if (!isItemBanned(typeId)) db_settings.set("items.banned", [...read("items.banned"), typeId]);
  return true;
}

/** Unban an item. Returns false if it wasn't banned. @param {string} id */
export function unbanItem(id) {
  const typeId = normalizeId(id);
  if (!isItemBanned(typeId)) return false;
  db_settings.set("items.banned", read("items.banned").filter((x) => x !== typeId));
  if (isItemBanned(typeId)) db_settings.set("items.allowed", [...read("items.allowed"), typeId]);
  return true;
}

/**
 * Everything banned right now, for lists: in-game bans first, then the
 * defaults that weren't lifted. Entries may be wildcards ("minecraft:*_spawn_egg").
 * @returns {{id: string, custom: boolean}[]}
 */
export function allBans() {
  const custom = read("items.banned").map((id) => ({ id, custom: true }));
  const allowed = read("items.allowed");
  const defaults = BANNED_ITEMS.filter((p) => !allowed.includes(p) && (p.includes("*") || isItemBanned(p))).map((id) => ({ id, custom: false }));
  return [...custom, ...defaults];
}

/** Items banned in game (the GUI's list; the defaults come from config.js). */
export function customBans() {
  return read("items.banned");
}
/** Default bans that were lifted in game. */
export function liftedBans() {
  return read("items.allowed");
}

/** Undo every in-game change: back to config.js. */
export function resetItemBans() {
  db_settings.delete("items.banned");
  db_settings.delete("items.allowed");
}
