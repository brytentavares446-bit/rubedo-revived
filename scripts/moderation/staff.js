import { world, system, Player, CustomCommandSource, GameMode } from "@minecraft/server";
import { STAFF_TAG, ADMIN_TAG, CO_OWNER_TAG, OWNER_TAG, PREFIX } from "../config.js";
import { Table } from "../core/db.js";
import { isAdmin, isStaff, isTrusted, isOperator, permLevel, LEVEL, CUSTOM_ROLE_TAG } from "../core/utils.js";
import { claimOwnerIfFree, releaseOwner } from "./roles.js";
import { isUnlocked, tellLocked } from "../core/unlock.js";
import { giveGuiItemMiddle } from "../gui/chestgui.js";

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
 * admins or game operators. Admins can, but only players below their role:
 * an Admin can't ban another Admin, a Co-Owner or the Owner. The console can.
 * @param {import("@minecraft/server").CustomCommandOrigin} origin @param {Player} target
 */
export function canPunish(origin, target) {
  if (!isTrusted(target)) return true;
  if (origin.sourceType === CustomCommandSource.Server) return true;
  const p = originPlayer(origin);
  if (!p || !isAdmin(p)) return false;
  const theirs = Math.max(permLevel(target), isOperator(target) ? LEVEL.staff : LEVEL.member);
  return permLevel(p) > theirs;
}

/** @param {Player} p @param {string} by */
function remember(p, by) {
  db_staff.set(p.id, { name: p.name, nameLower: p.name.toLowerCase(), by, date: Date.now(), level: permLevel(p) });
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
  if (claimOwnerIfFree(player)) {
    remember(player, "function");
    diamond(player);
    return;
  }
  if (isAdmin(player)) {
    player.sendMessage(`${PREFIX} §eYou're already a Rubedo admin or higher`);
    diamond(player);
    return;
  }
  player.addTag(ADMIN_TAG);
  remember(player, "function");
  diamond(player);
  console.warn(`[Rubedo] ${player.name} became a Rubedo admin (/function rubedo/op)`);
  player.sendMessage(`${PREFIX} §aYou are now a Rubedo admin. Use §e-op <player>§a to add staff, §e-gui§a for Rubedo Settings, §e-gui get§a for the chest GUI diamond.\n§7Undo with /function rubedo/deop or /tag @s remove ${ADMIN_TAG}`);
}

/** Step 2 done: the GUI diamond in the middle of their hotbar. @param {Player} player */
function diamond(player) {
  try {
    giveGuiItemMiddle(player);
    player.sendMessage(`${PREFIX} §bThe Rubedo GUI diamond is in the middle of your hotbar: right-click it.`);
  } catch {}
}

/** @param {Player} p */
function stripTags(p) {
  const custom = p.getTags().filter((t) => t.startsWith(CUSTOM_ROLE_TAG));
  const had = [STAFF_TAG, ADMIN_TAG, CO_OWNER_TAG, OWNER_TAG].some((t) => p.hasTag(t)) || custom.length > 0;
  for (const t of [STAFF_TAG, ADMIN_TAG, CO_OWNER_TAG, OWNER_TAG, ...custom]) p.removeTag(t);
  releaseOwner(p.id);
  return had;
}

/**
 * Can `actor` (undefined = console or yourself) deop this name? Only players below your role.
 * @param {string} name @param {Player | undefined} actor @returns {string | undefined} why not
 */
export function deopBlocked(name, actor) {
  if (!actor) return undefined;
  const lower = name.toLowerCase();
  const online = world.getPlayers().find((p) => p.name.toLowerCase() === lower);
  if (online?.id === actor.id) return undefined;
  const theirs = online ? permLevel(online) : Math.max(0, ...db_staff.values().filter((s) => s.nameLower === lower).map((s) => s.level ?? 1));
  return theirs >= permLevel(actor) ? `${name} has the same role as you or higher: you can't deop them` : undefined;
}

/** Deop by name (every role); works for offline players too. @returns {boolean} whether they were staff */
export function deop(name, by) {
  const lower = name.toLowerCase();
  let was = false;
  for (const key of db_staff.keys()) {
    if (db_staff.get(key)?.nameLower === lower) {
      releaseOwner(key);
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
    const s = db_staff.get(player.id);
    if (!s) remember(player, "tag");
    else if (s.level !== permLevel(player)) db_staff.set(player.id, { ...s, level: permLevel(player) });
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
  if (ev.id === "rubedo:op") {
    if (!isUnlocked()) return tellLocked(player);
    makeAdmin(player);
  }
  else {
    // Testing as a normal player: creative or spectator would get them banned
    // by the gamemode check, so put them in survival first
    try {
      const gm = player.getGameMode();
      if (gm === GameMode.Creative || gm === GameMode.Spectator) {
        player.setGameMode(GameMode.Survival);
        player.sendMessage(`${PREFIX} §eSwitched you to survival, so the gamemode check doesn't ban you.`);
      }
    } catch {}
    deop(player.name, `${player.name} (function)`);
  }
});
