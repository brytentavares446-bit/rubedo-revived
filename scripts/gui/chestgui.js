import { world, system, ItemStack, EquipmentSlot, Player } from "@minecraft/server";
import { FormCancelationReason } from "@minecraft/server-ui";
import { PREFIX, GUI_MOVE_ITEMS, GUI_LEGEND, GUI_LEGEND_COLORS } from "../config.js";
import { isStaff, isAdmin, isTrusted, getViolations, gameModeOf } from "../core/utils.js";
import { ChestFormData } from "./chestui/forms.js";
import { typeIdToID, typeIdToDataId } from "./chestui/typeIds.js";
import { custom_content_keys } from "./chestui/constants.js";

/*
|--------------------------------------------------------------------------
| Rubedo Chest GUI
|--------------------------------------------------------------------------
| Staff hold the "Rubedo GUI" diamond and right-click: a double chest opens
| with a head for every online player. Click a head to see that player's
| inventory, armor and offhand laid out in the chest.
|
| The chest is a form styled as a chest (Chest-UI, see chestui/NOTICE.md),
| not a real container: nothing in it can be taken, moved or changed, and it
| only ever shows to the staff member who opened it. Viewing is read-only.
*/

export const GUI_ITEM = "rubedo:gui";
const TITLE = "§l§4Rubedo §8GUI";
const SIZE = 54;

// ── Icons ────────────────────────────────────────────────────────────

/** Chest-UI draws items by their ID; unknown/custom items get a fallback. @param {string} typeId */
function knownIcon(typeId) {
  return typeIdToID.has(typeId) || typeIdToDataId.has(typeId) || custom_content_keys.has(typeId);
}
/** @param {...string} ids */
function icon(...ids) {
  return ids.find(knownIcon) ?? "minecraft:paper";
}
const GLASS = () => icon("minecraft:gray_stained_glass_pane", "minecraft:glass_pane");

/**
 * @typedef {{ name: string, lore?: string[], icon: string, amount?: number, durability?: number, enchanted?: boolean, action?: () => void }} Slot
 * @typedef {{ title: string, slots: (Slot | undefined)[] }} Page
 */

const BORDER = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 17, 18, 26, 27, 35, 36, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53];
const INNER = [10, 11, 12, 13, 14, 15, 16, 19, 20, 21, 22, 23, 24, 25, 28, 29, 30, 31, 32, 33, 34, 37, 38, 39, 40, 41, 42, 43];

/** @param {Player} target @param {string[]} extra @returns {Slot} */
function playerHead(target, extra) {
  const vls = Object.entries(getViolations(target)).map(([k, v]) => `§c${k} ${v.toFixed(0)}`);
  const { x, y, z } = target.location;
  return {
    name: `§e${target.name}`,
    icon: icon("minecraft:player_head", "minecraft:skull"),
    lore: [
      `§7${gameModeOf(target)} §8| §7${target.dimension.id.replace("minecraft:", "")} ${Math.floor(x)} ${Math.floor(y)} ${Math.floor(z)}`,
      vls.length ? `§7Flags: ${vls.join("§7, ")}` : "§aNo flags",
      ...extra,
    ],
  };
}

/** Players page: one head per online player. @param {Player} viewer @returns {Page} */
function playersPage(viewer, pageNo = 0) {
  /** @type {(Slot | undefined)[]} */
  const slots = new Array(SIZE).fill(undefined);
  for (const s of BORDER) slots[s] = { name: "§r", icon: GLASS() };

  const all = world.getPlayers().sort((a, b) => a.name.localeCompare(b.name));
  const pages = Math.max(1, Math.ceil(all.length / INNER.length));
  const page = Math.min(pageNo, pages - 1);
  all.slice(page * INNER.length, (page + 1) * INNER.length).forEach((p, i) => {
    const id = p.id;
    slots[INNER[i]] = { ...playerHead(p, ["", "§eClick to view inventory"]), action: () => openInventory(viewer, id) };
  });

  slots[4] = { name: `§b§lOnline Players §r§7(${all.length})`, icon: icon("minecraft:diamond"), lore: [`§7Page ${page + 1}/${pages}`] };
  if (page > 0) slots[45] = { name: "§e« Previous page", icon: icon("minecraft:arrow"), action: () => openPlayers(viewer, page - 1) };
  if (page < pages - 1) slots[53] = { name: "§eNext page »", icon: icon("minecraft:arrow"), action: () => openPlayers(viewer, page + 1) };
  slots[48] = { name: "§aRefresh", icon: icon("minecraft:clock"), action: () => openPlayers(viewer, page) };
  slots[49] = { name: "§cClose", icon: icon("minecraft:barrier") };
  return { title: TITLE, slots };
}

/** @param {ItemStack} item @returns {Slot} */
function itemSlot(item) {
  const name = item.nameTag ?? item.typeId.replace(/^.*:/, "").replace(/_/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
  const lore = [];
  if (item.nameTag) lore.push(`§8${item.typeId}`);
  let enchanted = false;
  try {
    const ench = item.getComponent("minecraft:enchantable")?.getEnchantments() ?? [];
    enchanted = ench.length > 0;
    for (const e of ench) lore.push(`§7${e.type.id.replace(/^.*:/, "").replace(/_/g, " ")} ${e.level}`);
  } catch {}
  try {
    lore.push(...item.getLore());
  } catch {}
  let durability = 0;
  try {
    const d = item.getComponent("minecraft:durability");
    if (d && d.maxDurability > 0) {
      durability = Math.round(((d.maxDurability - d.damage) / d.maxDurability) * 99);
      lore.push(`§7Durability ${d.maxDurability - d.damage}/${d.maxDurability}`);
    }
  } catch {}
  if (!knownIcon(item.typeId)) lore.push(`§8(no icon for ${item.typeId})`);
  return { name, lore, icon: icon(item.typeId), amount: item.amount, durability, enchanted };
}

// ── Moving items ─────────────────────────────────────────────────────

/**
 * Can this viewer take/give items for this target?
 * @param {Player} viewer @param {Player} target
 */
export function canMoveItems(viewer, target) {
  if (viewer.id === target.id) return false;
  if (GUI_MOVE_ITEMS === "off") return false;
  if (GUI_MOVE_ITEMS === "admin") return isAdmin(viewer);
  // staff mode: other staff/admins/operators are protected unless you're an admin
  return isStaff(viewer) && (!isTrusted(target) || isAdmin(viewer));
}

/** A short fingerprint so we only move the item the viewer actually saw. @param {ItemStack | undefined} item */
function sig(item) {
  return item ? `${item.typeId}|${item.amount}|${item.nameTag ?? ""}` : "";
}
/** @param {ItemStack} item */
function describe(item) {
  return `${item.amount}x ${item.nameTag ?? item.typeId.replace(/^.*:/, "")}`;
}

/** @typedef {{ kind: "inv", index: number } | { kind: "equip", slot: EquipmentSlot }} SlotRef */

/** @param {Player} p @param {SlotRef} ref */
function readSlot(p, ref) {
  try {
    if (ref.kind === "inv") return p.getComponent("minecraft:inventory")?.container?.getItem(ref.index);
    return p.getComponent("minecraft:equippable")?.getEquipment(ref.slot);
  } catch {
    return undefined;
  }
}
/** @param {Player} p @param {SlotRef} ref @param {ItemStack | undefined} item */
function writeSlot(p, ref, item) {
  if (ref.kind === "inv") p.getComponent("minecraft:inventory")?.container?.setItem(ref.index, item);
  else p.getComponent("minecraft:equippable")?.setEquipment(ref.slot, item);
}

/**
 * Move an item from one player's slot into another player's inventory.
 * Enchants, lore, name and durability come along (the stack itself moves).
 * @returns {string} result message
 */
function moveItem(/** @type {Player} */ from, /** @type {SlotRef} */ ref, /** @type {Player} */ to, /** @type {string} */ expected) {
  const item = readSlot(from, ref);
  if (!item || sig(item) !== expected) return "§cThat slot changed since you opened the GUI. Refreshed.";
  const dest = to.getComponent("minecraft:inventory")?.container;
  if (!dest) return "§cCan't reach that inventory";
  const left = dest.addItem(item);
  writeSlot(from, ref, left);
  if (left && left.amount === item.amount) return `§c${to.name}'s inventory is full`;
  const moved = left ? `${item.amount - left.amount}x ${item.nameTag ?? item.typeId.replace(/^.*:/, "")}` : describe(item);
  return `§a${moved}${left ? ` §7(${left.amount} didn't fit)` : ""}`;
}

/** Staff takes an item from the target. @param {Player} viewer @param {string} playerId @param {SlotRef} ref @param {string} expected */
function takeItem(viewer, playerId, ref, expected) {
  const target = world.getPlayers().find((p) => p.id === playerId);
  if (!target) return openPlayers(viewer);
  if (!canMoveItems(viewer, target)) {
    viewer.sendMessage(`${PREFIX} §cYou can't take items from ${target.name}`);
    return openInventory(viewer, playerId);
  }
  const res = moveItem(target, ref, viewer, expected);
  viewer.sendMessage(`${PREFIX} ${res.startsWith("§a") ? `§aTook ${res.slice(2)} from ${target.name}` : res}`);
  if (res.startsWith("§a")) console.warn(`[Rubedo] ${viewer.name} took ${res.slice(2).replace(/§./g, "")} from ${target.name}`);
  openInventory(viewer, playerId);
}

/** Staff gives an item (back) to the target. @param {Player} viewer @param {string} playerId @param {number} index @param {string} expected */
function giveItem(viewer, playerId, index, expected) {
  const target = world.getPlayers().find((p) => p.id === playerId);
  if (!target) return openPlayers(viewer);
  if (!canMoveItems(viewer, target)) {
    viewer.sendMessage(`${PREFIX} §cYou can't give items to ${target.name}`);
    return openInventory(viewer, playerId);
  }
  const res = moveItem(viewer, { kind: "inv", index }, target, expected);
  viewer.sendMessage(`${PREFIX} ${res.startsWith("§a") ? `§aGave ${res.slice(2)} to ${target.name}` : res}`);
  if (res.startsWith("§a")) console.warn(`[Rubedo] ${viewer.name} gave ${res.slice(2).replace(/§./g, "")} to ${target.name}`);
  openGive(viewer, playerId);
}

// ── Inventory pages ──────────────────────────────────────────────────

const SECTION_NAMES = {
  inventory: "§d(empty inventory slot)",
  hotbar: "§f(empty hotbar slot)",
  armor: "§b(empty armor slot)",
  offhand: "§e(empty offhand slot)",
};

/** An empty slot, coloured by section (GUI_LEGEND). @param {keyof typeof GUI_LEGEND_COLORS} part @param {string} [name] @returns {Slot} */
function emptySlot(part, name) {
  if (!GUI_LEGEND) return { name: name ?? "§r", icon: icon("minecraft:light_gray_stained_glass_pane", "minecraft:glass_pane") };
  return { name: name ?? SECTION_NAMES[part], icon: icon(GUI_LEGEND_COLORS[part], "minecraft:glass_pane") };
}
/**
 * A mini map of the inventory for a tooltip, like:
 *   ■■■■■■■■■   (highlighted rows/slots in the section colour,
 *   ■■■■■■■■■    the rest dark gray)
 * Rows: 1-3 main inventory, 4 hotbar, 5 armor + offhand (as laid out in the chest).
 * @param {string} color @param {(row: number, col: number) => boolean} on
 */
function miniMap(color, on) {
  const rows = [];
  for (let r = 0; r < 5; r++) {
    let line = "";
    let cur = "";
    for (let c = 0; c < 9; c++) {
      const want = on(r, c) ? color : "§8";
      if (want !== cur) line += want;
      cur = want;
      line += "■";
    }
    rows.push(line);
  }
  return rows;
}

/** Section markers (row 5): stained glass BLOCKS, so they don't look like empty slots (panes). */
const MARKER_BLOCKS = {
  armor: "minecraft:light_blue_stained_glass",
  offhand: "minecraft:yellow_stained_glass",
  inventory: "minecraft:magenta_stained_glass",
  hotbar: "minecraft:white_stained_glass",
};
/** @param {keyof typeof GUI_LEGEND_COLORS} part @param {string} title @param {string} color @param {string[]} text @param {(row: number, col: number) => boolean} on @returns {Slot} */
function marker(part, title, color, text, on) {
  if (!GUI_LEGEND) return SPACER();
  const block = GUI_LEGEND_COLORS[part].replace(/_pane$/, "");
  return { name: `${color}§l${title}`, lore: [...text, "", ...miniMap(color, on)], icon: icon(block, MARKER_BLOCKS[part], GUI_LEGEND_COLORS[part]) };
}
const MARKERS = {
  inventory: () => marker("inventory", "Main inventory", "§d", ["§7The 27 slots inside the inventory", "§7(rows 1-3)"], (r) => r < 3),
  hotbar: () => marker("hotbar", "Hotbar", "§f", ["§7The 9 slots they hold items from", "§7(row 4)"], (r) => r === 3),
  armor: () => marker("armor", "Armor", "§b", ["§7Helmet, chestplate, leggings, boots", "§7(row 5)"], (r, c) => r === 4 && c >= 1 && c <= 4),
  offhand: () => marker("offhand", "Offhand", "§e", ["§7Shield, totem, map... (row 5)"], (r, c) => r === 4 && c === 6),
};

/** Spacer between sections */
const SPACER = () => ({ name: "§r", icon: icon("minecraft:black_stained_glass_pane", "minecraft:gray_stained_glass_pane") });

const HELP = (/** @type {boolean} */ canMove) => ({
  name: "§e§lHow this works",
  icon: icon("minecraft:book", "minecraft:paper"),
  lore: [
    "§7Rows 1-3: §dmain inventory §7(magenta)",
    "§7Row 4: §fhotbar §7(white)",
    "§7Row 5: §barmor §7(light blue) and §eoffhand §7(yellow)",
    "§7Coloured glass panes = empty slots",
    "§7Glass blocks in row 5 = section markers (hover them)",
    ...(canMove ? ["", "§eClick an item to take it", "§eChest button: give your items to them"] : ["", "§7View only"]),
  ],
});

/**
 * Put a player's inventory into rows 1-4 (main inventory rows 1-3, hotbar row 4).
 * Empty slots are coloured by section.
 * @param {(Slot | undefined)[]} slots @param {Player} p
 * @param {(index: number, item: ItemStack) => Slot} make
 */
function fillInventory(slots, p, make) {
  const inv = p.getComponent("minecraft:inventory")?.container;
  for (let i = 0; i < 36; i++) {
    const at = i < 9 ? 27 + i : i - 9; // hotbar -> row 4, main -> rows 1-3
    let item;
    try {
      item = inv && i < inv.size ? inv.getItem(i) : undefined;
    } catch {}
    slots[at] = item ? make(i, item) : emptySlot(i < 9 ? "hotbar" : "inventory");
  }
}

/**
 * A player's inventory, laid out like the in-game screen:
 *   rows 1-3  main inventory      (empty = magenta)
 *   row 4     hotbar              (empty = white)
 *   row 5     ▪ helmet chestplate leggings boots ▪ offhand ▪ ▪   (armor light blue, offhand yellow)
 *   row 6     back · help · give · refresh · player · close
 * @param {Player} viewer @param {string} playerId @returns {Page | undefined}
 */
function inventoryPage(viewer, playerId) {
  const target = world.getPlayers().find((p) => p.id === playerId);
  if (!target) return undefined;
  const canMove = canMoveItems(viewer, target);
  const hint = canMove ? ["", "§eClick to take into your inventory"] : [];
  /** @type {(Slot | undefined)[]} */
  const slots = new Array(SIZE).fill(undefined);

  fillInventory(slots, target, (index, item) => {
    const s = itemSlot(item);
    const expected = sig(item);
    return { ...s, lore: [...(s.lore ?? []), ...hint], action: canMove ? () => takeItem(viewer, playerId, { kind: "inv", index }, expected) : undefined };
  });

  const equip = target.getComponent("minecraft:equippable");
  const equipSlot = (/** @type {EquipmentSlot} */ slot, /** @type {number} */ at, /** @type {"armor" | "offhand"} */ part, /** @type {string} */ label) => {
    let item;
    try {
      item = equip?.getEquipment(slot);
    } catch {}
    if (item) {
      const s = itemSlot(item);
      const expected = sig(/** @type {ItemStack} */ (item));
      slots[at] = { ...s, lore: [...(s.lore ?? []), ...hint], action: canMove ? () => takeItem(viewer, playerId, { kind: "equip", slot }, expected) : undefined };
    } else {
      slots[at] = emptySlot(part, `${part === "armor" ? "§b" : "§e"}(no ${label})`);
    }
  };
  slots[36] = MARKERS.armor();
  slots[41] = MARKERS.offhand();
  slots[43] = MARKERS.inventory();
  slots[44] = MARKERS.hotbar();
  equipSlot(EquipmentSlot.Head, 37, "armor", "helmet");
  equipSlot(EquipmentSlot.Chest, 38, "armor", "chestplate");
  equipSlot(EquipmentSlot.Legs, 39, "armor", "leggings");
  equipSlot(EquipmentSlot.Feet, 40, "armor", "boots");
  equipSlot(EquipmentSlot.Offhand, 42, "offhand", "offhand item");

  for (const s of [50, 51, 52]) slots[s] = { name: "§r", icon: GLASS() };
  slots[45] = { name: "§e« Back to players", icon: icon("minecraft:arrow"), action: () => openPlayers(viewer) };
  slots[46] = HELP(canMove);
  if (canMove) {
    slots[47] = { name: `§bGive items to ${target.name}`, lore: ["§7Opens your inventory: click an", "§7item to put it in theirs"], icon: icon("minecraft:chest"), action: () => openGive(viewer, playerId) };
  } else {
    slots[47] = { name: "§7View only", lore: [viewer.id === target.id ? "§7This is you" : GUI_MOVE_ITEMS === "off" ? "§7Item moving is off (GUI_MOVE_ITEMS)" : "§7Only admins can move this player's items"], icon: GLASS() };
  }
  slots[48] = { name: "§aRefresh", icon: icon("minecraft:clock"), action: () => openInventory(viewer, playerId) };
  slots[49] = playerHead(target, ["", `§7Viewing ${target.name}'s inventory`]);
  slots[53] = { name: "§cClose", icon: icon("minecraft:barrier") };
  return { title: `§8${target.name}`, slots };
}

/**
 * The viewer's own inventory: click an item to give it to the target.
 * @param {Player} viewer @param {string} playerId @returns {Page | undefined}
 */
function givePage(viewer, playerId) {
  const target = world.getPlayers().find((p) => p.id === playerId);
  if (!target) return undefined;
  /** @type {(Slot | undefined)[]} */
  const slots = new Array(SIZE).fill(undefined);
  fillInventory(slots, viewer, (index, item) => {
    const s = itemSlot(item);
    if (item.typeId === GUI_ITEM) return { ...s, lore: ["§7(the GUI item can't be given)"] };
    const expected = sig(item);
    return { ...s, lore: [...(s.lore ?? []), "", `§eClick to give to ${target.name}`], action: () => giveItem(viewer, playerId, index, expected) };
  });
  for (let s = 36; s < 45; s++) slots[s] = SPACER();
  slots[43] = MARKERS.inventory();
  slots[44] = MARKERS.hotbar();
  slots[40] = { name: `§bYour inventory §7→ §e${target.name}`, lore: ["§7Click one of your items to put", `§7it in ${target.name}'s inventory`], icon: icon("minecraft:chest") };
  for (const s of [46, 47, 48, 50, 51, 52]) slots[s] = { name: "§r", icon: GLASS() };
  slots[45] = { name: `§e« Back to ${target.name}'s inventory`, icon: icon("minecraft:arrow"), action: () => openInventory(viewer, playerId) };
  slots[49] = playerHead(target, ["", `§7Giving items to ${target.name}`]);
  slots[53] = { name: "§cClose", icon: icon("minecraft:barrier") };
  return { title: `§8Give to ${target.name}`, slots };
}

// ── Showing pages ────────────────────────────────────────────────────

/** Players with a GUI open (or opening), so it isn't opened twice at once */
const OPEN = new Set();

/**
 * Show a page. If the player is busy (chat or another screen open), retry
 * for a few seconds, e.g. after typing -gui open in chat.
 * @param {Player} player @param {Page} page
 */
function show(player, page, tries = 0) {
  if (!isStaff(player)) return;
  const form = new ChestFormData("54").title(page.title);
  page.slots.forEach((s, i) => {
    if (s) form.button(i, s.name, s.lore ?? [], s.icon, s.amount ?? 1, s.durability ?? 0, s.enchanted ?? false);
  });
  OPEN.add(player.id);
  form
    .show(player)
    .then((res) => {
      OPEN.delete(player.id);
      if (res.canceled) {
        if (res.cancelationReason === FormCancelationReason.UserBusy && tries < 30) {
          OPEN.add(player.id);
          system.runTimeout(() => {
            OPEN.delete(player.id);
            if (player.isValid) show(player, page, tries + 1);
          }, 10);
        }
        return;
      }
      const action = res.selection === undefined ? undefined : page.slots[res.selection]?.action;
      // Clicking an item, glass or Close just closes the chest
      if (action && isStaff(player)) action();
    })
    .catch((e) => {
      OPEN.delete(player.id);
      console.warn(`[Rubedo] GUI error for ${player.name}: ${e}`);
      player.sendMessage(`${PREFIX} §cGUI error: ${e}`);
    });
}

/** @param {Player} player */
export function openPlayers(player, page = 0) {
  show(player, playersPage(player, page));
}

/** @param {Player} player @param {string} playerId */
export function openInventory(player, playerId) {
  const page = inventoryPage(player, playerId);
  if (page) return show(player, page);
  player.sendMessage(`${PREFIX} §cThat player left`);
  openPlayers(player);
}

/** @param {Player} player @param {string} playerId */
function openGive(player, playerId) {
  const page = givePage(player, playerId);
  if (page) return show(player, page);
  player.sendMessage(`${PREFIX} §cThat player left`);
  openPlayers(player);
}

/** Open the GUI (the players page). @param {Player} player */
export function openGui(player) {
  if (!isStaff(player)) {
    player.sendMessage(`${PREFIX} §cOnly Rubedo staff can use the GUI`);
    return;
  }
  if (OPEN.has(player.id)) return;
  openPlayers(player);
}

// ── The GUI item ─────────────────────────────────────────────────────

/** Give the GUI item to a player. @param {Player} player */
export function giveGuiItem(player) {
  const item = new ItemStack(GUI_ITEM, 1);
  const left = player.getComponent("minecraft:inventory")?.container?.addItem(item);
  if (left) player.dimension.spawnItem(left, player.location);
}

/** Right-clicking with the GUI item opens it: in the air, on a block or on an entity. */
function onUse(/** @type {Player} */ player, /** @type {ItemStack | undefined} */ item) {
  if (item?.typeId !== GUI_ITEM) return;
  system.run(() => openGui(player));
}
world.afterEvents.itemUse.subscribe(({ source, itemStack }) => onUse(source, itemStack));
world.afterEvents.playerInteractWithBlock?.subscribe(({ player, itemStack, isFirstEvent }) => {
  if (isFirstEvent !== false) onUse(player, itemStack);
});
world.afterEvents.playerInteractWithEntity?.subscribe(({ player, itemStack }) => onUse(player, itemStack));

// ── Non-staff can't keep the GUI item ────────────────────────────────

/** Remove the GUI item from every slot. @param {Player} player @returns {boolean} whether anything was removed */
function stripGuiItems(player) {
  let removed = false;
  try {
    const cursor = player.getComponent("minecraft:cursor_inventory");
    if (cursor?.item?.typeId === GUI_ITEM) {
      cursor.clear();
      removed = true;
    }
  } catch {}
  const inv = player.getComponent("minecraft:inventory")?.container;
  if (inv) {
    for (let i = 0; i < inv.size; i++) {
      if (inv.getItem(i)?.typeId === GUI_ITEM) {
        inv.setItem(i, undefined);
        removed = true;
      }
    }
  }
  try {
    const equip = player.getComponent("minecraft:equippable");
    if (equip?.getEquipment(EquipmentSlot.Offhand)?.typeId === GUI_ITEM) {
      equip.setEquipment(EquipmentSlot.Offhand, undefined);
      removed = true;
    }
  } catch {}
  return removed;
}

/** @type {Map<string, number>} */
const lastWarn = new Map();
/** One message every 5 seconds at most. @param {Player} player */
function warnNonStaff(player) {
  const last = lastWarn.get(player.id) ?? -Infinity;
  if (system.currentTick - last < 100) return;
  lastWarn.set(player.id, system.currentTick);
  player.sendMessage(`${PREFIX} §cOnly Rubedo staff can use the GUI`);
  console.warn(`[Rubedo] removed the GUI item from non-staff ${player.name}`);
}

system.runInterval(() => {
  for (const player of world.getPlayers()) {
    if (!isStaff(player) && stripGuiItems(player)) warnNonStaff(player);
  }
}, 2);
world.afterEvents.playerInventoryItemChange.subscribe(({ player, itemStack, slot }) => {
  if (itemStack?.typeId === GUI_ITEM && !isStaff(player)) {
    try {
      player.getComponent("minecraft:inventory")?.container?.setItem(slot, undefined);
    } catch {}
    warnNonStaff(player);
  }
});
world.afterEvents.playerLeave.subscribe(({ playerId }) => {
  OPEN.delete(playerId);
  lastWarn.delete(playerId);
});
