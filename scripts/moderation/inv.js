import { system, Player, EquipmentSlot } from "@minecraft/server";
import { ActionFormData, FormCancelationReason } from "@minecraft/server-ui";

/** @param {import("@minecraft/server").ItemStack} item */
function describe(item) {
  let s = `${item.typeId.replace("minecraft:", "")} x${item.amount}`;
  if (item.nameTag) s += ` "${item.nameTag}"`;
  try {
    const ench = item.getComponent("minecraft:enchantable")?.getEnchantments() ?? [];
    if (ench.length) s += ` [${ench.map((e) => `${e.type.id} ${e.level}`).join(", ")}]`;
  } catch {}
  return s;
}

/** Lines describing a player's inventory and armor. @param {Player} target */
export function inventoryLines(target) {
  const lines = [];
  const inv = target.getComponent("minecraft:inventory")?.container;
  if (inv) {
    for (let i = 0; i < inv.size; i++) {
      const item = inv.getItem(i);
      if (item) lines.push(`§7[${i}]§f ${describe(item)}`);
    }
  }
  const equip = target.getComponent("minecraft:equippable");
  for (const slot of [EquipmentSlot.Head, EquipmentSlot.Chest, EquipmentSlot.Legs, EquipmentSlot.Feet, EquipmentSlot.Offhand]) {
    const item = equip?.getEquipment(slot);
    if (item) lines.push(`§7[${slot}]§f ${describe(item)}`);
  }
  return lines.length ? lines : ["§7(empty)"];
}

/**
 * Show a target's inventory in a form. Forms can't open while chat is open
 * (right after typing a command), so retry for a few seconds.
 * @param {Player} viewer @param {Player} target
 */
export function showInventory(viewer, target, attempt = 0) {
  const form = new ActionFormData()
    .title(`${target.name}'s Inventory`)
    .body(inventoryLines(target).join("\n"))
    .button("Close");
  form.show(viewer).then((res) => {
    if (res.cancelationReason === FormCancelationReason.UserBusy && attempt < 100) {
      system.runTimeout(() => showInventory(viewer, target, attempt + 1), 4);
    }
  });
}
