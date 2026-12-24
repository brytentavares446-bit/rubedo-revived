import { world, system } from "@minecraft/server";
import { STAFF_TAG, ADMIN_TAG, CO_OWNER_TAG, OWNER_TAG, PREFIX } from "../config.js";
import { db_settings } from "../core/db.js";
import { logAction } from "../core/adminlog.js";
import { LEVEL, CUSTOM_ROLE_TAG, permLevel, customRoles, saveCustomRoles, customRoleOf, ownerRecord, alertStaff } from "../core/utils.js";
/** @typedef {import("@minecraft/server").Player} Player */
/** @typedef {import("../core/utils.js").CustomRole} CustomRole */

/*
|--------------------------------------------------------------------------
| Roles
|--------------------------------------------------------------------------
| Member < Staff < Admin < Co-Owner < Owner, plus custom roles (a chat rank
| like [VIP] that gives Member, Staff or Admin access).
|
|   - You can only give roles below your own, to players below you.
|   - Admins give Staff; Co-Owners give Admin; the Owner gives Co-Owner
|     and can hand ownership over (they become Co-Owner).
|   - The console can do anything.
|
| Permissions are tags (Staff, Op, CoOwner, Owner, rubedo:role:<id>), so
| -op, -deop and /tag keep working.
*/

/** @typedef {{id: string, name: string, color: string, level: number, custom?: boolean, desc: string}} Role */

/** @type {Role[]} */
export const BUILTIN_ROLES = [
  { id: "member", name: "Member", color: "§7", level: LEVEL.member, desc: "Plays normally. Can -report players" },
  { id: "staff", name: "Staff", color: "§b", level: LEVEL.staff, desc: "Moderation commands, chest GUI, alerts" },
  { id: "admin", name: "Admin", color: "§c", level: LEVEL.admin, desc: "Everything, and can give Staff" },
  { id: "coowner", name: "Co-Owner", color: "§6", level: LEVEL.coowner, desc: "Admin, and can give Admin" },
  { id: "owner", name: "Owner", color: "§4", level: LEVEL.owner, desc: "Only one. Can give Co-Owner" },
];
export const LEVEL_NAMES = ["Member", "Staff", "Admin", "Co-Owner", "Owner"];

/** Colour choices for custom roles */
export const COLORS = [
  ["White", "§f"], ["Gray", "§7"], ["Yellow", "§e"], ["Gold", "§6"], ["Green", "§a"], ["Dark Green", "§2"],
  ["Aqua", "§b"], ["Blue", "§9"], ["Purple", "§5"], ["Pink", "§d"], ["Red", "§c"], ["Dark Red", "§4"],
];
export const MAX_CUSTOM_ROLES = 20;

/** Every role, built-in first. @returns {Role[]} */
export function allRoles() {
  return [...BUILTIN_ROLES, ...customRoles().map((r) => ({ ...r, custom: true, desc: `Custom role: ${LEVEL_NAMES[r.level]} access` }))];
}

/** "Co-Owner", "co-owner", "coowner", "vip" → the role. @param {string} text */
export function findRole(text) {
  const t = String(text ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!t) return undefined;
  return allRoles().find((r) => r.id === t || r.name.toLowerCase().replace(/[^a-z0-9]/g, "") === t);
}

/** The role a player has (their custom role if they have one). @param {Player} player @returns {Role} */
export function roleOf(player) {
  const lvl = permLevel(player);
  const custom = customRoleOf(player);
  if (custom && custom.level >= lvl) return { ...custom, custom: true, desc: `Custom role: ${LEVEL_NAMES[custom.level]} access` };
  return BUILTIN_ROLES[lvl] ?? BUILTIN_ROLES[0];
}

/** "§4[Owner]" (members have none) @param {Player} player */
export function rankTag(player) {
  const r = roleOf(player);
  return r.id === "member" ? "" : `${r.color}[${r.name}]`;
}

/**
 * Can `actor` (undefined = console) give `role` to `target`?
 * Returns an error message, or undefined if allowed.
 * @param {Player | undefined} actor @param {Player} target @param {Role} role
 */
export function whyNot(actor, target, role) {
  if (!actor) return undefined;
  const mine = permLevel(actor);
  if (mine < LEVEL.admin) return "Only admins and above can change roles";
  if (actor.id === target.id) return "You can't change your own role";
  if (permLevel(target) >= mine) return `${target.name} is ${LEVEL_NAMES[permLevel(target)]}: you can only change roles of players below you`;
  if (role.id === "owner") return mine === LEVEL.owner ? undefined : "Only the Owner can hand over ownership";
  if (role.level >= mine) return `You can only give roles below yours (${LEVEL_NAMES[mine]})`;
  return undefined;
}

/** @param {Player} p */
function clearRoleTags(p) {
  for (const t of [STAFF_TAG, ADMIN_TAG, CO_OWNER_TAG, OWNER_TAG]) p.removeTag(t);
  for (const t of p.getTags()) if (t.startsWith(CUSTOM_ROLE_TAG)) p.removeTag(t);
}

/**
 * Give a role. Check whyNot() first.
 * @param {Player} target @param {Role} role @param {string} by
 */
export function setRole(target, role, by) {
  clearRoleTags(target);
  if (role.custom) {
    target.addTag(CUSTOM_ROLE_TAG + role.id);
  } else if (role.id === "staff") target.addTag(STAFF_TAG);
  else if (role.id === "admin") target.addTag(ADMIN_TAG);
  else if (role.id === "coowner") {
    target.addTag(ADMIN_TAG);
    target.addTag(CO_OWNER_TAG);
  } else if (role.id === "owner") {
    const old = ownerRecord();
    const oldP = old && old.id !== target.id ? world.getPlayers().find((p) => p.id === old.id) : undefined;
    if (oldP) {
      oldP.removeTag(OWNER_TAG);
      oldP.addTag(ADMIN_TAG);
      oldP.addTag(CO_OWNER_TAG);
      oldP.sendMessage(`${PREFIX} §6You handed ownership to §f${target.name}§6. You are now Co-Owner.`);
    }
    target.addTag(ADMIN_TAG);
    target.addTag(OWNER_TAG);
    db_settings.set("roles.owner", { id: target.id, name: target.name });
  }
  const r = roleOf(target);
  target.sendMessage(`${PREFIX} §aYour role is now ${r.color}${r.name}§a (given by ${by})`);
  alertStaff(`§e${by}§7 gave §f${target.name}§7 the role ${r.color}${r.name}`);
  logAction(by, `role: ${r.name}`, target.name);
  console.warn(`[Rubedo] ${by} gave ${target.name} the role ${r.name}`);
}

/** /function rubedo/op: the first one becomes Owner. @param {Player} player */
export function claimOwnerIfFree(player) {
  if (ownerRecord()) return false;
  player.addTag(ADMIN_TAG);
  player.addTag(OWNER_TAG);
  db_settings.set("roles.owner", { id: player.id, name: player.name });
  player.sendMessage(`${PREFIX} §4§lYou are the Owner§r§7 (the first admin). Give roles with §e-role <player> <role>§7 or the chest GUI.`);
  console.warn(`[Rubedo] ${player.name} is the Owner`);
  return true;
}

/** The Owner lost their role (-deop, /function rubedo/deop): ownership is free again. @param {string} id */
export function releaseOwner(id) {
  if (ownerRecord()?.id === id) db_settings.delete("roles.owner");
}

// ── Custom roles ─────────────────────────────────────────────────────

/**
 * Create a custom role. Returns an error message or the role.
 * @param {Player | undefined} actor @param {string} name @param {string} color "§b" @param {number} level 0-2
 * @returns {string | Role}
 */
export function createRole(actor, name, color, level) {
  const clean = String(name ?? "").replace(/§./g, "").trim().slice(0, 16);
  if (!clean) return "Give the role a name";
  if (!/^[\p{L}\d _'+!-]+$/u.test(clean)) return "Use letters, numbers and spaces for the name";
  const id = clean.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!id) return "The name needs at least one letter or number";
  if (findRole(clean) || findRole(id)) return `There's already a role called ${clean}`;
  if (customRoles().length >= MAX_CUSTOM_ROLES) return `You can have up to ${MAX_CUSTOM_ROLES} custom roles`;
  const lvl = Math.max(LEVEL.member, Math.min(LEVEL.admin, Math.floor(level)));
  if (actor && lvl >= permLevel(actor)) return `You can only make roles with less access than yours (${LEVEL_NAMES[permLevel(actor)]})`;
  if (actor && permLevel(actor) < LEVEL.admin) return "Only admins and above can make roles";
  const col = COLORS.some(([, c]) => c === color) ? color : "§f";
  /** @type {CustomRole} */
  const role = { id, name: clean, color: col, level: lvl };
  saveCustomRoles([...customRoles(), role]);
  alertStaff(`§e${actor?.name ?? "Console"}§7 made the role ${col}[${clean}]§7 (${LEVEL_NAMES[lvl]} access)`);
  logAction(actor?.name ?? "Console", `made role [${clean}]`, "", `${LEVEL_NAMES[lvl]} access`);
  return { ...role, custom: true, desc: "" };
}

/**
 * Change a custom role's colour or access. Returns an error message or undefined.
 * @param {Player | undefined} actor @param {string} id @param {{color?: string, level?: number}} change
 */
export function editRole(actor, id, change) {
  const list = customRoles();
  const role = list.find((r) => r.id === id);
  if (!role) return "That role doesn't exist";
  const mine = actor ? permLevel(actor) : LEVEL.owner;
  if (role.level >= mine) return "You can only edit roles with less access than yours";
  const level = change.level === undefined ? role.level : Math.max(0, Math.min(LEVEL.admin, change.level));
  if (level >= mine) return `You can only give roles less access than yours (${LEVEL_NAMES[mine]})`;
  const color = change.color && COLORS.some(([, c]) => c === change.color) ? change.color : role.color;
  saveCustomRoles(list.map((r) => (r.id === id ? { ...r, color, level } : r)));
  alertStaff(`§e${actor?.name ?? "Console"}§7 changed the role ${color}[${role.name}]§7: ${LEVEL_NAMES[level]} access`);
  logAction(actor?.name ?? "Console", `changed role [${role.name}]`, "", `${LEVEL_NAMES[level]} access`);
  return undefined;
}

/**
 * Delete a custom role. Players who had it become members (their tag is ignored, then removed on join).
 * @param {Player | undefined} actor @param {string} id
 */
export function deleteRole(actor, id) {
  const list = customRoles();
  const role = list.find((r) => r.id === id);
  if (!role) return "That role doesn't exist";
  if (actor && role.level >= permLevel(actor)) return "You can only delete roles with less access than yours";
  saveCustomRoles(list.filter((r) => r.id !== id));
  for (const p of world.getPlayers()) if (p.hasTag(CUSTOM_ROLE_TAG + id)) p.removeTag(CUSTOM_ROLE_TAG + id);
  alertStaff(`§e${actor?.name ?? "Console"}§7 deleted the role §f[${role.name}]`);
  logAction(actor?.name ?? "Console", `deleted role [${role.name}]`);
  return undefined;
}

/** How many online players have each role. */
export function roleCounts() {
  /** @type {Record<string, string[]>} */
  const out = {};
  for (const p of world.getPlayers()) (out[roleOf(p).id] ??= []).push(p.name);
  return out;
}

// Tidy up on join: a stray Owner tag (ownership was handed over to someone
// else while they were offline) becomes Co-Owner; a deleted custom role's tag
// is removed. With nobody as Owner (the world's Rubedo data is new), nothing
// was handed over: their tag is left alone.
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (!initialSpawn) return;
  system.run(() => {
    const owner = ownerRecord();
    if (player.hasTag(OWNER_TAG) && owner && owner.id !== player.id) {
      player.removeTag(OWNER_TAG);
      player.addTag(ADMIN_TAG);
      player.addTag(CO_OWNER_TAG);
      player.sendMessage(`${PREFIX} §6Ownership was handed over while you were away. You are now Co-Owner.`);
    }
    for (const t of player.getTags()) {
      if (t.startsWith(CUSTOM_ROLE_TAG) && !customRoles().some((r) => CUSTOM_ROLE_TAG + r.id === t)) player.removeTag(t);
    }
  });
});
