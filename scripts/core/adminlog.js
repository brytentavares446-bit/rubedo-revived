import { db_settings } from "./db.js";

/*
|--------------------------------------------------------------------------
| Admin Log
|--------------------------------------------------------------------------
| Every powerful action staff take (bans, kicks, mutes, freezes, sky jail,
| whitelists, survival flying, gamemode changes, ender chest wipes, role
| changes, lockdown, Auto Mod and Nerd Settings changes) is saved here, so
| staff who were offline can still see what happened: Rubedo Settings →
| Admin Log, or "Admin actions" on a staff member's page.
|
| Things the anti-cheat does by itself aren't logged here (they're in each
| player's history). Only the newest MAX_LOG entries are kept, and only the
| Owner can clear it, so nobody can quietly delete what they did.
*/

export const MAX_LOG = 200;
const KEY = "adminlog";
/** Names used for automatic actions (not a person) */
const AUTOMATIC = ["Rubedo Anti Cheat", "Rubedo", "function"];

/** @typedef {{by: string, action: string, target: string, detail: string, at: number}} LogEntry */

/** Newest first. @returns {LogEntry[]} */
export function adminLog() {
  const v = db_settings.get(KEY);
  return Array.isArray(v) ? v : [];
}

/** What one person did, newest first. @param {string} name */
export function actionsBy(name) {
  const lower = name.toLowerCase();
  return adminLog().filter((e) => e.by.toLowerCase() === lower);
}

/**
 * Save an action. Call it from places that can write (not read-only events).
 * @param {string} by who did it ("Console" for the server console)
 * @param {string} action e.g. "ban (7d)", "whitelist: full", "gamemode: creative"
 * @param {string} [target] who it was done to
 * @param {string} [detail] reason or extra info
 */
export function logAction(by, action, target = "", detail = "") {
  if (!by || AUTOMATIC.includes(by)) return;
  /** @type {LogEntry} */
  const e = { by: String(by).slice(0, 40), action: String(action).slice(0, 60), target: String(target ?? "").slice(0, 40), detail: String(detail ?? "").replace(/§./g, "").slice(0, 80), at: Date.now() };
  try {
    db_settings.set(KEY, [e, ...adminLog()].slice(0, MAX_LOG));
  } catch (err) {
    console.warn(`[Rubedo] Admin Log could not save: ${err}`);
  }
}

/** Owner only (checked by the caller). Returns how many were cleared. */
export function clearAdminLog() {
  const n = adminLog().length;
  db_settings.delete(KEY);
  return n;
}
