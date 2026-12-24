import { world, system, Player, EquipmentSlot, ItemStack } from "@minecraft/server";
import { CBE_ENTITIES, MAX_NAMETAG_LENGTH } from "../config.js";
import { isItemBanned } from "../core/itembans.js";
import { flag, exempt, moduleOn, gameModeOf } from "../core/utils.js";
import { BETA } from "../core/beta.js";

/**
 * Minecraft Bedrock Anti CBE
 * @license MIT
 * @author Smell of curry (original), Rubedo Revived
 * --------------------------------------------------------------------------
 * Checks inventories for banned items, hacked enchants, oversized stacks and
 * crash nametags, and clears them. Also removes entities used for Command
 * Block Exploits. Now scans the whole inventory + armor, not just the held
 * slot. With the beta API, illegal items can't even be picked up.
 * --------------------------------------------------------------------------
 */

/** Why this item isn't allowed, or undefined if it's fine. @param {import("@minecraft/server").ItemStack} item */
/** Can a clean copy of this item hold enchantments at all? (cached) @type {Map<string, boolean>} */
const enchantable = new Map();
/** @param {string} typeId */
function canBeEnchanted(typeId) {
  let ok = enchantable.get(typeId);
  if (ok === undefined) {
    try {
      ok = !!new ItemStack(typeId, 1).getComponent("minecraft:enchantable");
    } catch {
      ok = true; // unsure: never remove
    }
    enchantable.set(typeId, ok);
  }
  return ok;
}

export function illegalReason(item) {
  if (isItemBanned(item.typeId)) return `banned item ${item.typeId}`;
  if (item.amount > item.maxAmount || item.amount < 1) return `stack of ${item.amount} ${item.typeId}`;
  // Colour codes (§a, §l…) don't count: a server's own named items use lots of
  // them. A huge name (crash nametags) is still caught.
  const name = item.nameTag ?? "";
  const shown = name.replace(/§./g, "").length;
  if (shown > MAX_NAMETAG_LENGTH || name.length > MAX_NAMETAG_LENGTH * 4) return `nametag length ${shown > MAX_NAMETAG_LENGTH ? shown : name.length}`;
  try {
    const lore = item.getLore();
    if (lore.length > 20 || lore.some((l) => l.length > 100)) return "oversized lore";
  } catch {}
  try {
    const ench = item.getComponent("minecraft:enchantable");
    const list = ench?.getEnchantments() ?? [];
    for (const e of list) {
      if (e.level > e.type.maxLevel || e.level < 1) return `${e.type.id} ${e.level} (max ${e.type.maxLevel})`;
    }
    // Enchanted food, wheat, sticks...: a clean copy of the item can't be
    // enchanted at all, so the enchantment was hacked on
    // (Curses alone are fine: Curse of Vanishing and Binding go on pumpkins, heads, compasses…)
    const curse = (/** @type {any} */ e) => /curse/.test(String(e.type?.id ?? e.type));
    if (list.length && !list.every(curse) && item.typeId !== "minecraft:enchanted_book" && !canBeEnchanted(item.typeId)) {
      return `enchanted item that can't be enchanted: ${list[0].type.id} on ${item.typeId.replace("minecraft:", "")}`;
    }
  } catch {}
  return undefined;
}

const ARMOR = [EquipmentSlot.Head, EquipmentSlot.Chest, EquipmentSlot.Legs, EquipmentSlot.Feet, EquipmentSlot.Offhand];

/** @param {Player} player */
export function scanPlayer(player) {
  if (!moduleOn("cbe") || exempt(player, "cbe") || gameModeOf(player) === "creative") return;
  const container = player.getComponent("minecraft:inventory")?.container;
  if (container) {
    for (let i = 0; i < container.size; i++) {
      const item = container.getItem(i);
      const reason = item && illegalReason(item);
      if (reason) {
        container.setItem(i, undefined);
        flag(player, "cbe", reason);
      }
    }
  }
  const equip = player.getComponent("minecraft:equippable");
  for (const slot of ARMOR) {
    const item = equip?.getEquipment(slot);
    const reason = item && illegalReason(item);
    if (reason) {
      equip?.setEquipment(slot, undefined);
      flag(player, "cbe", `${reason} (${slot})`);
    }
  }
  // Ender chest too, so hacked items can't be hidden there
  let ender;
  try {
    ender = player.getComponent("minecraft:ender_inventory")?.container;
  } catch {}
  for (let i = 0; ender && i < ender.size; i++) {
    const item = ender.getItem(i);
    const reason = item && illegalReason(item);
    if (reason) {
      ender.setItem(i, undefined);
      flag(player, "cbe", `${reason} (ender chest)`);
    }
  }
}

// Instant check when an item enters an inventory, plus a backup sweep.
world.afterEvents.playerInventoryItemChange.subscribe(({ player }) => scanPlayer(player));
system.runInterval(() => world.getPlayers().forEach(scanPlayer), 20);

world.afterEvents.entitySpawn.subscribe(({ entity }) => {
  if (!moduleOn("cbe")) return;
  try {
    if (CBE_ENTITIES.includes(entity.typeId)) entity.remove();
  } catch {}
});

// Beta: refuse to pick up illegal items in the first place
if (BETA.pickup) {
  world.beforeEvents.entityItemPickup.subscribe((ev) => {
    if (ev.entity.typeId !== "minecraft:player" || !moduleOn("cbe")) return;
    const player = /** @type {Player} */ (ev.entity);
    if (exempt(player, "cbe") || gameModeOf(player) === "creative") return;
    const stack = ev.item.getComponent("minecraft:item")?.itemStack;
    const reason = stack && illegalReason(stack);
    if (!reason) return;
    ev.cancel = true;
    const itemEntity = ev.item;
    system.run(() => {
      try {
        itemEntity.remove();
      } catch {}
    });
    flag(player, "cbe", `tried to pick up ${reason}`);
  });
}
