import { ItemStack, EnchantmentType } from "@minecraft/server";
import { TABLES } from "./db.js";

/**
 * Item database (port of Smelly API's ItemDatabase / -itemdb).
 * Items are stored as JSON: type, amount, name, lore, enchantments,
 * durability, can-destroy/can-place-on and keep-on-death.
 */
export const db_items = TABLES.items;

/** @param {ItemStack} item */
export function serializeItem(item) {
  /** @type {any} */
  const data = { typeId: item.typeId, amount: item.amount, keepOnDeath: item.keepOnDeath };
  if (item.nameTag) data.nameTag = item.nameTag;
  const lore = item.getLore();
  if (lore.length) data.lore = lore;
  try {
    const ench = item.getComponent("minecraft:enchantable")?.getEnchantments() ?? [];
    if (ench.length) data.enchantments = ench.map((e) => ({ id: e.type.id, level: e.level }));
  } catch {}
  try {
    const dur = item.getComponent("minecraft:durability");
    if (dur?.damage) data.damage = dur.damage;
  } catch {}
  try {
    const d = item.getCanDestroy();
    if (d.length) data.canDestroy = d;
    const p = item.getCanPlaceOn();
    if (p.length) data.canPlaceOn = p;
  } catch {}
  return data;
}

/** @param {any} data @returns {ItemStack} */
export function deserializeItem(data) {
  const item = new ItemStack(data.typeId, data.amount ?? 1);
  if (data.nameTag) item.nameTag = data.nameTag;
  if (data.lore) item.setLore(data.lore);
  if (data.keepOnDeath) item.keepOnDeath = true;
  if (data.enchantments) {
    const ench = item.getComponent("minecraft:enchantable");
    for (const e of data.enchantments) {
      try {
        ench?.addEnchantment({ type: new EnchantmentType(e.id), level: e.level });
      } catch {}
    }
  }
  if (data.damage) {
    const dur = item.getComponent("minecraft:durability");
    if (dur) dur.damage = data.damage;
  }
  if (data.canDestroy) item.setCanDestroy(data.canDestroy);
  if (data.canPlaceOn) item.setCanPlaceOn(data.canPlaceOn);
  return item;
}

/** Save an item, returns its id. @param {ItemStack} item */
export function saveItem(item) {
  const id = Date.now().toString(36);
  db_items.set(id, serializeItem(item));
  return id;
}
