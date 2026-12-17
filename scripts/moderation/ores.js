import { world, system } from "@minecraft/server";
import { ORE_ALERTS } from "../config.js";
import { db_settings } from "../core/db.js";
import { alertStaff, isStaff, alertAdmins, WL_ORES } from "../core/utils.js";
import { addOres, minedWithin, suspectOf, markSuspect } from "./history.js";
import { logAction } from "../core/adminlog.js";
/** @typedef {import("@minecraft/server").Player} Player */

/*
|--------------------------------------------------------------------------
| Ore Alerts (off by default)
|--------------------------------------------------------------------------
| Real anti-x-ray (hiding ores) isn't possible for add-ons without changing
| the world, so instead staff are told who finds a lot of ores. A whole vein
| is one alert, not one per block. If someone mines a lot of one ore quickly
| (30-49 in an hour by default) the alert adds a mild "might want to check on
| them"; at 50+ it says "keep an eye on them!" and keeps saying it on every
| alert until they leave. Nothing in the world is changed.
|
| Settings "ores": { on, list } where list holds ore IDs like
| "minecraft:diamond_ore" (the deepslate version counts too).
| Settings "ores.history": the newest MAX_HISTORY finds, newest first.
*/

export const MAX_HISTORY = 100;
export const DEFAULT_ORES = ["minecraft:diamond_ore", "minecraft:ancient_debris"];

/** @typedef {{player: string, playerId: string, ore: string, count: number, x: number, y: number, z: number, dim: string, at: number, recent: number, watch: boolean, mild?: boolean, note?: string}} OreFind */

/** @returns {{on: boolean, list: string[]}} */
function state() {
  const v = db_settings.get("ores");
  return { on: !!v?.on, list: Array.isArray(v?.list) ? v.list : [...DEFAULT_ORES] };
}

export function oreAlertsOn() {
  return state().on;
}
/** @param {boolean} on */
export function setOreAlerts(on) {
  db_settings.set("ores", { ...state(), on });
}
export function trackedOres() {
  return state().list;
}

/** "iron_ore" / "Iron Ore" → "minecraft:iron_ore" @param {string} text */
export function normalizeOre(text) {
  const t = String(text).trim().toLowerCase().replace(/\s+/g, "_");
  return t.includes(":") ? t : `minecraft:${t}`;
}

/** Add an ore by its ID. Returns an error or undefined. @param {string} text */
export function addOre(text) {
  const id = normalizeOre(text);
  if (!/^[a-z0-9_.-]+:[a-z0-9_.-]+$/.test(id)) return `"${text}" isn't a block ID. Type it like iron_ore`;
  const s = state();
  if (s.list.includes(id)) return `${id} is already on the list`;
  if (s.list.length >= 30) return "That's a lot of ores! Remove some first (30 max)";
  db_settings.set("ores", { ...s, list: [...s.list, id] });
  return undefined;
}
/** @param {string} id */
export function removeOre(id) {
  const s = state();
  db_settings.set("ores", { ...s, list: s.list.filter((x) => x !== id) });
}
export function resetOres() {
  db_settings.set("ores", { ...state(), list: [...DEFAULT_ORES] });
}

/** "minecraft:deepslate_diamond_ore" → the tracked "minecraft:diamond_ore", or undefined. @param {string} typeId */
export function trackedOreFor(typeId) {
  const list = trackedOres();
  if (list.includes(typeId)) return typeId;
  const plain = typeId.replace(/^([^:]+:)deepslate_/, "$1");
  return list.includes(plain) ? plain : undefined;
}

/** "minecraft:ancient_debris" → "Ancient Debris" @param {string} id */
export function oreName(id) {
  return id.replace(/^[^:]+:/, "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

// ── History ──────────────────────────────────────────────────────────

/** @returns {OreFind[]} newest first */
export function oreHistory() {
  const v = db_settings.get("ores.history");
  return Array.isArray(v) ? v : [];
}
/** Newest first; the oldest drops off past MAX_HISTORY. @param {OreFind} find */
function remember(find) {
  db_settings.set("ores.history", [find, ...oreHistory()].slice(0, MAX_HISTORY));
}
export function clearOreHistory() {
  const n = oreHistory().length;
  db_settings.delete("ores.history");
  return n;
}

// ── Veins ────────────────────────────────────────────────────────────

/** @type {Map<string, {player: Player, playerId: string, name: string, ore: string, count: number, x: number, y: number, z: number, dim: string, last: number}>} */
const open = new Map();
/** playerId:ore -> [time, amount] of each vein (for "N in the last hour") */
const recent = new Map();
/** playerId:ore -> amount mined since joining */
const session = new Map();
/** playerId:ore keys that went over the limit: every alert warns until they leave */
const watched = new Set();

/** @param {Player} player @param {string} ore @param {{x: number, y: number, z: number}} loc @param {string} dim */
export function oreBroken(player, ore, loc, dim) {
  const key = `${player.id}:${ore}`;
  const now = system.currentTick;
  const v = open.get(key);
  if (v && v.dim === dim && Math.hypot(v.x - loc.x, v.y - loc.y, v.z - loc.z) <= 8) {
    v.count++;
    v.last = now;
    return;
  }
  if (v) close(key);
  open.set(key, { player, playerId: player.id, name: player.name, ore, count: 1, x: Math.floor(loc.x), y: Math.floor(loc.y), z: Math.floor(loc.z), dim, last: now });
}

/** A vein is done: alert staff and remember it. @param {string} key */
function close(key) {
  const v = open.get(key);
  open.delete(key);
  if (!v) return;
  const nowMs = Date.now();
  const windowMs = ORE_ALERTS.windowMinutes * 60_000;
  /** @type {[number, number][]} */
  const list = (recent.get(key) ?? []).filter(([t]) => nowMs - t < windowMs);
  list.push([nowMs, v.count]);
  recent.set(key, list);
  const name = v.name;
  const inWindow = list.reduce((a, [, n]) => a + n, 0);
  const total = (session.get(key) ?? 0) + v.count;
  session.set(key, total);
  if (inWindow >= ORE_ALERTS.watchAmount) watched.add(key);
  // Once over the limit, every alert warns until they leave.
  const watch = watched.has(key);
  const span = ORE_ALERTS.windowMinutes === 60 ? "the last hour" : `the last ${ORE_ALERTS.windowMinutes} min`;
  const why = inWindow >= ORE_ALERTS.watchAmount ? `${inWindow} in ${span}` : `${total} since joining`;
  // Mild: getting a lot, but not crazy yet (30-49 in an hour by default).
  const mild = !watch && inWindow >= ORE_ALERTS.mildAmount;
  const tail = watch ? ` §c(${why}, keep an eye on them!)` : mild ? ` §e(${inWindow} in ${span}, might want to check on them)` : "";
  alertStaff(`§b⛏ §e${name}§7 mined §f${v.count} ${oreName(v.ore)}§7 at §f${v.x}, ${v.y}, ${v.z}${tail}`);
  remember({ player: name, playerId: v.playerId, ore: v.ore, count: v.count, x: v.x, y: v.y, z: v.z, dim: v.dim, at: nowMs, recent: inWindow, watch, mild, note: watch ? why : mild ? `${inWindow} in ${span}` : undefined });
  addOres(v.playerId, name, oreName(v.ore), v.count);
  // 2 stacks in 1.5 hours (counted across rejoins): almost impossible without x-ray.
  const big = minedWithin(v.playerId, oreName(v.ore), ORE_ALERTS.suspectMinutes);
  if (big >= ORE_ALERTS.suspectAmount && !suspectOf(v.playerId)) {
    markSuspect(v.playerId, name, { ore: oreName(v.ore), amount: big, minutes: ORE_ALERTS.suspectMinutes, at: nowMs });
    alertStaff(`§4§l⚠ X-RAY SUSPECT: §r§e${name}§c mined §f${big} ${oreName(v.ore)}§c in ${ORE_ALERTS.suspectMinutes >= 60 ? `${ORE_ALERTS.suspectMinutes / 60} hours` : `${ORE_ALERTS.suspectMinutes} min`}. §7Marked on their status until an admin removes it.`);
  }
}

world.afterEvents.playerBreakBlock.subscribe(({ player, brokenBlockPermutation, block, dimension }) => {
  if (!oreAlertsOn() || isStaff(player) || player.hasTag(WL_ORES)) return;
  const ore = trackedOreFor(brokenBlockPermutation.type.id);
  if (!ore) return;
  oreBroken(player, ore, block.location, dimension.id);
});

// Close veins nobody has mined for a few seconds.
system.runInterval(() => {
  if (!open.size) return;
  const now = system.currentTick;
  for (const [key, v] of open) if (now - v.last >= ORE_ALERTS.veinSeconds * 20) close(key);
}, 20);

world.afterEvents.playerLeave.subscribe(({ playerId }) => {
  for (const key of [...open.keys()]) if (key.startsWith(`${playerId}:`)) close(key);
  // They left: the warning and their counts start fresh next time.
  for (const m of [recent, session]) for (const key of [...m.keys()]) if (key.startsWith(`${playerId}:`)) m.delete(key);
  for (const key of [...watched]) if (key.startsWith(`${playerId}:`)) watched.delete(key);
});

/**
 * Whitelist a player from Ore Alerts (no alerts or history for their mining),
 * e.g. a legit strip-miner who keeps getting "keep an eye on them".
 * @param {Player} target @param {boolean} on @param {string} by
 */
export function setOreWhitelist(target, on, by) {
  if (on) target.addTag(WL_ORES);
  else target.removeTag(WL_ORES);
  logAction(by, `mining alerts whitelist: ${on ? "on" : "off"}`, target.name);
  for (const key of [...open.keys()]) if (key.startsWith(`${target.id}:`)) open.delete(key);
  alertStaff(`§e${by}§7 ${on ? "§awhitelisted" : "§cun-whitelisted"}§7 §f${target.name}§7 for Ore Alerts`);
  console.warn(`[Rubedo] ${by} ${on ? "whitelisted" : "un-whitelisted"} ${target.name} for Ore Alerts`);
}
