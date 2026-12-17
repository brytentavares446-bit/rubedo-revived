import { world, system } from "@minecraft/server";
import { Table } from "../core/db.js";
import { setFlagListener } from "../core/utils.js";
import { logAction } from "../core/adminlog.js";
import { SPAM } from "../config.js";
/** @typedef {import("@minecraft/server").Player} Player */

/*
|--------------------------------------------------------------------------
| Player History
|--------------------------------------------------------------------------
| A small record per player who has ever joined: first and last seen, how
| many times they joined, ores mined, how often each check flagged them and
| the punishments they got. Shown in Rubedo Settings → Player History.
|
| Light on the game: counters are added up in memory and written about once
| a minute (and when the player leaves). Only the last MAX_PLAYERS players
| are kept; the ones not seen for the longest are dropped.
*/

export const MAX_PLAYERS = 300;
const MAX_PUNISHMENTS = 10;

const db_history = new Table("history");

/**
 * @typedef {{type: string, by: string, reason: string, at: number}} Punishment
 * @typedef {{id: string, name: string, first: number, last: number, joins: number,
 *   ores: Record<string, number>, flags: Record<string, number>, punishments: Punishment[], head?: number,
 *   mined?: [number, string, number][], suspect?: {ore: string, amount: number, minutes: number, at: number},
 *   spamMutes?: {n: number, last: number, sticky?: boolean}}} HistoryRecord
 */

/** @type {Map<string, HistoryRecord>} records waiting to be written */
const dirty = new Map();

/** How many head pictures there are (textures/ui/rubedo_head_1..8) */
export const HEADS = 8;
const randomHead = () => 1 + Math.floor(Math.random() * HEADS);

/**
 * The head picture for a player: picked at random when they first join and kept,
 * so the same player always has the same head.
 * @param {string} id
 */
export function headIcon(id) {
  let n = historyOf(id)?.head;
  if (!n) {
    n = 1;
    for (const c of id) n = (n * 31 + c.charCodeAt(0)) % 9973;
    n = 1 + (n % HEADS);
  }
  return `textures/ui/rubedo_head_${n}`;
}

/** @param {string} id @returns {HistoryRecord | undefined} */
export function historyOf(id) {
  return dirty.get(id) ?? db_history.get(id);
}

/** @param {string} id @param {string} name */
function load(id, name) {
  const r = historyOf(id);
  if (r) {
    if (name && r.name !== name) r.name = name;
    r.ores ??= {};
    r.flags ??= {};
    r.punishments ??= [];
    if (!r.head) {
      r.head = randomHead();
      mark(r);
    }
    return r;
  }
  const now = Date.now();
  return { id, name, first: now, last: now, joins: 0, ores: {}, flags: {}, punishments: [], head: randomHead() };
}

/** @param {HistoryRecord} r */
function mark(r) {
  dirty.set(r.id, r);
}

/** Write everything waiting. */
export function flushHistory() {
  if (!dirty.size) return;
  for (const r of dirty.values()) db_history.set(r.id, r);
  dirty.clear();
  trim();
}

/** Keep only the MAX_PLAYERS most recently seen players. */
function trim() {
  const keys = db_history.keys();
  if (keys.length <= MAX_PLAYERS) return;
  const rows = keys.map((k) => ({ k, last: db_history.get(k)?.last ?? 0 })).sort((a, b) => b.last - a.last);
  for (const { k } of rows.slice(MAX_PLAYERS)) db_history.delete(k);
}

/** Everyone, most recently seen first. @returns {HistoryRecord[]} */
export function allHistory() {
  flushHistory();
  return /** @type {HistoryRecord[]} */ (db_history.values()).sort((a, b) => b.last - a.last);
}

/** @param {string} id @param {string} name @param {string} ore @param {number} n */
export function addOres(id, name, ore, n) {
  const r = load(id, name);
  r.ores[ore] = (r.ores[ore] ?? 0) + n;
  // Recent mining, kept across leaving and rejoining (the last 3 hours)
  const now = Date.now();
  r.mined = [...(r.mined ?? []).filter(([t]) => now - t < 3 * 3600_000), /** @type {[number, string, number]} */ ([now, ore, n])];
  mark(r);
}

/** How many of an ore a player mined in the last `minutes`, across rejoins. @param {string} id @param {string} ore @param {number} minutes */
export function minedWithin(id, ore, minutes) {
  const now = Date.now();
  return (historyOf(id)?.mined ?? []).filter(([t, o]) => o === ore && now - t < minutes * 60_000).reduce((a, [, , n]) => a + n, 0);
}

/** The X-RAY SUSPECT mark, if any. @param {string} id */
export function suspectOf(id) {
  return historyOf(id)?.suspect;
}
/** @param {string} id @param {string} name @param {{ore: string, amount: number, minutes: number, at: number}} mark */
export function markSuspect(id, name, mark) {
  const r = load(id, name);
  r.suspect = mark;
  dirty.set(r.id, r);
  flushHistory();
}
/** Remove the mark (admins, after checking). @param {string} id */
export function clearSuspect(id) {
  const r = historyOf(id);
  if (!r?.suspect) return false;
  delete r.suspect;
  dirty.set(r.id, r);
  flushHistory();
  return true;
}

/**
 * How many spam mutes in a row a player has had. Back to 0 once
 * SPAM.muteResetHours passed without one, unless one of them was
 * SPAM.muteStickyMinutes or longer (then only an Admin resets it).
 * @param {string} id
 */
export function spamMutesOf(id) {
  const s = historyOf(id)?.spamMutes;
  if (!s) return 0;
  if (!s.sticky && SPAM.muteResetHours > 0 && Date.now() - s.last > SPAM.muteResetHours * 3600_000) return 0;
  return s.n;
}
/** Does their spam mute count stay until an Admin resets it? @param {string} id */
export function spamMutesSticky(id) {
  return !!historyOf(id)?.spamMutes?.sticky;
}
/**
 * Count one more spam mute. Returns which one it is (1 = first).
 * @param {Player} p @param {(n: number) => number} minutesFor length of the n-th mute (0 = forever)
 */
export function addSpamMute(p, minutesFor) {
  const n = spamMutesOf(p.id) + 1;
  const r = load(p.id, p.name);
  const min = minutesFor(n);
  const sticky = !!r.spamMutes?.sticky || (SPAM.muteStickyMinutes > 0 && (min === 0 || min >= SPAM.muteStickyMinutes));
  r.spamMutes = { n, last: Date.now(), sticky };
  mark(r);
  flushHistory();
  return n;
}
/** Start them at the first spam mute again (Admins and up). @param {string} id */
export function resetSpamMutes(id) {
  const r = historyOf(id);
  if (!r?.spamMutes) return false;
  delete r.spamMutes;
  dirty.set(r.id, r);
  flushHistory();
  return true;
}

/** @param {Player} p @param {string} check */
export function addFlag(p, check) {
  const r = load(p.id, p.name);
  r.flags[check] = (r.flags[check] ?? 0) + 1;
  mark(r);
}

/**
 * Remember a punishment (ban, kick, mute, freeze, sky jail).
 * @param {{id: string, name: string}} p @param {string} type @param {string} by @param {string} reason
 */
export function addPunishment(p, type, by, reason) {
  const r = load(p.id, p.name);
  r.punishments.unshift({ type, by, reason: String(reason ?? "").slice(0, 60), at: Date.now() });
  r.punishments = r.punishments.slice(0, MAX_PUNISHMENTS);
  mark(r);
  logAction(by, type, p.name, reason);
  flushHistory();
}

/** Forget one player. @param {string} id */
export function clearHistoryOf(id) {
  dirty.delete(id);
  return db_history.delete(id);
}

/** Forget everyone. Online players start fresh. */
export function clearAllHistory() {
  dirty.clear();
  const n = db_history.clear();
  const now = Date.now();
  for (const p of world.getPlayers()) mark({ id: p.id, name: p.name, first: now, last: now, joins: 1, ores: {}, flags: {}, punishments: [], head: randomHead() });
  return n;
}

setFlagListener((p, check) => addFlag(p, check));

world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (!initialSpawn) return;
  const r = load(player.id, player.name);
  r.joins += 1;
  r.last = Date.now();
  mark(r);
});

world.afterEvents.playerLeave.subscribe(({ playerId }) => {
  const r = historyOf(playerId);
  if (!r) return;
  r.last = Date.now();
  mark(r);
  flushHistory();
});

// Online players are "seen now"; write about once a minute.
system.runInterval(() => {
  const now = Date.now();
  for (const p of world.getPlayers()) {
    const r = historyOf(p.id);
    if (r) {
      r.last = now;
      mark(r);
    }
  }
  flushHistory();
}, 1200);
