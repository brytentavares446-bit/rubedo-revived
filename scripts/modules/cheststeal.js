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
 * Chest stealer: after opening a container, item stacks moving from it into
 * your inventory are counted; more than CHEST_STEAL.maxStacksPerSecond in 1
 * second is flagged. Only items the container really lost count, so picking
 * items up, crafting next to a chest or one stack filling two slots don't.
 * The Script API can't put stolen items back, so this flags and kicks.
 * Only in Rubedo Settings (the UI), not the chest GUI.
 * --------------------------------------------------------------------------
 */

const CONTAINER = /(^|_)(chest|barrel|shulker_box|hopper|dropper|dispenser|furnace|smoker|brewing_stand|crafter)$/;
/** How long after opening a container items count as taken from it */
const OPEN_TICKS = 600;

/**
 * open: the container they opened last, and what was in each of its slots
 * (slots: undefined = the container can't be read, so every new stack counts)
 * @typedef {({id: string, n: number} | undefined)[]} Slots
 * @type {Map<string, {opens: {t: number, key: string}[], open?: {t: number, x: number, y: number, z: number, dim: string, block: {x: number, y: number, z: number}, ender: boolean, slots?: Slots}, taken: number[], pickup: number}>}
 */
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
  const ender = block.typeId === "minecraft:ender_chest";
  s.open = { t: now, x: l.x + 0.5, y: l.y + 0.5, z: l.z + 0.5, dim: player.dimension.id, block: { x: l.x, y: l.y, z: l.z }, ender };
  s.taken = [];
  // What's in it (read once the open has gone through)
  const open = s.open;
  system.run(() => {
    if (s.open === open) open.slots = slotsOf(containerOf(player, open));
  });
});

/** The container they opened (an ender chest is their own ender inventory) @param {import("@minecraft/server").Player} player @param {NonNullable<ReturnType<typeof stateOf>["open"]>} open */
function containerOf(player, open) {
  try {
    if (open.ender) return /** @type {any} */ (player.getComponent("minecraft:ender_inventory"))?.container;
    return /** @type {any} */ (world.getDimension(open.dim).getBlock(open.block)?.getComponent("minecraft:inventory"))?.container;
  } catch {
    return undefined;
  }
}

/** What's in each slot (undefined if the container can't be read) @param {any} c @returns {Slots | undefined} */
function slotsOf(c) {
  if (!c || typeof c.size !== "number" || typeof c.getItem !== "function") return undefined;
  /** @type {Slots} */
  const out = [];
  try {
    for (let i = 0; i < c.size; i++) {
      const it = c.getItem(i);
      out.push(it ? { id: it.typeId, n: it.amount } : undefined);
    }
  } catch {
    return undefined;
  }
  return out;
}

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
  // Stacks that came out of the container: its slots of this item that lost
  // some since we last looked. So crafting next to a chest, picking items up
  // or one stack filling two slots don't count, and a whole chest taken in
  // one tick counts every slot. (Can't read it? Every new stack counts.)
  let stacks = 1;
  const was = s.open.slots;
  const cur = was && slotsOf(containerOf(player, s.open));
  if (was && cur) {
    stacks = 0;
    const id = itemStack.typeId;
    for (let i = 0; i < cur.length; i++) {
      const a = was[i], b = cur[i];
      if (a?.id === id && (!b || b.id !== id || b.n < a.n)) stacks++;
      // remember this item's slots as they are now (other items' slots are
      // left for their own change events, which may come in the same tick)
      if (a?.id === id || b?.id === id) was[i] = b;
    }
    if (!stacks) return;
  }
  s.taken = s.taken.filter((t) => now - t < 20);
  for (let i = 0; i < stacks; i++) s.taken.push(now);
  if (s.taken.length > CHEST_STEAL.maxStacksPerSecond) {
    flag(player, "chestSteal", `chest stealer: took ${s.taken.length} item stacks in 1 second`, 2);
    s.taken = [];
  }
});

world.afterEvents.playerLeave.subscribe(({ playerId }) => state.delete(playerId));
