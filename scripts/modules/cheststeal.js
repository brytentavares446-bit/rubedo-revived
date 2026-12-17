import { world, system } from "@minecraft/server";
import { CHEST_STEAL } from "../config.js";
import { flag, exempt, moduleOn, gameModeOf, isValid, skipNotice } from "../core/utils.js";
import { usesTouch, lookAngle } from "./place.js";

/**
 * Minecraft Bedrock Anti Chest Stealer / Chest Aura
 * @license MIT
 * @author Rubedo Revived
 * --------------------------------------------------------------------------
 * Chest aura: opening a container while looking far away from it (touch
 * players skipped), or many different containers in 1 second. The open is
 * cancelled. (Opening from too far away is the reach check.)
 * Chest stealer: after opening a container, item stacks landing in your
 * inventory are counted; more than CHEST_STEAL.maxStacksPerSecond in 1
 * second is flagged. Picking items up off the ground doesn't count.
 * The Script API can't put stolen items back, so this flags and kicks.
 * Only in Rubedo Settings (the UI), not the chest GUI.
 * --------------------------------------------------------------------------
 */

const CONTAINER = /(^|_)(chest|barrel|shulker_box|hopper|dropper|dispenser|furnace|smoker|brewing_stand|crafter)$/;
/** How long after opening a container items count as taken from it */
const OPEN_TICKS = 600;

/** @type {Map<string, {opens: {t: number, key: string}[], open?: {t: number, x: number, y: number, z: number}, taken: number[], pickup: number}>} */
const state = new Map();
const stateOf = (/** @type {string} */ id) => {
  let s = state.get(id);
  if (!s) state.set(id, (s = { opens: [], taken: [], pickup: -1e9 }));
  return s;
};

/** @param {import("@minecraft/server").Player} p */
const skip = (p) => {
  if (!moduleOn("chestSteal") || !isValid(p) || exempt(p, "chestSteal")) return true;
  const gm = gameModeOf(p);
  return gm === "creative" || gm === "spectator";
};

world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
  const { player, block } = ev;
  if (ev.cancel || !ev.isFirstEvent || !CONTAINER.test(block.typeId.replace("minecraft:", ""))) return;
  if (player.isSneaking && ev.itemStack) return; // sneaking with an item places it, doesn't open
  if (skip(player)) return skipNotice(player, ["chestSteal"]);
  const now = system.currentTick;
  const s = stateOf(player.id);
  const l = block.location;
  const name = block.typeId.replace("minecraft:", "").replace(/_/g, " ");

  if (CHEST_STEAL.maxLookAngle < 180 && !usesTouch(player)) {
    const angle = lookAngle(player, l);
    if (angle > CHEST_STEAL.maxLookAngle) {
      ev.cancel = true;
      system.run(() => flag(player, "chestSteal", `chest aura: opened a ${name} ${Math.round(angle)}° away from where they look`));
      return;
    }
  }
  const key = `${l.x},${l.y},${l.z}`;
  s.opens = s.opens.filter((o) => now - o.t < 20 && o.key !== key);
  s.opens.push({ t: now, key });
  if (s.opens.length > CHEST_STEAL.maxOpensPerSecond) {
    ev.cancel = true;
    const n = s.opens.length;
    system.run(() => flag(player, "chestSteal", `chest aura: opened ${n} containers in 1 second`));
    return;
  }
  s.open = { t: now, x: l.x + 0.5, y: l.y + 0.5, z: l.z + 0.5 };
  s.taken = [];
});

world.afterEvents.entityItemPickup.subscribe(({ entity }) => {
  if (entity?.typeId === "minecraft:player") stateOf(entity.id).pickup = system.currentTick;
});

world.afterEvents.playerInventoryItemChange.subscribe(({ player, itemStack, beforeItemStack }) => {
  if (!itemStack) return;
  const gained = !beforeItemStack || beforeItemStack.typeId !== itemStack.typeId || itemStack.amount > beforeItemStack.amount;
  if (!gained) return;
  const s = state.get(player.id);
  if (!s?.open) return;
  const now = system.currentTick;
  if (now - s.open.t > OPEN_TICKS || now - s.pickup <= 2) return;
  const loc = player.location;
  if (Math.hypot(loc.x - s.open.x, loc.y - s.open.y, loc.z - s.open.z) > 8) {
    s.open = undefined; // walked away: the container is closed
    return;
  }
  if (skip(player)) return;
  s.taken = s.taken.filter((t) => now - t < 20);
  s.taken.push(now);
  if (s.taken.length > CHEST_STEAL.maxStacksPerSecond) {
    flag(player, "chestSteal", `chest stealer: took ${s.taken.length} item stacks in 1 second`, 2);
    s.taken = [];
  }
});

world.afterEvents.playerLeave.subscribe(({ playerId }) => state.delete(playerId));
