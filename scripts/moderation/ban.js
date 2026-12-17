import { world, system, Player } from "@minecraft/server";
import { APPEAL_LINK, MESSAGES, fill } from "../config.js";
import { db_bans, db_settings } from "../core/db.js";
import { toMs, formatMs } from "../core/time.js";
import { kick, setPunishHandler, alertStaff, alertCheck, moduleConfig } from "../core/utils.js";
import { mute, getMute, MUTE_SUPPORTED } from "./mute.js";
import { addPunishment, addSpamMute } from "./history.js";
import { spamMuteMinutes } from "./spam.js";

/**
 * Ban a player. Port of Rubedo's Ban model.
 * @param {Player} player
 * @param {number|null} lengthMs null = forever
 */
export function ban(player, lengthMs = null, reason = "No Reason", by = "Rubedo Anti Cheat") {
  addPunishment(player, lengthMs ? `ban (${formatMs(lengthMs)})` : "ban (forever)", by, reason);
  const data = {
    key: player.id,
    player: player.name,
    nameLower: player.name.toLowerCase(),
    date: Date.now(),
    length: lengthMs,
    expire: lengthMs ? Date.now() + lengthMs : null,
    reason,
    by,
  };
  db_bans.set(player.id, data);
  enforce(player);
  return data;
}

/** Unban by player name (works while they're offline). */
export function unban(name) {
  const lower = name.toLowerCase();
  let removed = 0;
  for (const key of db_bans.keys()) {
    if (db_bans.get(key)?.nameLower === lower) removed += db_bans.delete(key) ? 1 : 0;
  }
  return removed > 0;
}

/** @param {Player} player */
function getBan(player) {
  let data = db_bans.get(player.id);
  if (!data) {
    // Fallback: match by name (e.g. id changed)
    const lower = player.name.toLowerCase();
    data = db_bans.values().find((b) => b.nameLower === lower);
  }
  if (!data) return undefined;
  if (data.expire && data.expire < Date.now()) {
    db_bans.delete(data.key);
    return undefined;
  }
  return data;
}

/** The appeal link on the ban screen: set in-game (Rubedo Settings → Appeal Link) or APPEAL_LINK in config.js */
export function getAppealLink() {
  const v = db_settings.get("appeal");
  return typeof v === "string" && v ? v : APPEAL_LINK;
}
/** Empty = back to the config.js link. @param {string} link */
export function setAppealLink(link) {
  const v = (link ?? "").trim().replace(/§./g, "").slice(0, 100);
  if (v) db_settings.set("appeal", v);
  else db_settings.delete("appeal");
  return getAppealLink();
}

/** @param {Player} player */
function enforce(player) {
  const data = getBan(player);
  if (!data) return;
  kick(
    player,
    [
      MESSAGES.banTitle,
      `§aReason: §f${data.reason}`,
      `§fExpiry: §b${data.expire ? formatMs(data.expire - Date.now()) : "Forever"}`,
      `§fAppeal at: §b${getAppealLink()}`,
    ],
    () => {
      // Kick failed: this is the world host / owner. Like original Rubedo, lift the ban.
      db_bans.delete(data.key);
      console.warn(`[Rubedo] Could not kick ${player.name} (host?), ban removed`);
    },
  );
}

world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (initialSpawn) enforce(player);
});
system.runInterval(() => {
  for (const player of world.getPlayers()) enforce(player);
}, 100);

/** When we last said "couldn't be kicked" for player|check (once a minute) */
const kickFailNoted = new Map();

// Automatic punishments from the violation system
setPunishHandler((player, module) => {
  const cfg = moduleConfig(module);
  if (cfg.action === "ban") {
    ban(player, toMs(cfg.banMinutes, "minutes"), `Hacking: ${module}`);
    alertCheck(`§c${player.name} was banned for ${module}`);
  } else if (cfg.action === "mute" && MUTE_SUPPORTED && module === "spam") {
    // Spam mutes get longer each time (SPAM.muteSteps). Already muted (the
    // rest of the same burst): don't count it again.
    if (getMute(player)) return;
    const n = addSpamMute(player, spamMuteMinutes);
    const min = spamMuteMinutes(n);
    const next = spamMuteMinutes(n + 1);
    const len = min ? formatMs(min * 60000) : "forever";
    mute(player, min ? min * 60000 : null, `Auto mute: spam (#${n})`, "Rubedo Anti Cheat");
    player.sendMessage(
      min
        ? `§cYou have been muted for ${len} for spamming (spam mute #${n}). Next time: ${next ? formatMs(next * 60000) : "forever"}.`
        : `§cYou have been muted forever for spamming (spam mute #${n}). Only an Admin can unmute you.`,
    );
    alertCheck(`§e${player.name}§c was muted for ${len} (spam #${n})`);
  } else if (cfg.action === "mute" && MUTE_SUPPORTED) {
    const ms = toMs(cfg.muteMinutes, "minutes");
    mute(player, ms, `Auto mute: ${module}`, "Rubedo Anti Cheat");
    player.sendMessage(`§cYou have been muted for ${formatMs(ms)} (${module === "spam" ? "spamming" : "chat filter"}).`);
    alertCheck(`§e${player.name}§c was muted for ${formatMs(ms)} (${module})`);
  } else if (cfg.action === "kick") {
    // Only say (and record) the kick if it worked: the world host can't be kicked
    const who = { id: player.id, name: player.name };
    kick(
      player,
      [MESSAGES.autoKickTitle, fill(MESSAGES.autoKickReason, { check: module, player: player.name })],
      () => {
        const key = `${who.id}|${module}`;
        if (system.currentTick - (kickFailNoted.get(key) ?? -1e9) < 1200) return;
        kickFailNoted.set(key, system.currentTick);
        alertCheck(`§e${who.name}§7 couldn't be kicked for ${module} §8(world host)`);
      },
      () => {
        addPunishment(who, "kick", "Rubedo Anti Cheat", `Hacking: ${module}`);
        alertCheck(`§c${who.name} was kicked for ${module}`);
      },
    );
  }
});
