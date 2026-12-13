import { world } from "@minecraft/server";
import { BANNED_BLOCKS } from "../config.js";
import { flag, exempt, moduleOn } from "../core/utils.js";
import { BETA } from "../core/beta.js";

/**
 * Minecraft Bedrock Anti Bad Blocks
 * @license MIT
 * @author Smell of curry (original), Rubedo Revived
 * --------------------------------------------------------------------------
 * Stops non-staff from placing banned blocks. With the beta API the
 * placement is cancelled; otherwise the block is removed right after.
 * --------------------------------------------------------------------------
 */
if (BETA.place) {
  /** @type {any} */ (world.beforeEvents).playerPlaceBlock.subscribe((ev) => {
    if (ev.cancel || !moduleOn("place") || exempt(ev.player, "place")) return;
    const id = ev.permutationToPlace.type.id;
    if (BANNED_BLOCKS.includes(id)) {
      ev.cancel = true;
      flag(ev.player, "place", `tried to place ${id}`);
    }
  });
} else {
  world.afterEvents.playerPlaceBlock.subscribe(({ block, player }) => {
    if (!moduleOn("place") || exempt(player, "place")) return;
    if (BANNED_BLOCKS.includes(block.typeId)) {
      const id = block.typeId;
      block.setType("minecraft:air");
      flag(player, "place", `placed ${id}`);
    }
  });
}
