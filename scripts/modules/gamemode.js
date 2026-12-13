import { world, system, GameMode } from "@minecraft/server";
import { flag, exempt, moduleOn } from "../core/utils.js";

/**
 * Minecraft Bedrock Anti Gamemode
 * @license MIT
 * @author Smell of curry (original), Rubedo Revived
 * --------------------------------------------------------------------------
 * Only staff may be in creative or spectator. Gamemode changes to those
 * modes are now cancelled before they happen. If a non-staff player is
 * found in one anyway, they're reset to survival and punished.
 * --------------------------------------------------------------------------
 */
const ILLEGAL = [GameMode.Creative, GameMode.Spectator];

world.beforeEvents.playerGameModeChange.subscribe((ev) => {
  if (!moduleOn("gamemode") || exempt(ev.player, "gamemode")) return;
  if (ILLEGAL.includes(ev.toGameMode)) {
    ev.cancel = true;
    console.warn(`[Rubedo] Blocked ${ev.player.name} switching to ${ev.toGameMode} (not staff)`);
  }
});

system.runInterval(() => {
  if (!moduleOn("gamemode")) return;
  for (const player of world.getPlayers()) {
    if (exempt(player, "gamemode")) continue;
    const gm = player.getGameMode();
    if (ILLEGAL.includes(gm)) {
      player.setGameMode(GameMode.Survival);
      flag(player, "gamemode", `was in ${gm}`, 1);
    }
  }
}, 20);
