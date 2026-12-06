import { GameMode, Player } from "@minecraft/server";

/**
 * Toggle spectator for staff, restoring their previous gamemode afterwards.
 * @param {Player} player
 */
export function toggleSpectate(player) {
  const previous = player.getDynamicProperty("rubedo:prevGameMode");
  if (typeof previous === "string") {
    player.setGameMode(/** @type {GameMode} */ (previous));
    player.setDynamicProperty("rubedo:prevGameMode", undefined);
    return false;
  }
  player.setDynamicProperty("rubedo:prevGameMode", String(player.getGameMode()));
  player.setGameMode(GameMode.Spectator);
  return true;
}
