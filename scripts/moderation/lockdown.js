import { world, system } from "@minecraft/server";
/** @typedef {import("@minecraft/server").Player} Player */
import { db_settings } from "../core/db.js";
import { MESSAGES, fill } from "../config.js";
import { logAction } from "../core/adminlog.js";
import { isAdmin, isOperator, kick, alertAdmins } from "../core/utils.js";

/*
|--------------------------------------------------------------------------
| Lockdown (panic mode)
|--------------------------------------------------------------------------
| When the server is under attack, an admin turns on lockdown: everyone
| except Rubedo admins (the "Op" tag) and game operators is kicked, and
| anyone else who tries to join is kicked straight away until an admin
| turns it off. It's saved in the world, so it survives restarts.
*/

const KEY = "lockdown";

/** Who may stay during a lockdown. @param {Player} p */
export function keepsAccess(p) {
  return isAdmin(p) || isOperator(p);
}

/** @returns {{on: boolean, by?: string, since?: number}} */
export function lockdownState() {
  return db_settings.get(KEY) ?? { on: false };
}

export function isLockdown() {
  return !!lockdownState().on;
}

/** @param {Player} p */
function kickOut(p) {
  const by = lockdownState().by ?? "an admin";
  kick(p, [MESSAGES.lockdownTitle, fill(MESSAGES.lockdownText, { by, player: p.name })], () =>
    console.warn(`[Rubedo] Lockdown: could not kick ${p.name} (world host?)`),
  );
}

/**
 * Turn lockdown on or off. Returns how many players were kicked.
 * @param {boolean} on @param {string} by
 */
export function setLockdown(on, by) {
  logAction(by, on ? "LOCKDOWN on" : "lockdown off");
  if (!on) {
    db_settings.delete(KEY);
    alertAdmins(`§aLockdown lifted by §f${by}§a. Players can join again.`);
    console.warn(`[Rubedo] Lockdown lifted by ${by}`);
    return 0;
  }
  db_settings.set(KEY, { on: true, by, since: Date.now() });
  const out = world.getPlayers().filter((p) => !keepsAccess(p));
  for (const p of out) kickOut(p);
  alertAdmins(`§c§lLOCKDOWN §r§con by §f${by}§c: kicked ${out.length} player${out.length === 1 ? "" : "s"}. New players can't join until it's turned off.`);
  console.warn(`[Rubedo] Lockdown on by ${by}, kicked ${out.length}`);
  return out.length;
}

world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (!initialSpawn || !isLockdown()) return;
  if (keepsAccess(player)) {
    system.run(() => player.sendMessage("§c[Rubedo] §cThe server is in lockdown. Turn it off in the GUI or with -lockdown off"));
    return;
  }
  kickOut(player);
});
