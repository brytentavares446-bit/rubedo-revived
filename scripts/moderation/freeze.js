import { world, system, Player, InputPermissionCategory } from "@minecraft/server";
import { db_freezes } from "../core/db.js";
import { isValid, noteTeleport } from "../core/utils.js";
import { addPunishment } from "./history.js";

/**
 * Freeze. Original Rubedo teleported the player back every second; now we
 * disable movement input properly and only teleport as a fallback.
 * @param {Player} player
 */
export function freeze(player, reason = "No Reason", by = "Rubedo") {
  addPunishment(player, "freeze", by, reason);
  const { x, y, z } = player.location;
  db_freezes.set(player.id, {
    key: player.id,
    player: player.name,
    reason,
    by,
    location: { x, y, z, dimension: player.dimension.id },
  });
  apply(player, true);
}

/** @param {Player} player */
export function unfreeze(player) {
  const had = db_freezes.delete(player.id);
  apply(player, false);
  return had;
}

/** @param {Player} player */
export function isFrozen(player) {
  return db_freezes.get(player.id) !== undefined;
}

/** @param {Player} player @param {boolean} frozen */
function apply(player, frozen) {
  try {
    player.inputPermissions.setPermissionCategory(InputPermissionCategory.Movement, !frozen);
  } catch {}
}

world.afterEvents.playerSpawn.subscribe(({ player }) => {
  if (isFrozen(player)) apply(player, true);
});

system.runInterval(() => {
  for (const player of world.getPlayers()) {
    const data = db_freezes.get(player.id);
    if (!data || !isValid(player)) continue;
    const l = data.location;
    const p = player.location;
    if (player.dimension.id !== l.dimension || Math.hypot(p.x - l.x, p.y - l.y, p.z - l.z) > 1) {
      noteTeleport(player);
      player.teleport({ x: l.x, y: l.y, z: l.z }, { dimension: world.getDimension(l.dimension) });
    }
  }
}, 20);
