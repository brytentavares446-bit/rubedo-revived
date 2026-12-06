/**
 * Duration helpers, ported from Smelly API's format.MS.
 * Accepts "20 mins", "3 days", or compact "1d12h30m".
 */
const UNITS = {
  ms: 1, msecs: 1, milliseconds: 1,
  s: 1e3, sec: 1e3, secs: 1e3, second: 1e3, seconds: 1e3,
  m: 6e4, min: 6e4, mins: 6e4, minute: 6e4, minutes: 6e4,
  h: 36e5, hr: 36e5, hrs: 36e5, hour: 36e5, hours: 36e5,
  d: 864e5, day: 864e5, days: 864e5,
  w: 6048e5, week: 6048e5, weeks: 6048e5,
  y: 31557600000, yr: 31557600000, yrs: 31557600000, year: 31557600000, years: 31557600000,
};

/** Units offered in command autocomplete */
export const TIME_UNITS = ["seconds", "minutes", "hours", "days", "weeks", "years"];

/**
 * @param {number|undefined} length
 * @param {string|undefined} unit
 * @returns {number|null} milliseconds, or null for "forever"
 */
export function toMs(length, unit) {
  if (length === undefined || length === null || length <= 0) return null;
  const u = (unit ?? "minutes").toLowerCase();
  if (UNITS[u]) return length * UNITS[u];
  // compact form like "1d12h"
  let total = 0;
  for (const [, n, k] of `${length}${u}`.matchAll(/(\d+)\s*([a-z]+)/g)) total += Number(n) * (UNITS[k] ?? 0);
  return total || null;
}

/** @param {number|null} ms */
export function formatMs(ms) {
  if (!ms) return "Forever";
  const parts = [];
  /** @type {[string, number][]} */
  const sizes = [["y", 31557600000], ["d", 864e5], ["h", 36e5], ["m", 6e4], ["s", 1e3]];
  for (const [label, size] of sizes) {
    if (ms >= size) {
      parts.push(`${Math.floor(ms / size)}${label}`);
      ms %= size;
    }
  }
  return parts.join(" ") || "0s";
}
