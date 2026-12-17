import { world, system } from "@minecraft/server";
import { PREFIX } from "../config.js";
import { db_settings } from "./db.js";
import { ownerRecord } from "./utils.js";

/*
|--------------------------------------------------------------------------
| Locked until /function rubedo/start
|--------------------------------------------------------------------------
| The anti-cheat protects from the moment the pack is added (checks, bans,
| hacked items). Everything else (Rubedo Settings, the chest GUI, the
| -/rubedo: commands and /function rubedo/op) stays locked until an operator
| runs /function rubedo/start, which runs the self-check and unlocks it.
|
| Worlds that were already set up (an Owner or staff exists, or
| /function rubedo/start was run before) count as unlocked, so updating
| never locks a running server.
*/

const KEY = "setup";

/** Has /function rubedo/start unlocked Rubedo in this world? */
export function isUnlocked() {
  return !!db_settings.get(KEY);
}

/** @param {string} by */
export function unlock(by, extra = {}) {
  db_settings.set(KEY, { by, date: Date.now(), ...extra });
}

/** The message for anything that's still locked. */
export const LOCKED = "§cRubedo is locked. An operator must run §f/function rubedo/start§c first to unlock it. §7(The anti-cheat is already protecting the world.)";

/** @param {import("@minecraft/server").Player} p */
export function tellLocked(p) {
  p.sendMessage(`${PREFIX} ${LOCKED}`);
}

// Existing worlds (from before this was needed) are unlocked automatically.
system.run(() => {
  try {
    if (isUnlocked()) return;
    const hadStaff = world.getDynamicPropertyIds().some((id) => id.startsWith("rubedo:staff:"));
    if (ownerRecord() || hadStaff) {
      unlock("existing world", { migrated: true });
      console.warn("[Rubedo] Existing setup found: Rubedo is unlocked");
    }
  } catch (e) {
    console.warn(`[Rubedo] unlock check failed: ${e}`);
  }
});
