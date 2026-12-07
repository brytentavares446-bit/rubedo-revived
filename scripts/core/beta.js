import { world, system } from "@minecraft/server";
import { CANCEL_WATCHDOG } from "../config.js";

/*
|--------------------------------------------------------------------------
| Beta feature detection
|--------------------------------------------------------------------------
| Each beta feature checks that its API exists before using it. If a game
| update renames or removes one, only that feature falls back to the stable
| behaviour instead of the whole pack failing to load.
*/
const wb = /** @type {any} */ (world.beforeEvents);
const sb = /** @type {any} */ (system.beforeEvents);

export const BETA = {
  chat: !!wb.chatSend,
  hurt: !!wb.entityHurt,
  place: !!wb.playerPlaceBlock,
  attack: !!wb.playerItemAttackEntity,
  pickup: !!wb.entityItemPickup,
  watchdog: !!sb.watchdogTerminate,
};

export function betaSummary() {
  const on = Object.entries(BETA).filter(([, v]) => v).map(([k]) => k);
  const off = Object.entries(BETA).filter(([, v]) => !v).map(([k]) => k);
  return `beta features: ${on.length ? on.join(", ") : "none"}${off.length ? ` | unavailable: ${off.join(", ")}` : ""}`;
}

// Original Smelly API behaviour: don't let the watchdog kill our scripts.
if (BETA.watchdog && CANCEL_WATCHDOG) {
  sb.watchdogTerminate.subscribe((/** @type {any} */ data) => {
    data.cancel = true;
    console.warn(`[Rubedo] Watchdog tried to terminate scripts (${data.terminateReason}), cancelled`);
  });
}

// ── TPS meter (for -ping) ────────────────────────────────────────────
/** @type {number[]} */
const tickTimes = [];
system.runInterval(() => {
  tickTimes.push(Date.now());
  if (tickTimes.length > 21) tickTimes.shift();
}, 1);

/** Ticks per second over the last second (20 = perfect). */
export function getTPS() {
  if (tickTimes.length < 2) return 20;
  const seconds = (tickTimes[tickTimes.length - 1] - tickTimes[0]) / 1000;
  return Math.min(20, (tickTimes.length - 1) / Math.max(seconds, 0.001));
}
