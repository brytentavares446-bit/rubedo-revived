import { db_reports } from "../core/db.js";
import { alertStaff, isTrusted } from "../core/utils.js";
/** @typedef {import("@minecraft/server").Player} Player */

/*
|--------------------------------------------------------------------------
| Reports
|--------------------------------------------------------------------------
| Anyone (members too) can report a player with -report <player> <reason>.
| Online staff get an alert straight away; reports are saved in the world
| so staff who join later can see them in -reports or the settings menu
| (Rubedo Settings → Reports), where they can be dismissed.
*/

/** Members wait this long between reports (staff don't) */
export const REPORT_COOLDOWN_MS = 60_000;
/** The oldest reports are dropped past this many */
export const MAX_REPORTS = 100;
const MAX_REASON = 120;

/** @type {Map<string, number>} reporter id -> last report time */
const lastReport = new Map();

/**
 * @typedef {{id: string, target: string, targetId: string, by: string, byId: string, reason: string, at: number}} Report
 */

/** Open reports, newest first. @returns {Report[]} */
export function openReports() {
  return /** @type {Report[]} */ (db_reports.values()).sort((a, b) => b.at - a.at);
}

/** @param {string} id */
export function getReport(id) {
  return /** @type {Report | undefined} */ (db_reports.get(id));
}

/** @param {string} id */
export function dismissReport(id) {
  return db_reports.delete(id);
}

/** Dismiss every report. Returns how many there were. */
export function clearReports() {
  return db_reports.clear();
}

/**
 * File a report. Returns the message for the reporter.
 * @param {Player} reporter @param {Player} target @param {string} reason
 * @returns {{ok: boolean, message: string}}
 */
export function fileReport(reporter, target, reason, now = Date.now()) {
  if (reporter.id === target.id) return { ok: false, message: "§cYou can't report yourself" };
  const why = (reason ?? "").trim().replace(/§./g, "").slice(0, MAX_REASON);
  if (!why) return { ok: false, message: "§cSay why: -report <player> <reason>" };
  const trusted = isTrusted(reporter);
  const last = lastReport.get(reporter.id) ?? 0;
  if (!trusted && now - last < REPORT_COOLDOWN_MS) {
    const wait = Math.ceil((REPORT_COOLDOWN_MS - (now - last)) / 1000);
    return { ok: false, message: `§cPlease wait ${wait}s before sending another report` };
  }
  const open = openReports();
  if (open.some((r) => r.byId === reporter.id && r.targetId === target.id)) {
    return { ok: false, message: `§eYou already reported §f${target.name}§e. Staff will look at it.` };
  }
  lastReport.set(reporter.id, now);
  const id = `${now.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
  /** @type {Report} */
  const report = { id, target: target.name, targetId: target.id, by: reporter.name, byId: reporter.id, reason: why, at: now };
  db_reports.set(id, report);
  for (const old of open.slice(MAX_REPORTS - 1)) db_reports.delete(old.id);
  alertStaff(`§6§lREPORT §r§e${reporter.name}§7 reported §c${target.name}§7: §f${why} §8(-reports)`);
  console.warn(`[Rubedo] ${reporter.name} reported ${target.name}: ${why}`);
  return { ok: true, message: `§aThanks! Your report on §f${target.name}§a was sent to staff.` };
}
