import { world, system, InputPermissionCategory } from "@minecraft/server";
import { PREFIX, MESSAGES, fill } from "../config.js";
import { Table } from "../core/db.js";
import { alertStaff, isValid, setHeld, noteTeleport } from "../core/utils.js";
import { addPunishment } from "./history.js";
import { logAction } from "../core/adminlog.js";
/** @typedef {import("@minecraft/server").Player} Player */

/*
|--------------------------------------------------------------------------
| Sky jail
|--------------------------------------------------------------------------
| Staff send a player to 0, 1000, 0 in the overworld, far from any builds,
| with a reason. They can't move (movement input off, and they're put back
| if they slip), they get slow falling and resistance so they can't die up
| there, and every check except nuker/crasher ignores them. It's saved, so
| leaving and rejoining doesn't get them out. "Bring back" returns them to
| exactly where they were.
*/

export const SKY_JAIL = { x: 0.5, y: 1000, z: 0.5, dimension: "minecraft:overworld" };

const db_skyjail = new Table("skyjail");

/**
 * @typedef {{name: string, reason: string, by: string, date: number,
 *   from: {x: number, y: number, z: number, dimension: string}}} JailRecord
 */

/** @param {Player} player @returns {JailRecord | undefined} */
export function jailOf(player) {
  return db_skyjail.get(player.id);
}

/** Everyone in the sky jail (online or not). @returns {JailRecord[]} */
export function jailed() {
  return db_skyjail.values();
}

/** @param {Player} p @param {boolean} on */
function hold(p, on) {
  setHeld(p.id, on);
  try {
    p.inputPermissions.setPermissionCategory(InputPermissionCategory.Movement, !on);
  } catch {}
  try {
    if (on) {
      p.addEffect("slow_falling", 600, { amplifier: 0, showParticles: false });
      p.addEffect("resistance", 600, { amplifier: 255, showParticles: false });
    } else {
      p.removeEffect("slow_falling");
      p.removeEffect("resistance");
    }
  } catch {}
}

/** "You have been flagged!" on their screen. @param {Player} p */
function showTitle(p) {
  try {
    p.onScreenDisplay.setTitle(MESSAGES.skyJailTitle, {
      subtitle: MESSAGES.skyJailSubtitle,
      fadeInDuration: 10,
      stayDuration: Math.round(Number(MESSAGES.skyJailTitleSeconds) * 20) || 100,
      fadeOutDuration: 20,
    });
  } catch {}
}

/** Shown above the hotbar the whole time they're up there. @param {Player} p @param {JailRecord} rec */
function showActionBar(p, rec) {
  try {
    p.onScreenDisplay.setActionBar(fill(MESSAGES.skyJailActionBar, { reason: rec.reason, by: rec.by, player: p.name }));
  } catch {}
}

/** @param {Player} p */
function toSky(p) {
  noteTeleport(p);
  p.teleport({ x: SKY_JAIL.x, y: SKY_JAIL.y, z: SKY_JAIL.z }, { dimension: world.getDimension(SKY_JAIL.dimension) });
}

/**
 * Send a player to the sky jail.
 * @param {Player} target @param {string} reason @param {string} by
 */
export function skyJail(target, reason, by) {
  const old = jailOf(target);
  const { x, y, z } = target.location;
  /** @type {JailRecord} */
  const rec = { name: target.name, reason, by, date: Date.now(), from: old?.from ?? { x, y, z, dimension: target.dimension.id } };
  db_skyjail.set(target.id, rec);
  addPunishment(target, "sky jail", by, reason);
  toSky(target);
  hold(target, true);
  showTitle(target);
  showActionBar(target, rec);
  target.sendMessage(`${PREFIX} §5§lYou've been sent to the sky jail§r§5 by §f${by}§5.\n§7Reason: §f${reason}`);
  alertStaff(`§e${by}§5 sent §e${target.name}§5 to the sky jail. Reason: "${reason}"`);
  console.warn(`[Rubedo] ${by} sky-jailed ${target.name}: ${reason}`);
}

/**
 * Bring a player back from the sky jail to where they were.
 * @param {Player} target @param {string} by
 */
export function releaseSkyJail(target, by) {
  const rec = jailOf(target);
  if (!rec) return false;
  db_skyjail.delete(target.id);
  hold(target, false);
  logAction(by, "brought back from sky jail", target.name);
  const f = rec.from;
  try {
    noteTeleport(target);
    target.teleport({ x: f.x, y: f.y, z: f.z }, { dimension: world.getDimension(f.dimension) });
  } catch {}
  target.sendMessage(`${PREFIX} §aYou've been brought back from the sky jail by §f${by}`);
  try {
    target.onScreenDisplay.setActionBar("§aYou're free! You've been brought back.");
  } catch {}
  alertStaff(`§e${by}§a brought §e${target.name}§a back from the sky jail`);
  console.warn(`[Rubedo] ${by} released ${target.name} from the sky jail`);
  return true;
}

// Still jailed after rejoining: back up there.
world.afterEvents.playerSpawn.subscribe(({ player }) => {
  if (!jailOf(player)) return;
  system.runTimeout(() => {
    if (!isValid(player) || !jailOf(player)) return;
    toSky(player);
    hold(player, true);
    showTitle(player);
    player.sendMessage(`${PREFIX} §5You're still in the sky jail. §7Reason: §f${jailOf(player)?.reason}`);
  }, 20);
});

// Keep them in place and keep the effects on.
system.runInterval(() => {
  for (const p of world.getPlayers()) {
    const rec = jailOf(p);
    if (!rec || !isValid(p)) continue;
    showActionBar(p, rec);
    const l = p.location;
    if (p.dimension.id !== SKY_JAIL.dimension || Math.hypot(l.x - SKY_JAIL.x, l.y - SKY_JAIL.y, l.z - SKY_JAIL.z) > 2) toSky(p);
    hold(p, true);
  }
}, 20);
