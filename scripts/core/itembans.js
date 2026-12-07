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
