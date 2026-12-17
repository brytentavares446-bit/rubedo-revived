import { world } from "@minecraft/server";
/** @typedef {import("@minecraft/server").Player} Player */
import { SPAM } from "../config.js";
import { db_settings } from "../core/db.js";
import { flag, exempt, moduleOn } from "../core/utils.js";
import { parseMuteSteps, showDuration } from "../core/nerd.js";

/** The spam mute steps in minutes (0 = forever). */
export function spamMuteSteps() {
  return parseMuteSteps(SPAM.muteSteps) ?? [1, 2, 3, 5, 8, 14, 30, 60, 0];
}
/** Minutes for the n-th spam mute (1 = first; 0 = forever). The last step repeats. @param {number} n */
export function spamMuteMinutes(n) {
  const steps = spamMuteSteps();
  return steps[Math.min(Math.max(n, 1), steps.length) - 1];
}
/** "1m, 2m, 3m … forever" for menus. */
export function spamStepsText() {
  return spamMuteSteps().map(showDuration).join(", ");
}

/*
|--------------------------------------------------------------------------
| Chat spam + slow mode (beta build: needs chatSend)
|--------------------------------------------------------------------------
| Slow mode: everyone waits N seconds between messages (0 = off).
| Spam: too many messages in a few seconds, or the same message over and
| over. Each counts as a "spam" violation; at the module's vl the player is
| muted (MODULES.spam). Staff and operators are never limited.
*/

/** Slow mode presets for the GUI clock */
export const SLOWMODE_STEPS = [0, 3, 5, 10, 30, 60];

/** Seconds between messages, 0 = off. */
export function getSlowMode() {
  const v = db_settings.get("slowmode");
  return typeof v === "number" ? v : SPAM.slowModeSeconds;
}
/** @param {number} seconds */
export function setSlowMode(seconds) {
  const s = Math.max(0, Math.min(3600, Math.floor(seconds)));
  db_settings.set("slowmode", s);
  return s;
}

/** @type {Map<string, {times: number[], last: string, lastAt: number, repeats: number, lastSent: number}>} */
const state = new Map();
world.afterEvents.playerLeave.subscribe(({ playerId }) => state.delete(playerId));

/** "HELLO!!!" and "hello" count as the same message. @param {string} m */
const normalize = (m) => m.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * Should this message be blocked? Returns the message to show the sender,
 * or undefined to let it through. Safe in a before-event (flag defers).
 * @param {Player} player @param {string} message
 */
export function checkSpam(player, message, now = Date.now()) {
  if (exempt(player, "spam")) return undefined;
  let s = state.get(player.id);
  if (!s) state.set(player.id, (s = { times: [], last: "", lastAt: 0, repeats: 0, lastSent: 0 }));

  // Slow mode: a fixed wait, no punishment
  const slow = getSlowMode();
  if (slow > 0 && now - s.lastSent < slow * 1000) {
    const left = Math.ceil((slow * 1000 - (now - s.lastSent)) / 1000);
    return `§eSlow mode is on: wait §f${left}s §ebefore your next message.`;
  }

  if (moduleOn("spam")) {
    // Too many messages too fast
    s.times = s.times.filter((t) => now - t < SPAM.windowSeconds * 1000);
    s.times.push(now);
    if (s.times.length > SPAM.maxMessages) {
      flag(player, "spam", `${s.times.length} messages in ${SPAM.windowSeconds}s`);
      return "§cSlow down! You're sending messages too fast.";
    }
    // The same message again and again
    const norm = normalize(message);
    s.repeats = norm && norm === s.last && now - s.lastAt < SPAM.repeatSeconds * 1000 ? s.repeats + 1 : 1;
    s.last = norm;
    s.lastAt = now;
    if (s.repeats >= SPAM.maxRepeats) {
      flag(player, "spam", "repeated message");
      return "§cDon't send the same message over and over.";
    }
  }
  s.lastSent = now;
  return undefined;
}
