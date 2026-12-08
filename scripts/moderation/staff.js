import { world, system, Player, CustomCommandSource } from "@minecraft/server";
import { STAFF_TAG, ADMIN_TAG, PREFIX } from "../config.js";
import { Table } from "../core/db.js";
import { isAdmin, isStaff, isTrusted } from "../core/utils.js";

/**
 * Rubedo staff management.
 *
 *   /function rubedo/op    -> you become an admin (tag "Op")
 *   -op <player>           -> admins make someone staff (tag "Staff")
 *   -deop <name>           -> admins remove staff/admin (works offline)
 *   /tag <p> remove Op     -> also works; the tags are the source of truth
 *
 * The table only remembers names so -ops can list offline staff and -deop
 * works offline. It's NOT reachable from -database.
 */
const db_staff = new Table("staff");
/** Players deopped while offline: their tags are removed when they next join */
const db_deop = new Table("deop");

/** Tags from earlier Rubedo Revived versions, converted on join */
const OLD_STAFF_TAGS = ["rubedo:staff:f1bbc60c8c02"];

/** @param {import("@minecraft/server").CustomCommandOrigin} origin */
function originPlayer(origin) {
  const e = origin.initiator ?? origin.sourceEntity;
  return e?.typeId === "minecraft:player" ? /** @type {Player} */ (e) : undefined;
}

/**
 * Who may op/deop: the server console and admins (tag "Op", from /function rubedo/op).
 * Being a game operator is not enough.
 * @param {import("@minecraft/server").CustomCommandOrigin} origin
 */
export function canOp(origin) {
  if (origin.sourceType === CustomCommandSource.Server) return true;
  const p = originPlayer(origin);
  return !!p && isAdmin(p);
}

/**
 * Can this origin ban/mute/freeze the target? Staff can't punish other staff,
 * admins or game operators; only admins and the console can.
 * @param {import("@minecraft/server").CustomCommandOrigin} origin @param {Player} target
 */
export function canPunish(origin, target) {
  if (!isTrusted(target)) return true;
  if (origin.sourceType === CustomCommandSource.Server) return true;
  const p = originPlayer(origin);
  return !!p && isAdmin(p);
}

/** @param {Player} p @param {string} by */
function remember(p, by) {
  db_staff.set(p.id, { name: p.name, nameLower: p.name.toLowerCase(), by, date: Date.now() });
  db_deop.delete(p.name.toLowerCase());
}

/** -op: make someone staff. @param {Player} target @param {string} by */
export function op(target, by) {
  target.addTag(STAFF_TAG);
  remember(target, by);
  console.warn(`[Rubedo] ${by} opped ${target.name}`);
  target.sendMessage(`${PREFIX} §aYou are now Rubedo staff (opped by ${by}). Type -help`);
}

/** /function rubedo/op: make yourself an admin. @param {Player} player */
export function makeAdmin(player) {
  player.addTag(ADMIN_TAG);
  remember(player, "function");
  console.warn(`[Rubedo] ${player.name} became a Rubedo admin (/function rubedo/op)`);
  player.sendMessage(`${PREFIX} §aYou are now a Rubedo admin. Use §e-op <player>§a to add staff, §e-gui§a for Rubedo Settings, §e-gui get§a for the chest GUI diamond.\n§7Undo with /function rubedo/deop or /tag @s remove ${ADMIN_TAG}`);
}

/** @param {Player} p */
function stripTags(p) {
  const had = p.hasTag(STAFF_TAG) || p.hasTag(ADMIN_TAG);
  p.removeTag(STAFF_TAG);
  p.removeTag(ADMIN_TAG);
  return had;
}

/** Deop by name (staff and admin); works for offline players too. @returns {boolean} whether they were staff */
export function deop(name, by) {
  const lower = name.toLowerCase();
  let was = false;
  for (const key of db_staff.keys()) {
    if (db_staff.get(key)?.nameLower === lower) {
      db_staff.delete(key);
      was = true;
    }
  }
  const online = world.getPlayers().find((p) => p.name.toLowerCase() === lower);
  if (online) {
    if (stripTags(online)) was = true;
    if (was) online.sendMessage(`${PREFIX} §cYou are no longer Rubedo staff`);
  } else if (was) {
    db_deop.set(lower, { by, date: Date.now() });
  }
  if (was) console.warn(`[Rubedo] ${by} deopped ${name}`);
  return was;
}

export function listStaff() {
  const online = world.getPlayers().filter((p) => isStaff(p));
  const onlineIds = new Set(world.getPlayers().map((p) => p.id));
  const rows = [];
  for (const p of online) rows.push({ name: p.name, admin: isAdmin(p), by: db_staff.get(p.id)?.by ?? "tag", online: true });
  // offline staff we know about (online players without tags were deopped via /tag)
  for (const key of db_staff.keys()) {
    const s = db_staff.get(key);
    if (s && !onlineIds.has(key)) rows.push({ name: s.name, admin: false, by: s.by, online: false });
  }
  return rows;
}

/** Keep the table in sync with the tags (they can be changed with /tag). @param {Player} player */
function sync(player) {
  if (isStaff(player)) {
    if (!db_staff.get(player.id)) remember(player, "tag");
  } else if (db_staff.get(player.id)) {
    db_staff.delete(player.id);
  }
}

world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (!initialSpawn) return;
  for (const t of OLD_STAFF_TAGS) {
    if (player.hasTag(t)) {
      player.removeTag(t);
      player.addTag(STAFF_TAG);
    }
  }
  const lower = player.name.toLowerCase();
  if (db_deop.get(lower)) {
    stripTags(player);
    db_deop.delete(lower);
    player.sendMessage(`${PREFIX} §cYou are no longer Rubedo staff`);
  }
  sync(player);
});
system.runInterval(() => world.getPlayers().forEach(sync), 200);

// /function rubedo/op and /function rubedo/deop. Only players allowed to run
// commands can run a function or /scriptevent, so that is the permission check.
system.afterEvents.scriptEventReceive.subscribe((ev) => {
  if (ev.id !== "rubedo:op" && ev.id !== "rubedo:deop") return;
  const p = ev.sourceEntity;
  if (p?.typeId !== "minecraft:player") return;
  const player = /** @type {Player} */ (p);
  if (ev.id === "rubedo:op") makeAdmin(player);
  else deop(player.name, `${player.name} (function)`);
});
