import { Player, world, system } from "@minecraft/server";
import { BETA } from "../core/beta.js";
import { db_mutes } from "../core/db.js";
import { addPunishment } from "./history.js";

/**
 * Mutes. Blocking chat needs world.beforeEvents.chatSend (beta API). The
 * chat handler in chat.js enforces them; on the stable build mute commands
 * explain that they're unavailable.
 */
export const MUTE_SUPPORTED = BETA.chat;

/** @param {Player} player @param {number|null} lengthMs */
export function mute(player, lengthMs, reason = "No Reason", by = "Rubedo") {
  addPunishment(player, "mute", by, reason);
  db_mutes.set(player.id, {
    key: player.id,
    player: player.name,
    nameLower: player.name.toLowerCase(),
    date: Date.now(),
    length: lengthMs,
    expire: lengthMs ? Date.now() + lengthMs : null,
    reason,
    by,
  });
}

const GIVEN_BACK = "§aYour mute is over: your chat has been given back.";
const UNMUTED = "§aYou have been unmuted: your chat has been given back.";

/** Tell an online player (after the current event). @param {string} id @param {string} msg */
function tellLater(id, msg) {
  system.run(() => world.getPlayers().find((p) => p.id === id)?.sendMessage(msg));
}

/** Unmute by name. If they're online they're told their chat is back. @param {string} name */
export function unmute(name) {
  const lower = name.toLowerCase();
  const keys = db_mutes.keys().filter((k) => db_mutes.get(k)?.nameLower === lower && db_mutes.delete(k));
  for (const k of keys) tellLater(k, UNMUTED);
  return keys.length > 0;
}

/** Active mute for a player, cleaning up expired ones (and telling them). @param {Player} player */
export function getMute(player) {
  const data = db_mutes.get(player.id);
  if (!data) return undefined;
  if (data.expire && data.expire < Date.now()) {
    db_mutes.delete(player.id);
    tellLater(player.id, GIVEN_BACK);
    return undefined;
  }
  return data;
}

// Mutes running out: tell them right away, not only when they next try to chat.
// Also catches a mute that ran out while they were offline, once they're back.
system.runInterval(() => {
  const keys = db_mutes.keys();
  if (!keys.length) return;
  for (const p of world.getPlayers()) if (keys.includes(p.id)) getMute(p);
}, 20);
