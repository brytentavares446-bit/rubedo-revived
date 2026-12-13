import { world, system } from "@minecraft/server";
import { FAST_BREAK_BLOCK_TAGS, IMPOSSIBLE_BREAKS, IMPOSSIBLE_BREAK_TIME } from "../config.js";
import { flag, exempt, moduleOn, gameModeOf } from "../core/utils.js";

/**
 * Minecraft Bedrock Anti Nuker
 * @license MIT
 * @author Smell of curry (original), Rubedo Revived
 * --------------------------------------------------------------------------
 * Logs every block break. If a player breaks blocks faster than
 * IMPOSSIBLE_BREAK_TIME apart, the break is cancelled. Original Rubedo
 * restored the block (and chest contents) after it broke; the before-event
 * now stops it from breaking at all, so there are no dupes or lost items.
 * --------------------------------------------------------------------------
 */

/** @type {Map<string, number>} */
const lastBreak = new Map();
/** @type {Map<string, number[]>} */
const breaksPerSecond = new Map();

world.beforeEvents.playerBreakBlock.subscribe((ev) => {
  const { player, block } = ev;
  if (ev.cancel) return; // already cancelled (e.g. protected region): not a real break
  if (!moduleOn("nuker") || exempt(player, "nuker") || gameModeOf(player) === "creative") return;

  if (IMPOSSIBLE_BREAKS.includes(block.typeId)) {
    ev.cancel = true;
    flag(player, "nuker", `tried to break ${block.typeId}`, 2);
    return;
  }
  if (block.getTags().some((t) => FAST_BREAK_BLOCK_TAGS.includes(t))) return;

  const now = Date.now();
  const old = lastBreak.get(player.id) ?? 0;
  lastBreak.set(player.id, now);

  const tick = system.currentTick;
  const recent = (breaksPerSecond.get(player.id) ?? []).filter((t) => tick - t < 20);
  recent.push(tick);
  breaksPerSecond.set(player.id, recent);

  if (now - old < IMPOSSIBLE_BREAK_TIME || recent.length > 15) {
    ev.cancel = true;
    flag(player, "nuker", now - old < IMPOSSIBLE_BREAK_TIME ? `${now - old}ms between breaks` : `${recent.length} breaks/s`, 0.5);
  }
});

world.afterEvents.playerLeave.subscribe(({ playerId }) => {
  lastBreak.delete(playerId);
  breaksPerSecond.delete(playerId);
});
