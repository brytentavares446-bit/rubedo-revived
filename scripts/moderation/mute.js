import { Player } from "@minecraft/server";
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

export function unmute(name) {
  const lower = name.toLowerCase();
  return db_mutes.keys().filter((k) => db_mutes.get(k)?.nameLower === lower && db_mutes.delete(k)).length > 0;
}

/** Active mute for a player, cleaning up expired ones. @param {Player} player */
export function getMute(player) {
  const data = db_mutes.get(player.id);
  if (!data) return undefined;
  if (data.expire && data.expire < Date.now()) {
    db_mutes.delete(player.id);
    return undefined;
  }
  return data;
}
