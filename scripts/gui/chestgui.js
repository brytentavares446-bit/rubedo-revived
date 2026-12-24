import { world, system, ItemStack, EquipmentSlot, Player, CustomCommandSource } from "@minecraft/server";
import { FormCancelationReason } from "@minecraft/server-ui";
import { PREFIX, VERSION, MODULES, LIVE, ANTI_GRIEF, GUI_LEGEND, GUI_LEGEND_COLORS, GUI_SETTINGS_PANES, GUI_ACTION_COLORS, BETA_CHECKS, betaNote } from "../config.js";
import { moduleConfig, isStaff, isAdmin, isTrusted, isOperator, getViolations, gameModeOf, moduleOn, alertAdmins, alertStaff, kick } from "../core/utils.js";
import { ban, unban } from "../moderation/ban.js";
import { canPunish } from "../moderation/staff.js";
import { isLockdown, lockdownState, setLockdown, keepsAccess } from "../moderation/lockdown.js";
import { formatMs } from "../core/time.js";
import { illegalReason } from "../modules/cbe.js";
import { getSlowMode, setSlowMode, SLOWMODE_STEPS, spamStepsText } from "../moderation/spam.js";
import { banItem, unbanItem, allBans, liftedBans, resetItemBans, isItemBanned } from "../core/itembans.js";
import { getChatMode, setChatMode, CHAT_MODES, canUseMode, label as chatLabel } from "../moderation/chatmode.js";
import { db_settings, db_bans } from "../core/db.js";
import { BETA } from "../core/beta.js";
import { ChestFormData } from "./chestui/forms.js";
import { openSettingsMenu } from "./menu.js";
import { whitelistBlocked, wipeEnderChest } from "../moderation/whitelist.js";
import { addPunishment } from "../moderation/history.js";
import { logAction } from "../core/adminlog.js";
import { isUnlocked, tellLocked } from "../core/unlock.js";
import { BUILTIN_ROLES, roleOf, whyNot, setRole, roleCounts } from "../moderation/roles.js";
import { typeIdToID, typeIdToDataId } from "./chestui/typeIds.js";
import { custom_content_keys } from "./chestui/constants.js";
import { oreAlertsOn, setOreAlerts, trackedOres, oreName } from "../moderation/ores.js";
import { saveNerd } from "../core/nerd.js";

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
function playersPage(viewer, pageNo = 0, mode = "view") {
  const banMode = mode === "ban";
  const roleMode = mode.startsWith("role:") ? BUILTIN_ROLES.find((r) => `role:${r.id}` === mode) : undefined;
  /** @type {(Slot | undefined)[]} */
  const slots = new Array(SIZE).fill(undefined);
  for (const s of BORDER) slots[s] = { name: "§r", icon: GLASS() };

  const all = world.getPlayers().sort((a, b) => a.name.localeCompare(b.name));
  const pages = Math.max(1, Math.ceil(all.length / INNER.length));
  const page = Math.min(pageNo, pages - 1);
  all.slice(page * INNER.length, (page + 1) * INNER.length).forEach((p, i) => {
    const id = p.id;
    if (roleMode) {
      const why = whyNot(viewer, p, roleMode);
      const cur = roleOf(p);
      slots[INNER[i]] = why
        ? playerHead(p, [`§7Role: ${cur.color}${cur.name}`, "", `§8${why}`])
        : { ...playerHead(p, [`§7Role: ${cur.color}${cur.name}`, "", `§eClick to make them ${roleMode.color}${roleMode.name}`]), action: () => giveRole(viewer, id, roleMode.id) };
    } else if (!banMode) {
      slots[INNER[i]] = { ...playerHead(p, ["", "§eClick to view inventory"]), action: () => openInventory(viewer, id) };
    } else if (p.id === viewer.id) {
      slots[INNER[i]] = playerHead(p, ["", "§7This is you"]);
    } else if (!canPunish(asOrigin(viewer), p)) {
      slots[INNER[i]] = playerHead(p, ["", "§7Staff/operator: only admins can ban them"]);
    } else {
      slots[INNER[i]] = { ...playerHead(p, ["", "§cClick to ban"]), action: () => openBanReason(viewer, id) };
    }
  });

  slots[4] = roleMode
    ? { name: `${roleMode.color}§lGive ${roleMode.name} §r§7(${all.length} online)`, icon: icon("minecraft:name_tag"), lore: ["§7Click a player to give them", `§7the role ${roleMode.color}${roleMode.name}`, `§7Page ${page + 1}/${pages}`] }
    : banMode
    ? { name: `§c§lQuick Ban §r§7(${all.length} online)`, icon: icon("minecraft:netherite_sword", "minecraft:iron_sword"), lore: ["§7Click a player to ban them", `§7Page ${page + 1}/${pages}`] }
    : { name: `§b§lOnline Players §r§7(${all.length})`, icon: icon("minecraft:diamond"), lore: [`§7Page ${page + 1}/${pages}`] };
  slots[45] = roleMode ? { name: "§e« Roles", icon: icon("minecraft:arrow"), action: () => openRoles(viewer) } : { name: "§e« Main menu", icon: icon("minecraft:arrow"), action: () => openMenu(viewer) };
  if (page > 0) slots[47] = { name: "§e« Previous page", icon: icon("minecraft:paper"), action: () => openPlayers(viewer, page - 1, mode) };
  if (page < pages - 1) slots[51] = { name: "§eNext page »", icon: icon("minecraft:paper"), action: () => openPlayers(viewer, page + 1, mode) };
  slots[48] = { name: "§aRefresh", icon: icon("minecraft:clock"), action: () => openPlayers(viewer, page, mode) };
  slots[49] = { name: "§cClose", icon: icon("minecraft:barrier") };
  return { title: `${TITLE} §8- ${roleMode ? "Give a Role" : banMode ? "Quick Ban" : "Players"}`, slots };
}

// ── Roles ────────────────────────────────────────────────────────────

/** A head for each built-in role, low to high */
const ROLE_ICONS = {
  member: ["minecraft:player_head"],
  staff: ["minecraft:skeleton_skull"],
  admin: ["minecraft:creeper_head"],
  coowner: ["minecraft:piglin_head", "minecraft:zombie_head"],
  owner: ["minecraft:dragon_head", "minecraft:wither_skeleton_skull"],
};

/**
 * Roles page. Middle row: [pane] [you] [pane] [Member] [Staff] [Admin] [Co-Owner] [Owner] [pane].
 * Click a role, then a player, to give it. Custom roles are managed in Rubedo Settings → Roles.
 * @param {Player} viewer @returns {Page}
 */
function rolesPage(viewer) {
  /** @type {(Slot | undefined)[]} */
  const slots = new Array(SIZE).fill(undefined);
  for (let i = 0; i < SIZE; i++) slots[i] = { name: "§r", icon: GLASS() };
  const mine = roleOf(viewer);
  const counts = roleCounts();
  slots[4] = { name: "§e§lRoles", icon: icon("minecraft:name_tag"), lore: ["§7Click a role, then a player,", "§7to give it to them.", "§7You can give roles below yours,", "§7to players below you.", "", "§7Custom roles (like [VIP]):", "§7Rubedo Settings → Roles (-gui)"] };
  slots[19] = {
    name: `§fYou: ${mine.color}§l${mine.name}`,
    icon: icon("minecraft:name_tag"),
    enchanted: true,
    lore: [`§7${mine.desc}`, "", ...(mine.level >= 2 ? [`§7You can give: ${BUILTIN_ROLES.filter((r) => r.level < mine.level).map((r) => `${r.color}${r.name}`).join("§7, ")}`] : ["§7You can't give roles"]), ...(mine.level === 4 ? ["§7and hand over §4Owner"] : [])],
  };
  BUILTIN_ROLES.forEach((r, i) => {
    const can = mine.level >= 2 && (r.level < mine.level || (r.id === "owner" && mine.level === 4));
    const who = counts[r.id] ?? [];
    slots[21 + i] = {
      name: `${r.color}§l${r.name}`,
      icon: icon(...ROLE_ICONS[/** @type {keyof typeof ROLE_ICONS} */ (r.id)], "minecraft:player_head"),
      enchanted: r.id === mine.id,
      lore: [`§7${r.desc}`, "", `§7Online: §f${who.length ? who.slice(0, 6).join(", ") + (who.length > 6 ? ` +${who.length - 6}` : "") : "nobody"}`, "", can ? "§eClick, then pick a player" : "§8You can't give this role"],
      action: can ? () => openPlayers(viewer, 0, `role:${r.id}`) : undefined,
    };
  });
  slots[45] = { name: "§e« Main menu", icon: icon("minecraft:arrow"), action: () => openMenu(viewer) };
  slots[49] = { name: "§cClose", icon: icon("minecraft:barrier") };
  return { title: `${TITLE} §8- Roles`, slots };
}

/** @param {Player} viewer */
function openRoles(viewer) {
  show(viewer, rolesPage(viewer));
}

/** @param {Player} viewer @param {string} playerId @param {string} roleId */
function giveRole(viewer, playerId, roleId) {
  const target = world.getPlayers().find((p) => p.id === playerId);
  const role = BUILTIN_ROLES.find((r) => r.id === roleId);
  if (!target || !role) {
    viewer.sendMessage(`${PREFIX} §cThat player left`);
    return openRoles(viewer);
  }
  const why = whyNot(viewer, target, role);
  if (why) viewer.sendMessage(`${PREFIX} §c${why}`);
  else {
    setRole(target, role, viewer.name);
    viewer.sendMessage(`${PREFIX} §aGave §f${target.name}§a the role ${role.color}${role.name}`);
  }
  openRoles(viewer);
}

// ── Main menu ────────────────────────────────────────────────────────

/** @param {Player} viewer @returns {Page} */
function menuPage(viewer) {
  /** @type {(Slot | undefined)[]} */
  const slots = new Array(SIZE).fill(undefined);
  for (let i = 0; i < SIZE; i++) slots[i] = { name: "§r", icon: GLASS() };
  const on = Object.keys(MODULES).filter((m) => moduleOn(/** @type {any} */ (m))).length;
  slots[4] = { name: `§4§lRubedo §r§7v${VERSION}`, icon: icon("minecraft:diamond"), lore: [`§7Hi ${viewer.name}!`, `${roleOf(viewer).color}${roleOf(viewer).name}`] };
  slots[20] = {
    name: "§b§lInventory Viewer",
    icon: icon("minecraft:player_head", "minecraft:chest"),
    lore: [`§7${world.getPlayers().length} players online`, "§7See their inventory, armor and", "§7offhand; take and give items", "", "§eClick to open"],
    action: () => openPlayers(viewer),
  };
  slots[24] = {
    name: "§a§lAnti-Cheat Settings",
    icon: icon("minecraft:comparator", "minecraft:redstone"),
    lore: [`§7${on}/${Object.keys(MODULES).length} checks on`, "§7Checks grouped by category:", "§7movement, combat, blocks,", "§7items and players, chat", "", "§eClick to open"],
    action: () => openSettings(viewer),
  };
  const mode = getChatMode(viewer);
  const modes = CHAT_MODES.filter((m) => canUseMode(viewer, m));
  const next = modes[(modes.indexOf(mode) + 1) % modes.length];
  slots[22] = {
    name: `§6§lChat: ${chatLabel(mode)}`,
    icon: icon(mode === "admin" ? "minecraft:redstone_torch" : mode === "staff" ? "minecraft:soul_torch" : "minecraft:torch", "minecraft:torch"),
    lore: [
      "§7Who sees what you type in chat:",
      ...modes.map((m) => `${m === mode ? "§a▶ " : "§8  "}${chatLabel(m)} §7${m === "normal" ? "everyone" : m === "staff" ? "staff + admins" : "admins only"}`),
      ...(BETA.chat ? [] : ["", "§eNeeds the beta build (Beta APIs)"]),
      "",
      `§eClick to switch to ${chatLabel(next)}`,
      "§7(or type -chat)",
    ],
    action: () => {
      viewer.sendMessage(`${PREFIX} ${setChatMode(viewer, next)}`);
      openMenu(viewer);
    },
  };
  slots[38] = {
    name: "§c§lQuick Ban",
    icon: icon("minecraft:netherite_sword", "minecraft:iron_sword"),
    lore: ["§7Pick a player, a reason and", "§7how long. Done in 3 clicks.", "", "§eClick to open"],
    action: () => openPlayers(viewer, 0, "ban"),
  };
  const banned = activeBans();
  slots[31] = {
    name: "§4§lBanned Players",
    icon: icon("minecraft:iron_bars", "minecraft:barrier"),
    lore: [`§7${banned.length} player${banned.length === 1 ? "" : "s"} banned`, "§7See who's banned, why and for", "§7how long. Click one to unban.", "", "§eClick to open"],
    action: () => openBannedPlayers(viewer),
  };
  const bans = allBans();
  slots[40] = {
    name: "§d§lBanned Items",
    icon: icon("minecraft:nether_star", "minecraft:barrier"),
    lore: [`§7${bans.length} banned (${bans.filter((b) => b.custom).length} added in game)`, "§7Ban items from your inventory,", "§7click a banned item to unban it", "", "§eClick to open"],
    action: () => openItemBans(viewer),
  };
  const locked = isLockdown();
  const st = lockdownState();
  slots[42] = {
    name: locked ? "§4§lLOCKDOWN: ON" : "§6§lLockdown (Panic Mode)",
    icon: icon(locked ? "minecraft:redstone_block" : "minecraft:tnt", "minecraft:barrier"),
    enchanted: locked,
    lore: [
      ...(locked
        ? [`§7Turned on by §f${st.by}`, "§7Only admins and operators", "§7can join right now."]
        : ["§7Kicks everyone except admins", "§7(Op tag) and operators, and", "§7stops anyone else joining."]),
      "",
      ...(isAdmin(viewer) ? [locked ? "§aClick to turn it OFF" : "§cClick to turn it ON"] : ["§7Admins only (/function rubedo/op)"]),
    ],
    action: isAdmin(viewer) ? () => (locked ? toggleLockdown(viewer, false) : show(viewer, lockdownConfirmPage(viewer))) : undefined,
  };
  slots[48] = { name: "§cClose", icon: icon("minecraft:barrier") };
  const myRole = roleOf(viewer);
  slots[49] = {
    name: "§e§lRoles",
    icon: icon("minecraft:name_tag"),
    lore: [`§7Your role: ${myRole.color}${myRole.name}`, "§7Member, Staff, Admin,", "§7Co-Owner and Owner", "", "§eClick to open"],
    action: () => openRoles(viewer),
  };
  slots[50] = {
    name: "§e§lRubedo Settings §r§7(menu)",
    icon: icon("minecraft:enchanted_book", "minecraft:book"),
    lore: ["§7The button menu: Auto Mod,", "§7Banned Items, Chat, Reports,", "§7Lockdown and Appeal Link", "§7(same as -gui)", "", "§eClick to open"],
    action: () => openSettingsMenu(viewer),
  };
  return { title: TITLE, slots };
}

// ── Anti-cheat settings ──────────────────────────────────────────────

/** What each module is, for the settings page */
export const MODULE_INFO = {
  cbe: { icon: "minecraft:command_block", name: "Illegal Items (CBE)", desc: ["Removes hacked items: banned blocks,", "over-stacked, over-enchanted, crash names"] },
  crasher: { icon: "minecraft:tnt", name: "Crasher", desc: ["Catches teleports to huge coordinates", "used to crash servers"] },
  fly: { icon: "minecraft:feather", name: "Fly", desc: ["Flying in survival/adventure", "(sets you back to the ground)"], tip: ["§bCatch long teleports (Click TP):", "§bNerd Settings → General, off.", "§bCommand blocks: add", "§ftag @p add rubedo:tp", "§bbefore the /tp so Members", "§baren't flagged."] },
  speed: { icon: "minecraft:sugar", name: "Speed", desc: ["Moving faster than possible", "(effects, ice and riding allowed),", "B-hop and V-hop"] },
  phase: { icon: "minecraft:ender_eye", name: "Phase", desc: ["Moving through solid blocks", "(noclip; sets you back)"] },
  vehicle: { icon: "minecraft:saddle", name: "Vehicle", desc: ["Boats, horses, pigs: flying,", "too fast or on water (puts them back)"] },
  rubberBand: { icon: "minecraft:lead", name: "Rubber-band", desc: ["Minecraft keeps pulling them back", "(its own movement correction on", "servers). Alert only by default"] },
  jesus: { icon: "minecraft:water_bucket", name: "Jesus", desc: ["Walking on water or lava", "(sets you back)"] },
  gamemode: { icon: "minecraft:grass_block", name: "Gamemode", desc: ["Non-staff in creative or spectator"] },
  nameSpoof: { icon: "minecraft:name_tag", name: "Name Spoof", desc: ["Fake or invalid names (Toolbox", "spoof, duplicates), on join"] },
  nuker: { icon: "minecraft:diamond_pickaxe", name: "Nuker", desc: ["Breaking lots of blocks fast,", "or blocks you aren't looking at"] },
  fastBreak: { icon: "minecraft:golden_pickaxe", name: "Fast Break", desc: ["Mining a block instantly", "(instant break hacks)"] },
  place: { icon: "minecraft:scaffolding", name: "Placing", desc: ["Banned blocks, and scaffold: placing", "without looking or too fast"] },
  reach: { icon: "minecraft:spyglass", name: "Reach", desc: ["Hitting or breaking from too far"] },
  combat: { icon: "minecraft:diamond_sword", name: "Combat", desc: ["Killaura (hits behind you, many", "targets) and autoclicker (CPS)"] },
  chestSteal: { icon: "minecraft:chest", name: "Chest Stealer", desc: ["Chest aura and taking items", "too fast"] },
  chatFilter: { icon: "minecraft:writable_book", name: "Chat Filter", desc: ["Blocks bad words in many languages,", "even spelled around (f*ck, sh1t)", "Your own words: Nerd Settings → Chat filter"] },
  spam: { icon: "minecraft:bell", name: "Anti-Spam", desc: ["Too many messages too fast,", "or the same message again and again"] },
};
/**
 * The checks grouped into categories, so the chest GUI doesn't fill up
 * (each category page has room for 7). Rubedo Settings → Auto Mod uses the
 * same groups as headings. A module in no category goes under "Other checks".
 */
export const MODULE_CATEGORIES = [
  { id: "movement", name: "Movement checks", icon: "minecraft:feather", modules: ["fly", "speed", "phase", "jesus", "vehicle", "rubberBand"] },
  { id: "combat", name: "Combat checks", icon: "minecraft:diamond_sword", modules: ["reach", "combat"] },
  { id: "blocks", name: "Block checks", icon: "minecraft:diamond_pickaxe", modules: ["nuker", "fastBreak", "place", "chestSteal"] },
  { id: "items", name: "Item and player checks", icon: "minecraft:command_block", modules: ["cbe", "crasher", "gamemode", "nameSpoof"] },
  { id: "chat", name: "Chat checks", icon: "minecraft:writable_book", modules: ["chatFilter", "spam"] },
];
/** Categories with their modules (only ones that exist), plus "Other checks" for any left over */
export function moduleCategories() {
  const all = Object.keys(MODULES);
  const cats = MODULE_CATEGORIES.map((c) => ({ ...c, modules: c.modules.filter((m) => all.includes(m)) }));
  const rest = all.filter((m) => !cats.some((c) => c.modules.includes(m)));
  if (rest.length) cats.push({ id: "other", name: "Other checks", icon: "minecraft:paper", modules: rest });
  return cats;
}
/** Where the categories sit on the Anti-Cheat Settings page */
const CATEGORY_SLOTS = [20, 21, 22, 23, 24, 30, 32, 33];
/** The Utility tools button on the categories page */
const UTILITY_SLOT = 31;
/** The Punishments switch on the categories page (right under Utility tools) */
const PUNISH_SLOT = 40;
/** module icon rows (1 and 3) with their toggles right below (rows 2 and 4) */
const SETTING_SLOTS = [10, 11, 12, 13, 14, 15, 16, 28, 29, 30, 31, 32, 33, 34];

/** @param {string} name */
function actionText(name) {
  const m = moduleConfig(name);
  if (!m.action || m.action === "none") return m.vl === undefined ? "§7Action: block / remove" : "§7Action: flag only (alerts staff)";
  const what = m.action === "ban" ? (m.banMinutes ? `ban for ${formatMs(m.banMinutes * 60000)}` : "ban forever") : m.action === "mute" ? (name === "spam" ? `mute, longer each time (${spamStepsText()})` : `mute for ${m.muteMinutes ?? 5} min`) : m.action;
  return `§7Action: §c${what}§7 at ${m.vl} violations`;
}

/**
 * How bad the punishment is, for the pane colour.
 * @param {string} name @returns {keyof typeof GUI_ACTION_COLORS}
 */
export function actionLevel(name) {
  const a = moduleConfig(name).action;
  if (a === "mute") return "chat";
  return a === "ban" ? "ban" : a === "kick" ? "kick" : "none";
}
const LEVELS = {
  none: { label: "§fNo punishment", text: "§7The cheat is blocked or removed,", text2: "§7the player isn't punished." },
  chat: { label: "§eMute", text: "§7The message is blocked, then", text2: "§7they're muted for a while." },
  kick: { label: "§cKick", text: "§7Kicked when they reach the limit.", text2: "§7They can rejoin." },
  ban: { label: "§8§lBan", text: "§7Banned: the most serious.", text2: "§7Only for clear cheats." },
};

/** The Anti-Cheat Settings page: one icon per category. @param {Player} viewer @returns {Page} */
function settingsPage(viewer) {
  /** @type {(Slot | undefined)[]} */
  const slots = new Array(SIZE).fill(undefined);
  for (let i = 0; i < SIZE; i++) slots[i] = { name: "§r", icon: GLASS() };
  moduleCategories().forEach((cat, i) => {
    const at = CATEGORY_SLOTS[i];
    if (at === undefined) return;
    const on = cat.modules.filter((m) => moduleOn(/** @type {any} */ (m))).length;
    const lines = cat.modules.map((m) => {
      const n = /** @type {any} */ (MODULE_INFO)[m]?.name ?? m;
      const bt = BETA_CHECKS[m] === true ? " §e[BETA]" : BETA_CHECKS[m] ? ` §8(${/** @type {any} */ (BETA_CHECKS[m]).part.toLowerCase()}: §eBETA§8)` : "";
      return moduleOn(/** @type {any} */ (m)) ? `§a● ${n}${bt}` : `§c○ ${n} §7(off)${bt}`;
    });
    slots[at] = {
      name: `§b§l${cat.name} §r§7(${on}/${cat.modules.length} on)`,
      icon: icon(cat.icon),
      lore: [...lines, "", "§eClick to open"],
      enchanted: on === cat.modules.length,
      action: () => openCategory(viewer, cat.id),
    };
  });
  slots[4] = { name: "§a§lAnti-Cheat Settings", icon: icon("minecraft:comparator", "minecraft:redstone"), lore: ["§7The checks, grouped by category.", "§7Glowing = every check in it is §aON", "", "§7Click a category to turn its", "§7checks on or off.", "§7Same as -module <name> <true|false>"] };
  const tools = utilityTools();
  const toolsOn = tools.filter((t) => t.on).length;
  slots[UTILITY_SLOT] = {
    name: `§d§lUtility tools §r§7(${toolsOn}/${tools.length} on)`,
    icon: icon("minecraft:spyglass", "minecraft:compass"),
    lore: [...tools.map((t) => (t.on ? `§a● ${t.name}` : `§c○ ${t.name} §7(off)`)), "", "§eClick to open"],
    enchanted: toolsOn === tools.length,
    action: () => show(viewer, utilityPage(viewer)),
  };
  // Punishments: off = the anti-cheat only alerts (same switch as Auto Mod)
  const pun = LIVE.autoPunish;
  slots[PUNISH_SLOT] = {
    name: `§c§lPunishments ${pun ? "§r§a[ON]" : "§r§c[OFF]"}`,
    icon: icon("minecraft:iron_axe", "minecraft:iron_sword"),
    lore: [
      pun ? "§a§l● ON §r§7(glowing): cheaters are kicked," : "§c§l○ OFF §r§7: alerts only. Nobody is kicked,",
      pun ? "§7banned or muted (Auto Mod)" : "§7banned or muted automatically",
      "§7Flags, setbacks and blocked hacks", "§7always happen.", "",
      isAdmin(viewer) ? (pun ? "§eClick to turn §cOFF" : "§eClick to turn §aON") : "§8Only Admins can change this",
    ],
    enchanted: pun,
    action: () => {
      if (!isAdmin(viewer)) return;
      const now = !LIVE.autoPunish;
      saveNerd({ "general.autoPunish": now });
      logAction(viewer.name, `Punishments ${now ? "on" : "off (alerts only)"}`);
      alertStaff(`§e${viewer.name}§7 turned anti-cheat Punishments ${now ? "§aON" : "§cOFF (alerts only)"}`);
      show(viewer, settingsPage(viewer));
    },
  };
  slots[45] = { name: "§e« Main menu", icon: icon("minecraft:arrow"), action: () => openMenu(viewer) };
  addSettingsFooter(viewer, slots);
  return { title: `${TITLE} §8- Settings`, slots };
}

/** Slow mode clock, reset and close (on the categories page). @param {Player} viewer @param {(Slot | undefined)[]} slots */
function addSettingsFooter(viewer, slots) {
  slots[47] = {
    name: "§6Reset to defaults",
    icon: icon("minecraft:compass"),
    lore: ["§7Undo every in-game change and use", "§7the defaults from config.js", "", "§eClick to reset"],
    action: () => {
      for (const name of Object.keys(MODULES)) db_settings.delete(`module.${name}`);
      db_settings.delete("slowmode");
      alertAdmins(`§e${viewer.name}§7 reset all anti-cheat checks to their defaults`);
      console.warn(`[Rubedo] ${viewer.name} reset all modules to defaults`);
      openSettings(viewer);
    },
  };
  slots[49] = { name: "§cClose", icon: icon("minecraft:barrier") };
  const slow = getSlowMode();
  const nextSlow = SLOWMODE_STEPS[(SLOWMODE_STEPS.indexOf(slow) + 1) % SLOWMODE_STEPS.length] ?? 0;
  slots[46] = {
    name: `§6§lSlow Mode: ${slow ? `§f${slow}s` : "§aOFF"}`,
    icon: icon("minecraft:clock"),
    enchanted: slow > 0,
    lore: [
      "§7How long players must wait", "§7between chat messages.", "§7OFF = no timer (spam is still caught).",
      "",
      `§7Steps: ${SLOWMODE_STEPS.map((s) => (s === slow ? `§a${s || "off"}` : `§8${s || "off"}`)).join("§7, ")}`,
      ...(BETA.chat ? [] : ["", "§eNeeds the beta build (Beta APIs)"]),
      "",
      `§eClick: ${nextSlow ? `${nextSlow}s` : "OFF"}`,
      "§7(or -slowmode <seconds>)",
    ],
    action: () => {
      setSlowMode(nextSlow);
      alertAdmins(`§e${viewer.name}§7 set slow mode to ${nextSlow ? `§f${nextSlow}s` : "§aOFF"}`);
      openSettings(viewer);
    },
  };
}

/**
 * Tools that aren't anti-cheat checks: X-ray detection (Ore Alerts) and
 * Anti-Bot. The same switches as in Rubedo Settings, so they always match.
 */
function utilityTools() {
  const ores = trackedOres().map(oreName).join(", ") || "none";
  return [
    {
      id: "ores", name: "X-ray detection (Ore Alerts)", icon: "minecraft:diamond_ore", on: oreAlertsOn(),
      desc: ["Tells staff when someone mines", "lots of rare ores (x-ray hacks).", `§7Ores: §f${ores}`, "§8Change the ores: -gui → Ore Alerts"],
      set: (/** @type {boolean} */ on) => setOreAlerts(on),
    },
    {
      id: "antiBot", name: "Anti-Bot", icon: "minecraft:iron_bars", on: !!LIVE.antiBot,
      desc: ["New players type a CAPTCHA code;", "anyone who connects but never", "spawns in (ad bots) is kicked.", "§8More: -gui → Nerd Settings → General"],
      set: (/** @type {boolean} */ on) => saveNerd({ "general.antiBot": on }),
    },
    {
      id: "antiGrief", name: "Anti-Grief", icon: "minecraft:creeper_head", on: !!ANTI_GRIEF.enabled,
      desc: ["§e[BETA] §7New, may still have bugs.", "Explosions: explode and break", "blocks switches per thing, block", "lists, explosives for Admins only.", "Regions have their own.", "§8Switches: -gui → Anti-Grief"],
      set: (/** @type {boolean} */ on) => saveNerd({ "antiGrief.enabled": on }),
    },
  ];
}

/** The Utility tools page. @param {Player} viewer @returns {Page} */
function utilityPage(viewer) {
  /** @type {(Slot | undefined)[]} */
  const slots = new Array(SIZE).fill(undefined);
  for (let i = 0; i < SIZE; i++) slots[i] = { name: "§r", icon: GLASS() };
  const admin = isAdmin(viewer);
  utilityTools().forEach((t, i) => {
    const at = [20, 22, 24][i];
    if (at === undefined) return;
    const toggle = () => {
      if (!isAdmin(viewer)) return;
      const now = !utilityTools().find((x) => x.id === t.id)?.on;
      t.set(now);
      logAction(viewer.name, `${t.name} ${now ? "on" : "off"}`);
      alertStaff(`§e${viewer.name}§7 turned ${t.name} ${now ? "§aON" : "§cOFF"}`);
      show(viewer, utilityPage(viewer));
    };
    const status = t.on ? "§a§l● ON §r§7(glowing)" : "§c§l○ OFF §r§7(not glowing)";
    const click = admin ? (t.on ? "§eClick to turn §cOFF" : "§eClick to turn §aON") : "§8Only Admins can change this";
    slots[at] = { name: `${t.on ? "§a" : "§c"}§l${t.name} ${t.on ? "§r§a[ON]" : "§r§c[OFF]"}`, icon: icon(t.icon), lore: [status, ...t.desc.map((d) => (d.startsWith("§") ? d : `§7${d}`)), "", click], enchanted: t.on, action: toggle };
    slots[at + 9] = {
      name: t.on ? `§a§lON §r§7- ${t.name}` : `§c§lOFF §r§7- ${t.name}`,
      icon: icon(t.on ? "minecraft:lime_stained_glass_pane" : "minecraft:red_stained_glass_pane"),
      lore: [click],
      action: toggle,
    };
  });
  slots[4] = { name: "§d§lUtility tools", icon: icon("minecraft:spyglass", "minecraft:compass"), lore: ["§7Tools that aren't anti-cheat checks.", "§7Glowing = §aON§7, no glow = §cOFF", "", "§7Admins click one to turn it on or off.", "§7Same switches as in Rubedo Settings."] };
  slots[45] = { name: "§e« Back to categories", icon: icon("minecraft:arrow"), action: () => openSettings(viewer) };
  slots[49] = { name: "§cClose", icon: icon("minecraft:barrier") };
  return { title: `${TITLE} §8- Utility tools`, slots };
}

/** One category's checks, with their switches. @param {Player} viewer @param {string} catId @returns {Page} */
function categoryPage(viewer, catId) {
  /** @type {(Slot | undefined)[]} */
  const slots = new Array(SIZE).fill(undefined);
  for (let i = 0; i < SIZE; i++) slots[i] = { name: "§r", icon: GLASS() };
  const cat = moduleCategories().find((c) => c.id === catId) ?? moduleCategories()[0];
  cat.modules.forEach((name, i) => {
    const at = SETTING_SLOTS[i];
    if (at === undefined) return;
    const info = /** @type {any} */ (MODULE_INFO)[name] ?? { icon: "minecraft:paper", name, desc: [] };
    const on = moduleOn(/** @type {any} */ (name));
    const needsBeta = (name === "chatFilter" || name === "spam") && !BETA.chat;
    const changed = typeof db_settings.get(`module.${name}`) === "boolean";
    const lore = [
      ...info.desc.map((/** @type {string} */ d) => `§7${d}`),
      ...(info.tip ? ["", ...info.tip] : []),
      "",
      actionText(name),
      ...(needsBeta ? ["§eNeeds the beta build (Beta APIs)"] : []),
      ...(changed ? ["§8(changed in-game)"] : []),
      "",
      on ? "§eClick to turn §cOFF" : "§eClick to turn §aON",
    ];
    const toggle = () => toggleModule(viewer, name, cat.id);
    const status = on ? "§a§l● ON §r§7(glowing)" : "§c§l○ OFF §r§7(not glowing)";
    // ON = the icon glows (enchanted). OFF = no glow.
    const betaTag = BETA_CHECKS[name] === true ? " §e[BETA]" : "";
    slots[at] = { name: `${on ? "§a" : "§c"}§l${info.name}${betaTag} ${on ? "§r§a[ON]" : "§r§c[OFF]"}`, icon: icon(info.icon), lore: [status, ...lore, ...(betaNote(name).length ? ["", ...betaNote(name)] : [])], enchanted: on, action: toggle };
    if (GUI_SETTINGS_PANES === "onoff") {
      slots[at + 9] = {
        name: on ? `§a§lON §r§7- ${info.name}` : `§c§lOFF §r§7- ${info.name}`,
        icon: icon(on ? "minecraft:lime_stained_glass_pane" : "minecraft:red_stained_glass_pane"),
        lore: [on ? "§eClick to turn §cOFF" : "§eClick to turn §aON"],
        action: toggle,
      };
    } else {
      const lvl = actionLevel(name);
      slots[at + 9] = {
        name: `${LEVELS[lvl].label} §r§7- ${info.name} ${on ? "§a[ON]" : "§c[OFF]"}`,
        icon: icon(GUI_ACTION_COLORS[lvl], "minecraft:glass_pane"),
        lore: [LEVELS[lvl].text, LEVELS[lvl].text2, actionText(name), "§8Change it: -gui → Auto Mod", "", status, on ? "§eClick to turn §cOFF" : "§eClick to turn §aON"],
        action: toggle,
      };
    }
  });
  slots[4] = { name: `§a§l${cat.name}`, icon: icon(cat.icon), lore: ["§7Glowing icon = check is §aON", "§7No glow = check is §cOFF", "", "§7Pane colour = punishment:", "§fwhite §7none, §eyellow §7chat,", "§cred §7kick, §8black §7ban", "", "§7Click a check or its pane", "§7to turn it on or off.", "§7Same as -module <name> <true|false>"] };
  slots[45] = { name: "§e« Back to categories", icon: icon("minecraft:arrow"), action: () => openSettings(viewer) };
  slots[49] = { name: "§cClose", icon: icon("minecraft:barrier") };
  if (GUI_SETTINGS_PANES !== "onoff") {
    // Colour key, bottom right
    /** @type {(keyof typeof GUI_ACTION_COLORS)[]} */ (["none", "chat", "kick", "ban"]).forEach((lvl, i) => {
      slots[50 + i] = { name: `${LEVELS[lvl].label} §r§7= this colour`, icon: icon(GUI_ACTION_COLORS[lvl], "minecraft:glass_pane"), lore: [LEVELS[lvl].text, LEVELS[lvl].text2, "", "§7Glowing icon = check is §aON", "§7No glow = check is §cOFF"] };
    });
  }
  return { title: `${TITLE} §8- ${cat.name}`, slots };
}

/** @param {Player} viewer @param {string} catId */
function openCategory(viewer, catId) {
  show(viewer, categoryPage(viewer, catId));
}

/** @param {Player} viewer @param {string} name @param {string} catId */
function toggleModule(viewer, name, catId) {
  if (!isStaff(viewer)) return;
  const on = !moduleOn(/** @type {any} */ (name));
  db_settings.set(`module.${name}`, on);
  logAction(viewer.name, `Auto Mod: ${name} ${on ? "on" : "off"}`);
  alertAdmins(`§e${viewer.name}§7 turned ${MODULE_INFO[/** @type {keyof typeof MODULE_INFO} */ (name)]?.name ?? name} ${on ? "§aON" : "§cOFF"}`);
  console.warn(`[Rubedo] ${viewer.name} turned module ${name} ${on ? "on" : "off"}`);
  openCategory(viewer, catId);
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
  if (LIVE.guiMoveItems === "off") return false;
  // Admins' items are never touched, not even by other admins
  if (isAdmin(target)) return false;
  if (LIVE.guiMoveItems === "admin") return isAdmin(viewer);
  // staff mode: other staff/admins/operators are protected unless you're an admin
  return isStaff(viewer) && (!isTrusted(target) || isAdmin(viewer));
}

/**
 * Would the anti-cheat destroy this item in the target's inventory? Staff and
 * operators aren't checked, so anything is fine for them.
 * @param {Player} target @param {ItemStack} item @returns {string | undefined} why
 */
function destroyedFor(target, item) {
  if (isTrusted(target)) return undefined;
  return illegalReason(item);
}
/** Lore for an item that can't be given. @param {Player} target @param {string} why */
const illegalLore = (target, why) => ["", "§c⚠ Illegal item: " + why, `§cIt would be destroyed in ${target.name}'s`, "§cinventory, so it can't be given."];

/** A short fingerprint so we only move the item the viewer actually saw. @param {ItemStack | undefined} item */
function sig(item) {
  return item ? `${item.typeId}|${item.amount}|${item.nameTag ?? ""}` : "";
}
/** @param {ItemStack} item */
function describe(item) {
  return `${item.amount}x ${item.nameTag ?? item.typeId.replace(/^.*:/, "")}`;
}

/** @typedef {{ kind: "inv", index: number } | { kind: "ender", index: number } | { kind: "equip", slot: EquipmentSlot }} SlotRef */

/** The player's ender chest (only reachable while they're online). @param {Player} p */
function enderOf(p) {
  try {
    return p.getComponent("minecraft:ender_inventory")?.container;
  } catch {
    return undefined;
  }
}

/** @param {Player} p @param {SlotRef} ref */
function readSlot(p, ref) {
  try {
    if (ref.kind === "inv") return p.getComponent("minecraft:inventory")?.container?.getItem(ref.index);
    if (ref.kind === "ender") return enderOf(p)?.getItem(ref.index);
    return p.getComponent("minecraft:equippable")?.getEquipment(ref.slot);
  } catch {
    return undefined;
  }
}
/** @param {Player} p @param {SlotRef} ref @param {ItemStack | undefined} item */
function writeSlot(p, ref, item) {
  if (ref.kind === "inv") p.getComponent("minecraft:inventory")?.container?.setItem(ref.index, item);
  else if (ref.kind === "ender") enderOf(p)?.setItem(ref.index, item);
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
  // Hacked or banned items are destroyed, never handed to staff
  const bad = illegalReason(item);
  if (bad) {
    writeSlot(from, ref, undefined);
    return `§6Destroyed a hacked/banned item (${bad}) instead of taking it`;
  }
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
  if (!target) {
    viewer.sendMessage(`${PREFIX} §cThat player went offline`);
    return openPlayers(viewer);
  }
  const ender = ref.kind === "ender";
  const back = () => (ender ? openEnder(viewer, playerId) : openInventory(viewer, playerId));
  if (!canMoveItems(viewer, target)) {
    viewer.sendMessage(`${PREFIX} §cYou can't take items from ${target.name}`);
    return back();
  }
  const res = moveItem(target, ref, viewer, expected);
  const from = ender ? `${target.name}'s ender chest` : target.name;
  viewer.sendMessage(`${PREFIX} ${res.startsWith("§a") ? `§aTook ${res.slice(2)} from ${from}` : res}`);
  if (res.startsWith("§a")) console.warn(`[Rubedo] ${viewer.name} took ${res.slice(2).replace(/§./g, "")} from ${from}`);
  if (res.startsWith("§6")) console.warn(`[Rubedo] ${viewer.name} destroyed ${res.replace(/§./g, "")} from ${from}`);
  back();
}

/** Same kind of item that can stack (same type, name, enchants...). @param {ItemStack} a @param {ItemStack} b */
function stackable(a, b) {
  try {
    return a.isStackableWith(b);
  } catch {
    return sig(a).split("|")[0] === sig(b).split("|")[0] && (a.nameTag ?? "") === (b.nameTag ?? "");
  }
}

/**
 * Put one of the viewer's items into a chosen slot of the target's inventory
 * (main inventory or hotbar only: slots 0-35, never armor or offhand).
 * The slot must be empty, or hold the same item with room to stack.
 * @param {Player} viewer @param {string} playerId
 * @param {number} myIndex the viewer's slot @param {string} mySig what the viewer saw there
 * @param {number} slot the target's slot @param {string} slotSig what the viewer saw in the target slot ("" = empty)
 */
function placeItem(viewer, playerId, myIndex, mySig, slot, slotSig, into = "inv") {
  const target = world.getPlayers().find((p) => p.id === playerId);
  if (!target) {
    viewer.sendMessage(`${PREFIX} §cThat player went offline`);
    return openPlayers(viewer);
  }
  const ender = into === "ender";
  const back = () => (ender ? openEnder(viewer, playerId) : openInventory(viewer, playerId));
  if (!canMoveItems(viewer, target)) {
    viewer.sendMessage(`${PREFIX} §cYou can't give items to ${target.name}`);
    return back();
  }
  if (!Number.isInteger(slot) || slot < 0 || slot > (ender ? 26 : 35)) return back(); // never armor/offhand
  const mine = viewer.getComponent("minecraft:inventory")?.container;
  const theirs = ender ? enderOf(target) : target.getComponent("minecraft:inventory")?.container;
  if (!mine || !theirs || slot >= theirs.size) return back();
  const item = mine.getItem(myIndex);
  const there = theirs.getItem(slot);
  if (!item || sig(item) !== mySig || sig(there) !== slotSig || item.typeId === GUI_ITEM) {
    viewer.sendMessage(`${PREFIX} §cSomething changed since you opened the GUI. Refreshed.`);
    return back();
  }
  const illegal = destroyedFor(target, item);
  if (illegal) {
    viewer.sendMessage(`${PREFIX} §cNot given: that item is illegal (${illegal}). The anti-cheat would destroy it in ${target.name}'s ${ender ? "ender chest" : "inventory"}. You keep it.`);
    return back();
  }
  const where = ender ? `ender chest slot ${slot + 1}` : slot < 9 ? `hotbar slot ${slot + 1}` : `inventory slot ${slot - 8}`;
  let moved;
  if (!there) {
    theirs.setItem(slot, item);
    mine.setItem(myIndex, undefined);
    moved = item.amount;
  } else {
    if (!stackable(there, item)) {
      viewer.sendMessage(`${PREFIX} §cThat slot has a different item. Take it out first.`);
      return back();
    }
    const room = there.maxAmount - there.amount;
    if (room <= 0) {
      viewer.sendMessage(`${PREFIX} §cThat stack is full`);
      return back();
    }
    moved = Math.min(room, item.amount);
    const grown = there.clone();
    grown.amount = there.amount + moved;
    theirs.setItem(slot, grown);
    if (moved === item.amount) mine.setItem(myIndex, undefined);
    else {
      const rest = item.clone();
      rest.amount = item.amount - moved;
      mine.setItem(myIndex, rest);
    }
  }
  const what = `${moved}x ${item.nameTag ?? item.typeId.replace(/^.*:/, "")}`;
  viewer.sendMessage(`${PREFIX} §aPut ${what} in ${target.name}'s ${where}`);
  console.warn(`[Rubedo] ${viewer.name} put ${what.replace(/§./g, "")} in ${target.name}'s ${where}`);
  back();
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
    ...(canMove
      ? ["", "§eClick an item to take it", "§eClick an empty slot to put an item there", "§eChest button: pick one of your items,", "§e  then the slot it goes in", "§7Armor and offhand can only be taken from"]
      : ["", "§7View only"]),
  ],
});

/**
 * Put a player's inventory into rows 1-4 (main inventory rows 1-3, hotbar row 4).
 * Empty slots are coloured by section.
 * @param {(Slot | undefined)[]} slots @param {Player} p
 * @param {(index: number, item: ItemStack) => Slot} make
 * @param {(index: number) => Slot | undefined} [makeEmpty]
 */
function fillInventory(slots, p, make, makeEmpty) {
  const inv = p.getComponent("minecraft:inventory")?.container;
  for (let i = 0; i < 36; i++) {
    const at = i < 9 ? 27 + i : i - 9; // hotbar -> row 4, main -> rows 1-3
    let item;
    try {
      item = inv && i < inv.size ? inv.getItem(i) : undefined;
    } catch {}
    slots[at] = item ? make(i, item) : (makeEmpty?.(i) ?? emptySlot(i < 9 ? "hotbar" : "inventory"));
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

  fillInventory(
    slots,
    target,
    (index, item) => {
      const s = itemSlot(item);
      const expected = sig(item);
      return { ...s, lore: [...(s.lore ?? []), ...hint], action: canMove ? () => takeItem(viewer, playerId, { kind: "inv", index }, expected) : undefined };
    },
    (index) => {
      if (!canMove) return undefined;
      const e = emptySlot(index < 9 ? "hotbar" : "inventory");
      return { ...e, lore: ["§eClick to put one of your items here"], action: () => openPickItem(viewer, playerId, index) };
    },
  );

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
  const enderCount = (() => {
    const c = enderOf(target);
    let n = 0;
    for (let i = 0; c && i < c.size; i++) if (c.getItem(i)) n++;
    return n;
  })();
  slots[52] = {
    name: `§eView §f${target.name} §eEnder Chest`,
    icon: icon("minecraft:ender_chest", "minecraft:chest"),
    lore: [`§7${enderCount}/27 slots used`, canMove ? "§7Take and put items back" : "§7View only", "§7Items move exactly as they are", "§7(hacked items are destroyed)", "§7Only while they're online", "", "§eClick to open"],
    action: () => openEnder(viewer, playerId),
  };
  if (viewer.id !== target.id && canPunish(asOrigin(viewer), target)) {
    slots[50] = { name: `§c§lBan ${target.name}`, icon: icon("minecraft:netherite_sword", "minecraft:iron_sword"), lore: ["§7Pick a reason and how long"], action: () => openBanReason(viewer, playerId) };
    slots[51] = { name: `§6§lKick ${target.name}`, icon: icon("minecraft:leather_boots", "minecraft:iron_boots"), lore: ["§7Pick a reason, they can rejoin"], action: () => openKickReason(viewer, playerId) };
  }
  const ui = uiReturn.get(viewer.id);
  slots[45] = ui
    ? { name: "§e« Back to Rubedo Settings", icon: icon("minecraft:arrow"), lore: [`§7Back to ${target.name}'s page in the menu`], action: () => (uiReturn.delete(viewer.id), ui()) }
    : { name: "§e« Back to players", icon: icon("minecraft:arrow"), action: () => openPlayers(viewer) };
  slots[46] = HELP(canMove);
  if (canMove) {
    slots[47] = { name: `§bGive items to ${target.name}`, lore: ["§7Pick one of your items, then the", "§7slot in their inventory it goes in"], icon: icon("minecraft:chest"), action: () => openGive(viewer, playerId) };
  } else {
    slots[47] = { name: "§7View only", lore: [viewer.id === target.id ? "§7This is you" : LIVE.guiMoveItems === "off" ? "§7Item moving is off (GUI_MOVE_ITEMS)" : isAdmin(target) ? "§7Admins' items can't be moved" : "§7Only admins can move this player's items"], icon: GLASS() };
  }
  slots[48] = { name: "§aRefresh", icon: icon("minecraft:clock"), action: () => openInventory(viewer, playerId) };
  slots[49] = playerHead(target, ["", `§7Viewing ${target.name}'s inventory`]);
  slots[53] = { name: "§cClose", icon: icon("minecraft:barrier") };
  return { title: `§8${target.name}`, slots };
}

/**
 * The viewer's own inventory, to choose an item to give.
 * slot === undefined: next you choose the slot (chest button).
 * slot = 0-35: it goes straight into that slot (clicked an empty slot).
 * @param {Player} viewer @param {string} playerId @param {number} [slot] @returns {Page | undefined}
 */
function givePage(viewer, playerId, slot) {
  const target = world.getPlayers().find((p) => p.id === playerId);
  if (!target) return undefined;
  const where = slot === undefined ? "" : slot < 9 ? ` §7→ hotbar slot ${slot + 1}` : ` §7→ inventory slot ${slot - 8}`;
  /** @type {(Slot | undefined)[]} */
  const slots = new Array(SIZE).fill(undefined);
  fillInventory(slots, viewer, (index, item) => {
    const s = itemSlot(item);
    if (item.typeId === GUI_ITEM) return { ...s, lore: ["§7(the GUI item can't be given)"] };
    const why = destroyedFor(target, item);
    if (why) return { ...s, lore: [...(s.lore ?? []), ...illegalLore(target, why)] };
    const mySig = sig(item);
    if (slot === undefined) {
      return { ...s, lore: [...(s.lore ?? []), "", `§eClick, then choose the slot in`, `§e${target.name}'s inventory`], action: () => openPickSlot(viewer, playerId, index, mySig) };
    }
    return { ...s, lore: [...(s.lore ?? []), "", `§eClick to put it in ${target.name}'s`, `§e${where.replace(/§7→ /, "").trim()}`], action: () => placeItem(viewer, playerId, index, mySig, slot, "") };
  });
  for (let s = 36; s < 45; s++) slots[s] = SPACER();
  slots[43] = MARKERS.inventory();
  slots[44] = MARKERS.hotbar();
  slots[40] = { name: `§bYour inventory §7→ §e${target.name}${where}`, lore: ["§7Click one of your items"], icon: icon("minecraft:chest") };
  for (const s of [46, 47, 48, 50, 51, 52]) slots[s] = { name: "§r", icon: GLASS() };
  slots[45] = { name: `§e« Back to ${target.name}'s inventory`, icon: icon("minecraft:arrow"), action: () => openInventory(viewer, playerId) };
  slots[49] = playerHead(target, ["", `§7Giving items to ${target.name}`]);
  slots[53] = { name: "§cClose", icon: icon("minecraft:barrier") };
  return { title: `§8Your items`, slots };
}

/**
 * The target's inventory, to choose which slot the viewer's item goes in.
 * Only main inventory + hotbar; armor and offhand aren't offered.
 * @param {Player} viewer @param {string} playerId @param {number} myIndex @param {string} mySig @returns {Page | undefined}
 */
function pickSlotPage(viewer, playerId, myIndex, mySig) {
  const target = world.getPlayers().find((p) => p.id === playerId);
  const mine = viewer.getComponent("minecraft:inventory")?.container?.getItem(myIndex);
  if (!target || !mine) return undefined;
  const name = mine.nameTag ?? mine.typeId.replace(/^.*:/, "").replace(/_/g, " ");
  /** @type {(Slot | undefined)[]} */
  const slots = new Array(SIZE).fill(undefined);
  fillInventory(
    slots,
    target,
    (index, item) => {
      const s = itemSlot(item);
      const slotSig = sig(item);
      if (stackable(item, mine) && item.amount < item.maxAmount) {
        return { ...s, lore: [...(s.lore ?? []), "", `§eClick to add your ${name} to this stack`], action: () => placeItem(viewer, playerId, myIndex, mySig, index, slotSig) };
      }
      return { ...s, lore: [...(s.lore ?? []), "", "§7Slot taken"] };
    },
    (index) => {
      const e = emptySlot(index < 9 ? "hotbar" : "inventory");
      return { ...e, lore: [`§eClick to put your ${name} here`], action: () => placeItem(viewer, playerId, myIndex, mySig, index, "") };
    },
  );
  for (let s = 36; s < 45; s++) slots[s] = SPACER();
  slots[43] = MARKERS.inventory();
  slots[44] = MARKERS.hotbar();
  slots[40] = { ...itemSlot(mine), name: `§bPlacing: §f${name}`, lore: ["§7Click a slot in their inventory", "§7or hotbar. Armor and offhand", "§7can't be filled from here."] };
  for (const s of [46, 47, 48, 50, 51, 52]) slots[s] = { name: "§r", icon: GLASS() };
  slots[45] = { name: "§e« Choose a different item", icon: icon("minecraft:arrow"), action: () => openGive(viewer, playerId) };
  slots[49] = playerHead(target, ["", `§7Choosing a slot in ${target.name}'s inventory`]);
  slots[53] = { name: "§cClose", icon: icon("minecraft:barrier") };
  return { title: `§8Pick a slot: ${target.name}`, slots };
}

// ── Ender chest ──────────────────────────────────────────────────────

/** An empty ender chest slot. @returns {Slot} */
const emptyEnder = (/** @type {string[]} */ lore = []) => ({ name: "§5(empty ender chest slot)", icon: icon("minecraft:purple_stained_glass_pane", "minecraft:glass_pane"), lore });

/**
 * A player's ender chest, rows 1-3 like a real ender chest. Only while
 * they're online: the game only loads it for online players.
 * @param {Player} viewer @param {string} playerId @returns {Page | undefined}
 */
function enderPage(viewer, playerId) {
  const target = world.getPlayers().find((p) => p.id === playerId);
  const chest = target && enderOf(target);
  if (!target || !chest) return undefined;
  const canMove = canMoveItems(viewer, target);
  /** @type {(Slot | undefined)[]} */
  const slots = new Array(SIZE).fill(undefined);
  for (let i = 0; i < 27; i++) {
    const item = chest.getItem(i);
    if (item) {
      const s = itemSlot(item);
      const expected = sig(item);
      slots[i] = { ...s, lore: [...(s.lore ?? []), ...(canMove ? ["", "§eClick to take into your inventory"] : [])], action: canMove ? () => takeItem(viewer, playerId, { kind: "ender", index: i }, expected) : undefined };
    } else {
      slots[i] = canMove ? { ...emptyEnder(["§eClick to put one of your items here"]), action: () => openEnderGive(viewer, playerId, i) } : emptyEnder();
    }
  }
  for (let i = 27; i < 45; i++) slots[i] = SPACER();
  slots[40] = {
    name: `§5§l${target.name}'s Ender Chest`,
    icon: icon("minecraft:ender_chest", "minecraft:chest"),
    lore: ["§7The 27 slots above are exactly", "§7what they see in any ender chest.", "", ...(canMove ? ["§eClick an item to take it,", "§eor an empty slot to put one in."] : ["§7View only"])],
  };
  for (const s of [46, 47, 50, 51, 52]) slots[s] = { name: "§r", icon: GLASS() };
  const ui = enderUiReturn.get(viewer.id);
  slots[45] = ui
    ? { name: "§e« Back to Rubedo Settings", icon: icon("minecraft:arrow"), lore: [`§7Back to ${target.name}'s page in the menu`], action: () => (enderUiReturn.delete(viewer.id), ui()) }
    : { name: `§e« Back to ${target.name}'s inventory`, icon: icon("minecraft:arrow"), action: () => openInventory(viewer, playerId) };
  slots[48] = { name: "§aRefresh", icon: icon("minecraft:clock"), action: () => openEnder(viewer, playerId) };
  slots[49] = playerHead(target, ["", `§7Viewing ${target.name}'s ender chest`]);
  if (target.id !== viewer.id && !whitelistBlocked(viewer, target)) {
    slots[50] = {
      name: "§4§lWipe ender chest",
      icon: icon("minecraft:lava_bucket", "minecraft:fire_charge"),
      lore: [`§7Deletes everything in ${target.name}'s`, "§7ender chest. It can't be undone.", "", "§7Admins and up. Asks first.", "", "§cClick to wipe"],
      action: () => show(viewer, wipeConfirmPage(viewer, playerId)),
    };
  }
  slots[53] = { name: "§cClose", icon: icon("minecraft:barrier") };
  return { title: `§5Ender Chest §8- ${target.name}`, slots };
}

/** "Are you sure?" before wiping an ender chest. @param {Player} viewer @param {string} playerId @returns {Page} */
function wipeConfirmPage(viewer, playerId) {
  const target = world.getPlayers().find((p) => p.id === playerId);
  const name = target?.name ?? "?";
  const chest = target && enderOf(target);
  let n = 0;
  if (chest) for (let i = 0; i < chest.size; i++) if (chest.getItem(i)) n++;
  const slots = framed(viewer, undefined, () => openEnder(viewer, playerId));
  slots[4] = { name: `§5${name}'s Ender Chest`, icon: icon("minecraft:ender_chest", "minecraft:chest"), lore: [`§7${n} stack${n === 1 ? "" : "s"} inside`] };
  slots[20] = {
    name: `§4§lYES, wipe it`,
    icon: icon("minecraft:lime_concrete", "minecraft:emerald"),
    lore: [`§cDeletes all ${n} stack${n === 1 ? "" : "s"} for good.`, "§7This can't be undone."],
    action: () => {
      const t = world.getPlayers().find((p) => p.id === playerId);
      const why = t ? whitelistBlocked(viewer, t) : "That player left";
      if (why || !t) viewer.sendMessage(`${PREFIX} §c${why}`);
      else {
        const done = wipeEnderChest(t, viewer.name);
        viewer.sendMessage(`${PREFIX} ${done < 0 ? "§cCouldn't read their ender chest" : `§aWiped ${t.name}'s ender chest (${done} stack${done === 1 ? "" : "s"})`}`);
      }
      openEnder(viewer, playerId);
    },
  };
  slots[24] = { name: "§c§lCancel", icon: icon("minecraft:red_concrete", "minecraft:redstone_block"), lore: ["§7Keep their items"], action: () => openEnder(viewer, playerId) };
  return { title: `§8Wipe ${name}'s ender chest?`, slots };
}

/** Your inventory: pick the item to put in their ender chest slot. @param {Player} viewer @param {string} playerId @param {number} slot */
function enderGivePage(viewer, playerId, slot) {
  const target = world.getPlayers().find((p) => p.id === playerId);
  if (!target || !enderOf(target)) return undefined;
  /** @type {(Slot | undefined)[]} */
  const slots = new Array(SIZE).fill(undefined);
  fillInventory(slots, viewer, (index, item) => {
    const s = itemSlot(item);
    if (item.typeId === GUI_ITEM) return { ...s, lore: ["§7(the GUI item can't be given)"] };
    const why = destroyedFor(target, item);
    if (why) return { ...s, lore: [...(s.lore ?? []), ...illegalLore(target, why)] };
    const mySig = sig(item);
    return { ...s, lore: [...(s.lore ?? []), "", `§eClick to put it in ${target.name}'s`, `§eender chest slot ${slot + 1}`], action: () => placeItem(viewer, playerId, index, mySig, slot, "", "ender") };
  });
  for (let s = 36; s < 45; s++) slots[s] = SPACER();
  slots[43] = MARKERS.inventory();
  slots[44] = MARKERS.hotbar();
  slots[40] = { name: `§bYour inventory §7→ §5${target.name}'s ender chest §7slot ${slot + 1}`, lore: ["§7Click one of your items"], icon: icon("minecraft:ender_chest", "minecraft:chest") };
  for (const s of [46, 47, 48, 50, 51, 52]) slots[s] = { name: "§r", icon: GLASS() };
  slots[45] = { name: "§e« Back to the ender chest", icon: icon("minecraft:arrow"), action: () => openEnder(viewer, playerId) };
  slots[49] = playerHead(target, ["", `§7Putting an item in ${target.name}'s ender chest`]);
  slots[53] = { name: "§cClose", icon: icon("minecraft:barrier") };
  return { title: "§8Your items", slots };
}

/** @param {Player} viewer @param {string} playerId */
export function openEnder(viewer, playerId) {
  const page = enderPage(viewer, playerId);
  if (page) return show(viewer, page);
  viewer.sendMessage(`${PREFIX} §cThat player is offline. Ender chests can only be opened while they're online.`);
  openPlayers(viewer);
}
/** @param {Player} viewer @param {string} playerId @param {number} slot */
function openEnderGive(viewer, playerId, slot) {
  const page = enderGivePage(viewer, playerId, slot);
  if (page) return show(viewer, page);
  viewer.sendMessage(`${PREFIX} §cThat player went offline`);
  openPlayers(viewer);
}

// ── Showing pages ────────────────────────────────────────────────────

/** Players with a GUI open (or opening), so it isn't opened twice at once */
// ── Quick ban / kick ─────────────────────────────────────────────────

/** A command origin for the viewer, for permission checks. @param {Player} p */
function asOrigin(p) {
  return /** @type {import("@minecraft/server").CustomCommandOrigin} */ ({ sourceType: CustomCommandSource.Entity, sourceEntity: p, initiator: p });
}

const REASONS = [
  { slot: 20, reason: "Hacking", icon: ["minecraft:diamond_sword", "minecraft:iron_sword"], desc: "Fly, speed, reach, killaura..." },
  { slot: 21, reason: "Griefing", icon: ["minecraft:tnt"], desc: "Breaking or stealing builds" },
  { slot: 22, reason: "Spamming", icon: ["minecraft:paper"], desc: "Flooding chat" },
  { slot: 23, reason: "Toxic behaviour", icon: ["minecraft:poisonous_potato", "minecraft:rotten_flesh"], desc: "Harassment, slurs" },
  { slot: 24, reason: "Exploiting", icon: ["minecraft:chest"], desc: "Duping, bug abuse" },
];
const DURATIONS = [
  { slot: 20, label: "1 hour", ms: 36e5, icon: "minecraft:clock" },
  { slot: 21, label: "1 day", ms: 864e5, icon: "minecraft:sunflower" },
  { slot: 22, label: "7 days", ms: 6048e5, icon: "minecraft:compass" },
  { slot: 23, label: "30 days", ms: 2592e6, icon: "minecraft:recovery_compass" },
  { slot: 24, label: "Forever", ms: null, icon: "minecraft:bedrock" },
];

/** Frame shared by the ban/kick/lockdown pages. @param {Player} viewer @param {Player | undefined} target */
function framed(viewer, target, back) {
  /** @type {(Slot | undefined)[]} */
  const slots = new Array(SIZE).fill(undefined);
  for (let i = 0; i < SIZE; i++) slots[i] = { name: "§r", icon: GLASS() };
  if (target) slots[4] = playerHead(target, []);
  slots[45] = { name: "§e« Back", icon: icon("minecraft:arrow"), action: back };
  slots[49] = { name: "§cClose", icon: icon("minecraft:barrier") };
  return slots;
}

/** Look up the target again and re-check permission (they may have been opped meanwhile). @param {Player} viewer @param {string} playerId */
function punishTarget(viewer, playerId) {
  const target = world.getPlayers().find((p) => p.id === playerId);
  if (!target) {
    viewer.sendMessage(`${PREFIX} §cThat player left`);
    return undefined;
  }
  if (target.id === viewer.id || !canPunish(asOrigin(viewer), target)) {
    viewer.sendMessage(`${PREFIX} §c${target.name} is staff/operator: only Rubedo admins can do that`);
    return undefined;
  }
  return target;
}

/** Step 1: why. @param {Player} viewer @param {string} playerId @param {"ban" | "kick"} kind */
function reasonPage(viewer, playerId, kind) {
  const target = world.getPlayers().find((p) => p.id === playerId);
  if (!target) return undefined;
  const slots = framed(viewer, target, () => (kind === "ban" ? openPlayers(viewer, 0, "ban") : openInventory(viewer, playerId)));
  for (const r of REASONS) {
    slots[r.slot] = {
      name: `§e${r.reason}`,
      icon: icon(...r.icon),
      lore: [`§7${r.desc}`, "", kind === "ban" ? "§eClick, then pick how long" : `§6Click to kick ${target.name}`],
      action: kind === "ban" ? () => openBanTime(viewer, playerId, r.reason) : () => doKick(viewer, playerId, r.reason),
    };
  }
  slots[31] = { name: "§7Pick a reason", icon: icon("minecraft:book"), lore: [kind === "ban" ? "§7Step 1 of 2" : "§7They can rejoin after a kick", "§7Custom reason? Use the command:", kind === "ban" ? `§f-ban "${target.name}" 7 days <reason>` : `§f-kick "${target.name}" <reason>`] };
  return { title: `§8${kind === "ban" ? "Ban" : "Kick"} ${target.name}`, slots };
}

/** Step 2: how long. @param {Player} viewer @param {string} playerId @param {string} reason */
function banTimePage(viewer, playerId, reason) {
  const target = world.getPlayers().find((p) => p.id === playerId);
  if (!target) return undefined;
  const slots = framed(viewer, target, () => openBanReason(viewer, playerId));
  for (const d of DURATIONS) {
    slots[d.slot] = {
      name: `§c${d.label}`,
      icon: icon(d.icon, "minecraft:clock"),
      lore: [`§7Reason: §f${reason}`, "", `§cClick to ban ${target.name}`],
      action: () => doBan(viewer, playerId, reason, d.ms),
    };
  }
  slots[31] = { name: "§7How long?", icon: icon("minecraft:book"), lore: ["§7Step 2 of 2", "§7Unban any time: §f-unban <name>"] };
  return { title: `§8Ban ${target.name}: ${reason}`, slots };
}

/** @param {Player} viewer @param {string} playerId @param {string} reason @param {number | null} ms */
function doBan(viewer, playerId, reason, ms) {
  const target = punishTarget(viewer, playerId);
  if (!target) return;
  const name = target.name;
  ban(target, ms, reason, viewer.name);
  alertStaff(`§e${viewer.name} §cbanned §e${name}§c for ${formatMs(ms)}. Reason: "${reason}"`);
  console.warn(`[Rubedo] ${viewer.name} banned ${name} (GUI) for ${formatMs(ms)}: ${reason}`);
  openPlayers(viewer, 0, "ban");
}

/** @param {Player} viewer @param {string} playerId @param {string} reason */
function doKick(viewer, playerId, reason) {
  const target = punishTarget(viewer, playerId);
  if (!target) return;
  const name = target.name;
  addPunishment(target, "kick", viewer.name, reason);
  kick(target, [`§cYou have been kicked by §f${viewer.name}`, `§7Reason: §f${reason}`], () =>
    viewer.sendMessage(`${PREFIX} §cCouldn't kick ${name} (the world host can't be kicked)`),
  );
  alertStaff(`§e${viewer.name} §6kicked §e${name}§6. Reason: "${reason}"`);
  console.warn(`[Rubedo] ${viewer.name} kicked ${name} (GUI): ${reason}`);
  system.runTimeout(() => viewer.isValid && openPlayers(viewer), 2);
}

/** @param {Player} viewer @param {string} playerId */
function openBanReason(viewer, playerId) {
  const page = reasonPage(viewer, playerId, "ban");
  if (page) return show(viewer, page);
  viewer.sendMessage(`${PREFIX} §cThat player left`);
  openPlayers(viewer, 0, "ban");
}
/** @param {Player} viewer @param {string} playerId */
function openKickReason(viewer, playerId) {
  const page = reasonPage(viewer, playerId, "kick");
  if (page) return show(viewer, page);
  viewer.sendMessage(`${PREFIX} §cThat player left`);
  openPlayers(viewer);
}
/** @param {Player} viewer @param {string} playerId @param {string} reason */
function openBanTime(viewer, playerId, reason) {
  const page = banTimePage(viewer, playerId, reason);
  if (page) return show(viewer, page);
  viewer.sendMessage(`${PREFIX} §cThat player left`);
  openPlayers(viewer, 0, "ban");
}

// ── Banned players ───────────────────────────────────────────────────

/** Bans that haven't run out, newest first. */
function activeBans() {
  return db_bans
    .values()
    .filter((b) => b && (!b.expire || b.expire > Date.now()))
    .sort((a, b) => (b.date ?? 0) - (a.date ?? 0));
}

const BANS_PER_PAGE = 36;

/** Everyone who's banned: click one to unban. @param {Player} viewer @returns {Page} */
function bannedPlayersPage(viewer, pageNo = 0) {
  /** @type {(Slot | undefined)[]} */
  const slots = new Array(SIZE).fill(undefined);
  for (let i = 36; i < SIZE; i++) slots[i] = { name: "§r", icon: GLASS() };
  const bans = activeBans();
  const pages = Math.max(1, Math.ceil(bans.length / BANS_PER_PAGE));
  const page = Math.min(pageNo, pages - 1);
  bans.slice(page * BANS_PER_PAGE, (page + 1) * BANS_PER_PAGE).forEach((b, i) => {
    slots[i] = {
      name: `§c${b.player}`,
      icon: icon("minecraft:player_head", "minecraft:skull"),
      enchanted: !b.expire,
      lore: [
        `§7Reason: §f${b.reason}`,
        `§7By: §f${b.by}`,
        `§7Banned: §f${b.date ? `${formatMs(Math.max(1000, Date.now() - b.date))} ago` : "?"}`,
        b.expire ? `§7Time left: §e${formatMs(b.expire - Date.now())}` : "§7Time left: §4Forever",
        "",
        "§aClick to unban",
      ],
      action: () => show(viewer, unbanConfirmPage(viewer, b.player, page)),
    };
  });
  if (!bans.length) slots[22] = { name: "§aNobody is banned", icon: icon("minecraft:lime_dye", "minecraft:emerald"), lore: ["§7Ban players with Quick Ban", "§7or -ban <player>"] };
  slots[45] = { name: "§e« Main menu", icon: icon("minecraft:arrow"), action: () => openMenu(viewer) };
  if (page > 0) slots[47] = { name: "§e« Previous page", icon: icon("minecraft:paper"), action: () => openBannedPlayers(viewer, page - 1) };
  if (page < pages - 1) slots[51] = { name: "§eNext page »", icon: icon("minecraft:paper"), action: () => openBannedPlayers(viewer, page + 1) };
  slots[48] = { name: "§aRefresh", icon: icon("minecraft:clock"), action: () => openBannedPlayers(viewer, page) };
  slots[49] = {
    name: `§4§lBanned Players §r§7(${bans.length})`,
    icon: icon("minecraft:book"),
    lore: [`§7Page ${page + 1}/${pages}`, "§7Glowing head = banned forever", "", "§7Or type: §f-bans§7, §f-unban <name>"],
  };
  slots[53] = { name: "§cClose", icon: icon("minecraft:barrier") };
  return { title: `§8Banned Players${pages > 1 ? ` (${page + 1}/${pages})` : ""}`, slots };
}

/** "Unban X?" @param {Player} viewer @param {string} name @param {number} page @returns {Page} */
function unbanConfirmPage(viewer, name, page) {
  const slots = framed(viewer, undefined, () => openBannedPlayers(viewer, page));
  slots[4] = { name: `§c${name}`, icon: icon("minecraft:player_head", "minecraft:skull"), lore: ["§7Banned"] };
  slots[20] = {
    name: `§a§lYES, unban ${name}`,
    icon: icon("minecraft:lime_concrete", "minecraft:emerald"),
    lore: ["§7They can join again right away."],
    action: () => {
      if (unban(name)) {
        logAction(viewer.name, "unban", name);
        viewer.sendMessage(`${PREFIX} §aUnbanned ${name}`);
        alertStaff(`§e${viewer.name} §aunbanned §e${name}`);
        console.warn(`[Rubedo] ${viewer.name} unbanned ${name} (GUI)`);
      } else viewer.sendMessage(`${PREFIX} §e${name} isn't banned anymore`);
      openBannedPlayers(viewer, page);
    },
  };
  slots[24] = { name: "§c§lCancel", icon: icon("minecraft:red_concrete", "minecraft:redstone_block"), lore: ["§7Keep them banned"], action: () => openBannedPlayers(viewer, page) };
  return { title: `§8Unban ${name}?`, slots };
}

/** @param {Player} viewer */
function openBannedPlayers(viewer, page = 0) {
  show(viewer, bannedPlayersPage(viewer, page));
}

// ── Banned items ─────────────────────────────────────────────────────

const ITEMS_PER_PAGE = 36;

/** "minecraft:*_spawn_egg" → "All *_spawn_egg" @param {string} id */
function banLabel(id) {
  const short = id.replace(/^minecraft:/, "");
  return id.includes("*") ? `All ${short}` : short.replace(/_/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
}

/** The banned items list: click one to unban it. @param {Player} viewer @returns {Page} */
function itemBansPage(viewer, pageNo = 0) {
  /** @type {(Slot | undefined)[]} */
  const slots = new Array(SIZE).fill(undefined);
  for (let i = 36; i < SIZE; i++) slots[i] = { name: "§r", icon: GLASS() };
  const bans = allBans();
  const pages = Math.max(1, Math.ceil(bans.length / ITEMS_PER_PAGE));
  const page = Math.min(pageNo, pages - 1);
  bans.slice(page * ITEMS_PER_PAGE, (page + 1) * ITEMS_PER_PAGE).forEach((b, i) => {
    const wild = b.id.includes("*");
    slots[i] = {
      name: `${b.custom ? "§c" : "§7"}${banLabel(b.id)}`,
      icon: wild ? icon(b.id.replace("*", "pig"), "minecraft:paper") : icon(b.id, "minecraft:paper"),
      enchanted: b.custom,
      lore: [`§8${b.id}`, b.custom ? "§cBanned in game" : "§7Banned by default (config.js)", "", "§aClick to unban"],
      action: () => {
        if (unbanItem(b.id)) {
          viewer.sendMessage(`${PREFIX} §aUnbanned §f${b.id}`);
          alertAdmins(`§e${viewer.name}§7 unbanned the item §f${b.id}`);
        }
        openItemBans(viewer, page);
      },
    };
  });
  const lifted = liftedBans();
  slots[45] = { name: "§e« Main menu", icon: icon("minecraft:arrow"), action: () => openMenu(viewer) };
  if (page > 0) slots[47] = { name: "§e« Previous page", icon: icon("minecraft:paper"), action: () => openItemBans(viewer, page - 1) };
  if (page < pages - 1) slots[51] = { name: "§eNext page »", icon: icon("minecraft:paper"), action: () => openItemBans(viewer, page + 1) };
  slots[48] = {
    name: "§c§lBan an item",
    icon: icon("minecraft:netherite_sword", "minecraft:iron_sword"),
    lore: ["§7Pick an item from your inventory.", "§7Players who have it lose it", "§7(staff and creative are skipped).", "", "§eClick to choose"],
    action: () => show(viewer, banPickPage(viewer)),
  };
  slots[49] = {
    name: `§d§lBanned Items §r§7(${bans.length})`,
    icon: icon("minecraft:book"),
    lore: [`§7Page ${page + 1}/${pages}`, "§cRed§7 = banned in game", "§7Grey = banned by default", ...(lifted.length ? ["", `§aUnbanned defaults: §f${lifted.map((x) => x.replace("minecraft:", "")).join(", ")}`] : []), "", "§7Or type: §f-banitem tnt§7, §f-unbanitem tnt"],
  };
  slots[50] = {
    name: "§6Reset to defaults",
    icon: icon("minecraft:clock"),
    lore: ["§7Undo every in-game item ban/unban", "§7and use the list from config.js", "", "§eClick to reset"],
    action: () => {
      resetItemBans();
      alertAdmins(`§e${viewer.name}§7 reset banned items to the defaults`);
      openItemBans(viewer);
    },
  };
  slots[53] = { name: "§cClose", icon: icon("minecraft:barrier") };
  return { title: `§8Banned Items${pages > 1 ? ` (${page + 1}/${pages})` : ""}`, slots };
}

/** Your inventory: click an item to ban that kind of item. @param {Player} viewer @returns {Page} */
function banPickPage(viewer) {
  /** @type {(Slot | undefined)[]} */
  const slots = new Array(SIZE).fill(undefined);
  for (let i = 36; i < SIZE; i++) slots[i] = { name: "§r", icon: GLASS() };
  const inv = viewer.getComponent("minecraft:inventory")?.container;
  // Same layout as the inventory viewer: rows 1-3 inventory, row 4 hotbar
  for (let i = 0; i < 36 && inv; i++) {
    const item = inv.getItem(i);
    if (!item || item.typeId === GUI_ITEM) continue;
    const at = i < 9 ? 27 + i : i - 9;
    const typeId = item.typeId;
    const s = itemSlot(item);
    slots[at] = isItemBanned(typeId)
      ? { ...s, lore: [`§8${typeId}`, "§cAlready banned"] }
      : {
          ...s,
          lore: [`§8${typeId}`, "", "§cClick to ban this item"],
          action: () => {
            if (banItem(typeId)) {
              viewer.sendMessage(`${PREFIX} §cBanned item §f${typeId}`);
              alertAdmins(`§e${viewer.name}§7 banned the item §f${typeId}`);
            }
            openItemBans(viewer);
          },
        };
  }
  slots[45] = { name: "§e« Back", icon: icon("minecraft:arrow"), action: () => openItemBans(viewer) };
  slots[49] = { name: "§c§lPick an item to ban", icon: icon("minecraft:book"), lore: ["§7These are your items.", "§7Banning doesn't take yours:", "§7staff are never checked."] };
  slots[53] = { name: "§cClose", icon: icon("minecraft:barrier") };
  return { title: "§8Ban which item?", slots };
}

/** @param {Player} viewer */
function openItemBans(viewer, page = 0) {
  show(viewer, itemBansPage(viewer, page));
}

// ── Lockdown ─────────────────────────────────────────────────────────

/** "Are you sure?" before kicking everyone. @param {Player} viewer @returns {Page} */
function lockdownConfirmPage(viewer) {
  const slots = framed(viewer, undefined, () => openMenu(viewer));
  const out = world.getPlayers().filter((p) => !keepsAccess(p));
  slots[4] = { name: "§4§lLockdown (Panic Mode)", icon: icon("minecraft:tnt"), lore: ["§7Use it when the server is being", "§7raided or attacked by hackers."] };
  slots[20] = {
    name: "§4§lYES, LOCK DOWN",
    icon: icon("minecraft:red_concrete", "minecraft:redstone_block"),
    lore: [`§cKicks ${out.length} player${out.length === 1 ? "" : "s"} now:`, ...out.slice(0, 8).map((p) => `§7- ${p.name}`), ...(out.length > 8 ? [`§7...and ${out.length - 8} more`] : []), "", "§7Admins and operators stay.", "§7Nobody else can join until", "§7you turn it off."],
    action: () => toggleLockdown(viewer, true),
  };
  slots[24] = { name: "§a§lCancel", icon: icon("minecraft:lime_concrete", "minecraft:emerald"), lore: ["§7Back to the menu"], action: () => openMenu(viewer) };
  return { title: "§4Lockdown?", slots };
}

/** @param {Player} viewer @param {boolean} on */
function toggleLockdown(viewer, on) {
  if (!isAdmin(viewer)) return viewer.sendMessage(`${PREFIX} §cOnly Rubedo admins can use lockdown (/function rubedo/op)`);
  if (on !== isLockdown()) setLockdown(on, viewer.name);
  system.runTimeout(() => viewer.isValid && openMenu(viewer), 2);
}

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
export function openPlayers(player, page = 0, mode = "view") {
  show(player, playersPage(player, page, mode));
}

/** @param {Player} player @param {string} playerId */
export function openInventory(player, playerId) {
  const page = inventoryPage(player, playerId);
  if (page) return show(player, page);
  player.sendMessage(`${PREFIX} §cThat player left`);
  openPlayers(player);
}

/** @param {Player} player @param {string} playerId @param {number} [slot] */
function openGive(player, playerId, slot) {
  const page = givePage(player, playerId, slot);
  if (page) return show(player, page);
  player.sendMessage(`${PREFIX} §cThat player left`);
  openPlayers(player);
}
/** Clicked an empty slot: choose which of your items goes there. @param {Player} player @param {string} playerId @param {number} slot */
function openPickItem(player, playerId, slot) {
  openGive(player, playerId, slot);
}
/** Chose an item: now choose the slot. @param {Player} player @param {string} playerId @param {number} myIndex @param {string} mySig */
function openPickSlot(player, playerId, myIndex, mySig) {
  const page = pickSlotPage(player, playerId, myIndex, mySig);
  if (page) return show(player, page);
  player.sendMessage(`${PREFIX} §cThat item or player is gone`);
  openInventory(player, playerId);
}

/** Opened from Rubedo Settings (the UI): where "« Back" goes instead of the chest menus */
const uiReturn = new Map();
const enderUiReturn = new Map();

/**
 * Open a player's inventory from the UI: its back button returns to the UI.
 * @param {Player} viewer @param {string} playerId @param {() => void} back
 */
export function openInventoryFromUI(viewer, playerId, back) {
  uiReturn.set(viewer.id, back);
  enderUiReturn.delete(viewer.id);
  openInventory(viewer, playerId);
}
/**
 * Open a player's ender chest from the UI: its back button returns to the UI.
 * @param {Player} viewer @param {string} playerId @param {() => void} back
 */
export function openEnderFromUI(viewer, playerId, back) {
  enderUiReturn.set(viewer.id, back);
  openEnder(viewer, playerId);
}

/** Open the GUI (the players page). @param {Player} player */
export function openGui(player) {
  uiReturn.delete(player.id);
  enderUiReturn.delete(player.id);
  if (!isUnlocked()) return tellLocked(player);
  if (!isStaff(player)) {
    player.sendMessage(isOperator(player) ? `${PREFIX} §eStep 2: run §f/function rubedo/op §eto use the Rubedo GUI` : `${PREFIX} §cOnly Rubedo staff can use the GUI`);
    return;
  }
  if (OPEN.has(player.id)) return;
  openMenu(player);
}
/** @param {Player} player */
export function openMenu(player) {
  uiReturn.delete(player.id);
  enderUiReturn.delete(player.id);
  show(player, menuPage(player));
}
/** @param {Player} player */
export function openSettings(player) {
  show(player, settingsPage(player));
}

// ── The GUI item ─────────────────────────────────────────────────────

/** Give the GUI item to a player. @param {Player} player */
export function giveGuiItem(player) {
  const item = new ItemStack(GUI_ITEM, 1);
  const left = player.getComponent("minecraft:inventory")?.container?.addItem(item);
  if (left) player.dimension.spawnItem(left, player.location);
}

/**
 * Put the GUI diamond in the middle of the hotbar (slot 5 of 9). Whatever was
 * there moves to a free slot (or drops at their feet if the inventory is full).
 * @param {Player} player
 */
export function giveGuiItemMiddle(player) {
  const inv = player.getComponent("minecraft:inventory")?.container;
  if (!inv) return;
  for (let i = 0; i < inv.size; i++) if (inv.getItem(i)?.typeId === GUI_ITEM) inv.setItem(i, undefined);
  const old = inv.getItem(4);
  inv.setItem(4, new ItemStack(GUI_ITEM, 1));
  if (old) {
    const left = inv.addItem(old);
    if (left) player.dimension.spawnItem(left, player.location);
  }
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
    if (!isTrusted(player) && stripGuiItems(player)) warnNonStaff(player);
  }
}, 2);
world.afterEvents.playerInventoryItemChange.subscribe(({ player, itemStack, slot }) => {
  if (itemStack?.typeId === GUI_ITEM && !isTrusted(player)) {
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
