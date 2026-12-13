import { world, system } from "@minecraft/server";
import { MODULES } from "../config.js";
import { flag, exempt, moduleOn } from "../core/utils.js";

/**
 * Minecraft Bedrock Anti Crasher
 * @license MIT
 * @author Smell of curry (original), Rubedo Revived
 * --------------------------------------------------------------------------
 * Crasher hacks teleport the player to absurd coordinates (~30 million).
 * If a player passes maxCoordinate they're punished (ban by default).
 * Original limit was 100,000, which caught legit far-lands explorers,
 * so it's configurable and defaults to 1,000,000.
 * --------------------------------------------------------------------------
 */
system.runInterval(() => {
  if (!moduleOn("crasher")) return;
  const max = MODULES.crasher.maxCoordinate;
  for (const player of world.getPlayers()) {
    if (exempt(player, "crasher")) continue;
    const { x, y, z } = player.location;
    if (Math.abs(x) > max || Math.abs(y) > max || Math.abs(z) > max) {
      flag(player, "crasher", `at ${Math.round(x)} ${Math.round(y)} ${Math.round(z)}`, 1);
    }
  }
}, 1);
