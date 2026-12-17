import { world, system, GameMode } from "@minecraft/server";
import { PREFIX } from "../config.js";
import { Table } from "../core/db.js";
import { logAction } from "../core/adminlog.js";
import { WL_FULL, WL_AUTO, WL_GM, WL_FLY, whitelistOf, alertStaff, permLevel, LEVEL } from "../core/utils.js";
/** @typedef {import("@minecraft/server").Player} Player */

/*
|--------------------------------------------------------------------------
| Anti-cheat whitelist (-whitelist / -exempt)
|--------------------------------------------------------------------------
|   auto: only the fly and gamemode checks skip this player. Given
|         automatically when an admin puts someone in creative/spectator
|         from Rubedo Settings → Players, and removed when they're set
|         back to survival or adventure.
|   full: every anti-cheat check skips this player. Manual only.
|
| It never gives staff powers. Only Admins and up can change it, and Staff and
| every higher role are alerted every time. The tags are the truth (they survive rejoins);
| the table only remembers names so -whitelist can list offline players.
*/

const db_whitelist = new Table("whitelist");

/** What each kind means, for messages and menus */
export const WL_KINDS = {
  auto: "fly + gamemode",
  full: "every check",
};

/**
 * Can `actor` (undefined = console) change this player's whitelist or gamemode?
 * Admins and up, on players below them. Returns why not, or undefined.
 * @param {Player | undefined} actor @param {Player} target
 */
export function whitelistBlocked(actor, target) {
  if (!actor) return undefined;
  if (permLevel(actor) < LEVEL.admin) return "Only Admins and up can whitelist players or change their gamemode";
  if (actor.id !== target.id && permLevel(target) >= permLevel(actor)) return `${target.name} has the same role as you or higher`;
  return undefined;
}

/** @param {Player} p */
function clearTags(p) {
  for (const t of [WL_FULL, WL_AUTO, WL_GM]) p.removeTag(t);
}

/**
 * Set a player's whitelist. kind: "auto" | "full" | "off".
 * @param {Player} target @param {"auto" | "full" | "off"} kind @param {string} by
 */
export function setWhitelist(target, kind, by) {
  clearTags(target);
  if (kind === "off") {
    db_whitelist.delete(target.id);
    logAction(by, "whitelist: off", target.name);
    target.sendMessage(`${PREFIX} §7You're no longer whitelisted from the anti-cheat`);
    alertStaff(`§e${by}§7 removed §f${target.name}§7 from the anti-cheat whitelist`);
    console.warn(`[Rubedo] ${by} un-whitelisted ${target.name}`);
    return;
  }
  target.addTag(kind === "full" ? WL_FULL : WL_AUTO);
  db_whitelist.set(target.id, { name: target.name, kind, by, date: Date.now() });
  logAction(by, `whitelist: ${kind === "full" ? "FULL (every check)" : "auto (fly + gamemode)"}`, target.name);
  target.sendMessage(`${PREFIX} §aYou're whitelisted from the anti-cheat (${WL_KINDS[kind]}) by ${by}`);
  alertStaff(`§e${by}§7 whitelisted §f${target.name}§7: ${kind === "full" ? "§c§lEVERY CHECK" : "§efly + gamemode"}`);
  console.warn(`[Rubedo] ${by} whitelisted ${target.name} (${kind})`);
}

/** Everyone whitelisted: online from tags, offline from the table. */
export function listWhitelist() {
  const online = world.getPlayers();
  const ids = new Set(online.map((p) => p.id));
  /** @type {{name: string, kind: string, online: boolean, by?: string}[]} */
  const rows = [];
  for (const p of online) {
    const k = whitelistOf(p);
    if (k) rows.push({ name: p.name, kind: k === "gm" ? "auto (from gamemode)" : k, online: true, by: db_whitelist.get(p.id)?.by });
  }
  for (const id of db_whitelist.keys()) {
    if (ids.has(id)) continue;
    const r = db_whitelist.get(id);
    if (r) rows.push({ name: r.name, kind: r.kind, online: false, by: r.by });
  }
  return rows;
}

const MODES = {
  survival: GameMode.Survival,
  creative: GameMode.Creative,
  adventure: GameMode.Adventure,
  spectator: GameMode.Spectator,
};

/**
 * Change a player's gamemode from the menu. Creative/spectator whitelist them
 * for fly + gamemode first (unless they already are, or are staff);
 * survival/adventure remove that automatic whitelist again.
 * @param {Player} target @param {keyof typeof MODES} mode @param {string} by
 */
export function setGameModeFor(target, mode, by) {
  const free = mode === "creative" || mode === "spectator";
  if (free && !whitelistOf(target)) target.addTag(WL_GM);
  if (!free) target.removeTag(WL_GM);
  target.setGameMode(MODES[mode]);
  logAction(by, `gamemode: ${mode}`, target.name, free && target.hasTag(WL_GM) ? "auto-whitelisted until survival" : "");
  target.sendMessage(`${PREFIX} §7Your gamemode was set to §f${mode}§7 by ${by}`);
  alertStaff(`§e${by}§7 set §f${target.name}§7 to §f${mode}${free && target.hasTag(WL_GM) ? " §8(whitelisted: fly + gamemode until survival)" : ""}`);
  console.warn(`[Rubedo] ${by} set ${target.name} to ${mode}`);
}

/**
 * Wipe a player's ender chest. Returns how many stacks were deleted, or -1 if it can't be read.
 * @param {Player} target @param {string} by
 */
export function wipeEnderChest(target, by) {
  let chest;
  try {
    chest = target.getComponent("minecraft:ender_inventory")?.container;
  } catch {}
  if (!chest) return -1;
  let n = 0;
  for (let i = 0; i < chest.size; i++) if (chest.getItem(i)) n++;
  chest.clearAll();
  logAction(by, "wiped ender chest", target.name, `${n} stacks`);
  alertStaff(`§e${by}§c wiped §f${target.name}§c's ender chest (${n} stack${n === 1 ? "" : "s"})`);
  console.warn(`[Rubedo] ${by} wiped ${target.name}'s ender chest (${n} stacks)`);
  return n;
}

/**
 * Let a player fly in survival (double-tap jump), or stop it. Minecraft only
 * allows this with the /ability command, which exists only when the world
 * has Education Edition turned on. The fly check skips them while it's on.
 * @param {Player} target @param {boolean} on @param {string} by
 * @returns {{ok: boolean, message: string}}
 */
export function setSurvivalFly(target, on, by) {
  try {
    world.getDimension("overworld").runCommand(`ability "${target.name}" mayfly ${on}`);
  } catch (e) {
    console.warn(`[Rubedo] /ability failed: ${e}`);
    return {
      ok: false,
      message: "Survival flying needs Education Edition turned on in this world's settings (Minecraft only allows /ability there). Use Gamemode → Creative instead.",
    };
  }
  if (on) target.addTag(WL_FLY);
  else target.removeTag(WL_FLY);
  logAction(by, `survival flying: ${on ? "on" : "off"}`, target.name);
  target.sendMessage(`${PREFIX} ${on ? "§aYou can fly in survival now: double-tap jump" : "§7Survival flying was turned off"} §8(by ${by})`);
  alertStaff(`§e${by}§7 turned survival flying ${on ? "§aON" : "§cOFF"}§7 for §f${target.name}`);
  console.warn(`[Rubedo] ${by} turned survival flying ${on ? "on" : "off"} for ${target.name}`);
  return { ok: true, message: `Survival flying ${on ? "on" : "off"} for ${target.name}` };
}

// The automatic whitelist ends when they go back to survival/adventure, however that happens.
world.afterEvents.playerGameModeChange.subscribe(({ player, toGameMode }) => {
  if ((toGameMode === GameMode.Survival || toGameMode === GameMode.Adventure) && player.hasTag(WL_GM)) {
    player.removeTag(WL_GM);
    alertStaff(`§f${player.name}§7 is back in ${String(toGameMode).toLowerCase()}: automatic whitelist removed`);
  }
});

// Keep the table in sync with the tags (they can be removed with /tag).
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (!initialSpawn) return;
  system.run(() => {
    const r = db_whitelist.get(player.id);
    const k = whitelistOf(player);
    if (r && (!k || k === "gm")) db_whitelist.delete(player.id);
    else if (r && r.name !== player.name) db_whitelist.set(player.id, { ...r, name: player.name });
  });
});
