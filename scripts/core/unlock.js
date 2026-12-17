import { world, system } from "@minecraft/server";
import { PREFIX } from "../config.js";
import { db_settings } from "./db.js";

/*
|--------------------------------------------------------------------------
| Locked until /function rubedo/start
|--------------------------------------------------------------------------
| Like the original Rubedo, nothing works until an operator runs
| /function rubedo/start: the anti-cheat checks, Rubedo Settings, the chest
| GUI, the -/rubedo: commands and /function rubedo/op are all off. That makes
| starting it a habit, and the self-check it runs shows everything works.
|
| Worlds that were already set up (an Owner or staff exists, or
| /function rubedo/start was run before) count as unlocked, so updating
| never locks a running server.
*/

const KEY = "setup";

/** @type {boolean | undefined} cached: checked very often (every anti-cheat check) */
let cached;

/** Has /function rubedo/start enabled Rubedo in this world? */
export function isUnlocked() {
  if (cached === undefined) cached = !!db_settings.get(KEY);
  return cached;
}

/** @param {string} by */
export function unlock(by, extra = {}) {
  db_settings.set(KEY, { by, date: Date.now(), ...extra });
  cached = true;
}

/** Turn Rubedo off again (tests, or a world reset). */
export function relock() {
  db_settings.delete(KEY);
  cached = false;
}

/** The message for anything used before Rubedo is enabled. */
export const LOCKED = "§cRubedo isn't enabled yet. An operator must run §f/function rubedo/start§c first: until then nothing works, the anti-cheat included.";

/** @param {import("@minecraft/server").Player} p */
export function tellLocked(p) {
  p.sendMessage(`${PREFIX} ${LOCKED}`);
}

// Existing worlds (from before this was needed) are unlocked automatically.
system.run(() => {
  try {
    if (isUnlocked()) return;
    const hadStaff = world.getDynamicPropertyIds().some((id) => id.startsWith("rubedo:staff:"));
    if (db_settings.get("roles.owner") || hadStaff) {
      unlock("existing world", { migrated: true });
      console.warn("[Rubedo] Existing setup found: Rubedo is unlocked");
    }
  } catch (e) {
    console.warn(`[Rubedo] unlock check failed: ${e}`);
  }
});
