import { world, Player } from "@minecraft/server";
import { isAdmin, isStaff } from "../core/utils.js";

/*
| Chat channels (beta build: needs world.beforeEvents.chatSend)
|   normal  everyone sees it
|   staff   staff + admins see it:  [Staff] Name: message
|   admin   admins only see it:     [Admin] Name: message
| Switch with -chat [normal|staff|admin] or from the GUI menu.
*/

export const CHAT_MODES = ["normal", "staff", "admin"];
const PROP = "rubedo:chat";

/** Who may use a channel. @param {Player} p @param {string} mode */
export function canUseMode(p, mode) {
  if (mode === "admin") return isAdmin(p);
  if (mode === "staff") return isStaff(p);
  return true;
}

/** The player's current channel; falls back to normal if they lost access. @param {Player} p */
export function getChatMode(p) {
  let mode = "normal";
  try {
    mode = String(p.getDynamicProperty(PROP) ?? "normal");
  } catch {}
  if (!CHAT_MODES.includes(mode) || !canUseMode(p, mode)) return "normal";
  return mode;
}

/** @param {Player} p @param {string} mode @returns {string} message for the player */
export function setChatMode(p, mode) {
  if (!CHAT_MODES.includes(mode)) return `§cUnknown chat channel ${mode}`;
  if (!canUseMode(p, mode)) return mode === "admin" ? "§cOnly Rubedo admins can use admin chat" : "§cOnly Rubedo staff can use staff chat";
  p.setDynamicProperty(PROP, mode === "normal" ? undefined : mode);
  return mode === "normal" ? "§7Chat: §fnormal §7(everyone sees your messages)" : `§7Chat: ${label(mode)} §7(only ${mode === "admin" ? "admins" : "staff"} see your messages). §f-chat normal§7 to switch back`;
}

/** -chat with no argument: toggle between your private channel and normal. @param {Player} p */
export function toggleChatMode(p) {
  if (getChatMode(p) !== "normal") return setChatMode(p, "normal");
  return setChatMode(p, isAdmin(p) ? "admin" : "staff");
}

/** @param {string} mode */
export function label(mode) {
  return mode === "admin" ? "§c[Admin]" : mode === "staff" ? "§b[Staff]" : "§f[Normal]";
}

/** Send a message to a channel. @param {Player} sender @param {string} mode @param {string} message */
export function sendToChannel(sender, mode, message) {
  const line = `${label(mode)} §e${sender.name}§7: §f${message}`;
  for (const p of world.getPlayers()) if (canUseMode(p, mode)) p.sendMessage(line);
  console.warn(`[Rubedo] ${line.replace(/§./g, "")}`);
}

