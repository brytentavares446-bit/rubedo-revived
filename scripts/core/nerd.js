import { system } from "@minecraft/server";
import { MODULES, MOVEMENT, COMBAT, SPAM, VL_DECAY, JOIN_GRACE, LIVE, MESSAGES, ORE_ALERTS, SCAFFOLD, FAST_BREAK, CHEST_STEAL, NUKER, ANTI_BOT, VEHICLE, CHAT_FILTER, ANTI_GRIEF } from "../config.js";
import { db_settings } from "./db.js";
import { moduleConfig, setModuleAction, PUNISHABLE, CHAT_MODULES } from "./utils.js";
import { formatMs } from "./time.js";

/*
|--------------------------------------------------------------------------
| Nerd Settings
|--------------------------------------------------------------------------
| Owner and Co-Owners can change almost everything from config.js in game
| (Rubedo Settings → Nerd Settings). config.js holds the defaults; changes
| are saved in the world (settings "nerd") and written into the live config
| objects, so every check uses them right away.
|
| Not here on purpose: the permission tag names (changing them would strip
| everyone's roles), banned items and roles (they have their own pages).
*/

/**
 * @typedef {{
 *   key: string, page: string, label: string,
 *   kind: "int" | "num" | "bool" | "text" | "choice" | "duration",
 *   obj?: any, prop?: string, min?: number, max?: number, step?: number,
 *   choices?: string[], maxLen?: number, hint?: string,
 *   validate?: (v: any) => string | undefined,
 *   get?: () => any, set?: (v: any) => void, reset?: () => void, note?: () => string,
 *   lockedOn?: () => string | undefined,
 * }} NerdSetting
 */

/** The pages, in menu order: [id, title, description] */
export const NERD_PAGES = [
  ["grace", "Join grace", "How long new players are ignored while they load in"],
  ["limits", "Check limits", "Violations before punishment, mute and ban lengths"],
  ["sensitivity", "Check sensitivity", "Speed, reach, clicks per second, nuker, crasher"],
  ["spam", "Anti-spam", "How much chat counts as spam"],
  ["messages", "Messages and titles", "Sky jail title, kick, ban and lockdown screens"],
  ["general", "General", "Roles in chat, command prefix, operators, GUI"],
  ["ores", "Ore Alerts", "When a vein ends, and when to keep an eye on someone"],
  ["pvp", "PvP combat control", "Normal or Relaxed combat checks"],
  ["chatfilter", "Chat filter", "Your own blocked and allowed words, and the message"],
];

/** @param {string} t */
function parseDuration(t) {
  const s = String(t).trim().toLowerCase();
  if (!s || s === "0" || s === "forever" || s === "never") return 0;
  const units = { m: 1, min: 1, mins: 1, minutes: 1, h: 60, hour: 60, hours: 60, d: 1440, day: 1440, days: 1440, w: 10080, week: 10080, weeks: 10080 };
  let total = 0;
  let matched = false;
  for (const [, n, u] of s.matchAll(/(\d+)\s*([a-z]+)/g)) {
    const k = /** @type {keyof typeof units} */ (u);
    if (!(k in units)) return undefined;
    total += Number(n) * units[k];
    matched = true;
  }
  return matched ? total : undefined;
}

/**
 * "1m 2m 30m 1h forever" -> [1, 2, 30, 60, 0] (0 = forever), or undefined if
 * something can't be read.
 * @param {string} text @returns {number[] | undefined}
 */
export function parseMuteSteps(text) {
  const parts = String(text ?? "").toLowerCase().match(/\d+\s*[a-z]+|forever|never|permanent/g) ?? [];
  const rest = String(text ?? "").toLowerCase().replace(/\d+\s*[a-z]+|forever|never|permanent|[\s,>→-]+/g, "");
  if (!parts.length || rest) return undefined;
  const out = parts.map((p) => (p === "permanent" ? 0 : parseDuration(p)));
  return out.every((v) => v !== undefined) ? /** @type {number[]} */ (out).slice(0, 20) : undefined;
}

/** @param {number} minutes */
export const showDuration = (minutes) => (minutes ? formatMs(minutes * 60000) : "forever");

/** @type {NerdSetting[]} */
const SETTINGS = [
  // Join grace
  { key: "grace.seconds", page: "grace", label: "Minimum seconds", kind: "int", obj: JOIN_GRACE, prop: "seconds", min: 0, max: 60, hint: "Ignored at least this long after joining" },
  { key: "grace.maxSeconds", page: "grace", label: "Maximum seconds", kind: "int", obj: JOIN_GRACE, prop: "maxSeconds", min: 5, max: 180, hint: "Ends by now even if they're still in the air" },
  // Sensitivity
  { key: "move.speedLimit", page: "sensitivity", label: "Speed limit (blocks per tick)", kind: "num", obj: MOVEMENT, prop: "speedLimit", min: 0.2, max: 3 },
  { key: "move.maxJumpHeight", page: "sensitivity", label: "Highest normal jump (blocks)", kind: "num", obj: MOVEMENT, prop: "maxJumpHeight", min: 1, max: 6 },
  { key: "move.maxTickDistance", page: "sensitivity", label: "Blink: blocks moved in 1 tick before it counts", kind: "num", obj: MOVEMENT, prop: "maxTickDistance", min: 2, max: 20 },
  { key: "move.longTeleport", page: "sensitivity", label: "Long teleport: blocks in 1 tick that count as a teleport (when Catch long teleports is on)", kind: "int", obj: MOVEMENT, prop: "longTeleport", min: 20, max: 500 },
  { key: "move.pearlRadius", page: "sensitivity", label: "Ender pearl: how close to the pearl they must land (blocks)", kind: "num", obj: MOVEMENT, prop: "pearlRadius", min: 1, max: 10 },
  { key: "move.staffTpRadius", page: "sensitivity", label: "Staff teleport: landing this close to staff or an operator counts as their /tp (blocks, 0 = off)", kind: "num", obj: MOVEMENT, prop: "staffTpRadius", min: 0, max: 10 },
  { key: "antiBot.spawnSeconds", page: "sensitivity", label: "Anti-Bot: seconds to spawn in before they're kicked", kind: "int", obj: ANTI_BOT, prop: "spawnSeconds", min: 30, max: 600 },
  { key: "antiBot.captchaSeconds", page: "sensitivity", label: "Anti-Bot: seconds to type the CAPTCHA", kind: "int", obj: ANTI_BOT, prop: "captchaSeconds", min: 30, max: 600 },
  { key: "antiBot.tries", page: "sensitivity", label: "Anti-Bot: wrong CAPTCHA codes before they're kicked", kind: "int", obj: ANTI_BOT, prop: "tries", min: 1, max: 10 },
  { key: "move.elytraClimbTicks", page: "sensitivity", label: "ElytraFly: ticks climbing while gliding without a firework", kind: "int", obj: MOVEMENT, prop: "elytraClimbTicks", min: 10, max: 200 },
  { key: "move.elytraMaxSpeed", page: "sensitivity", label: "ElytraFly: blocks per tick while gliding without a firework", kind: "num", obj: MOVEMENT, prop: "elytraMaxSpeed", min: 1, max: 10 },
  { key: "vehicle.airTicks", page: "sensitivity", label: "Vehicle: ticks a boat/horse may rise or float in the air", kind: "int", obj: VEHICLE, prop: "airTicks", min: 5, max: 100 },
  { key: "vehicle.defaultSpeed", page: "sensitivity", label: "Vehicle: max blocks per tick (anything not listed in config.js)", kind: "num", obj: VEHICLE, prop: "defaultSpeed", min: 0.5, max: 10 },
  { key: "combat.velocityBuffer", page: "sensitivity", label: "Velocity: hits in a row they don't move at all after", kind: "int", obj: COMBAT, prop: "velocityBuffer", min: 1, max: 10 },
  { key: "move.hoverTicks", page: "sensitivity", label: "Hovering allowed (ticks)", kind: "int", obj: MOVEMENT, prop: "hoverTicks", min: 4, max: 100 },
  { key: "combat.maxEntityReach", page: "sensitivity", label: "Hit reach (blocks)", kind: "num", obj: COMBAT, prop: "maxEntityReach", min: 3, max: 10 },
  { key: "combat.maxBlockReach", page: "sensitivity", label: "Block reach (blocks)", kind: "int", obj: COMBAT, prop: "maxBlockReach", min: 4, max: 15 },
  { key: "combat.maxCps", page: "sensitivity", label: "Max clicks per second", kind: "int", obj: COMBAT, prop: "maxCps", min: 8, max: 60 },
  { key: "combat.maxTargets", page: "sensitivity", label: "Killaura: targets at once", kind: "int", obj: COMBAT, prop: "maxTargets", min: 2, max: 10 },
  { key: "combat.maxAngle", page: "sensitivity", label: "Killaura: max hit angle (degrees)", kind: "int", obj: COMBAT, prop: "maxAngle", min: 60, max: 180 },
  { key: "nuker.breakTime", page: "sensitivity", label: "Nuker: fastest break (ms)", kind: "int", obj: LIVE, prop: "impossibleBreakTime", min: 20, max: 300 },
  { key: "crasher.maxCoordinate", page: "sensitivity", label: "Crasher: coordinate limit", kind: "int", obj: MODULES.crasher, prop: "maxCoordinate", min: 30000, max: 30000000, hint: "Typed, not a slider" },
  { key: "phase.ticks", page: "sensitivity", label: "Phase: ticks moving inside solid blocks before it counts", kind: "int", obj: MOVEMENT, prop: "phaseTicks", min: 1, max: 20 },
  { key: "nofall.blocks", page: "sensitivity", label: "NoFall: falls at least this many blocks high must hurt", kind: "int", obj: MOVEMENT, prop: "noFallBlocks", min: 5, max: 40 },
  { key: "jesus.ticks", page: "sensitivity", label: "Jesus: ticks on top of water or lava before it counts", kind: "int", obj: MOVEMENT, prop: "jesusTicks", min: 3, max: 40 },
  { key: "rubberBand.distance", page: "sensitivity", label: "Rubber-band: blocks pulled back in 1 tick that count", kind: "num", obj: MOVEMENT, prop: "rubberBandDistance", min: 1, max: 10 },
  { key: "rubberBand.count", page: "sensitivity", label: "Rubber-band: pull-backs before it's flagged", kind: "int", obj: MOVEMENT, prop: "rubberBandCount", min: 3, max: 50 },
  { key: "hop.bhopJumps", page: "sensitivity", label: "B-hop: jumps with no air slowdown (in 5s) before it's flagged", kind: "int", obj: MOVEMENT, prop: "bhopJumps", min: 2, max: 20 },
  { key: "hop.airTolerance", page: "sensitivity", label: "B-hop: extra air speed allowed (blocks a tick)", kind: "num", obj: MOVEMENT, prop: "airTolerance", min: 0, max: 0.5 },
  { key: "hop.vhopCount", page: "sensitivity", label: "V-hop: hops (in 5s) before it's flagged", kind: "int", obj: MOVEMENT, prop: "vhopCount", min: 1, max: 20 },
  { key: "rubberBand.seconds", page: "sensitivity", label: "Rubber-band: …within this many seconds", kind: "int", obj: MOVEMENT, prop: "rubberBandSeconds", min: 5, max: 120 },
  { key: "nuker.maxPerSecond", page: "sensitivity", label: "Nuker: blocks broken per second", kind: "int", obj: NUKER, prop: "maxPerSecond", min: 4, max: 40 },
  { key: "nuker.maxLookAngle", page: "sensitivity", label: "Nuker: max degrees between where they look and the block they break", kind: "int", obj: NUKER, prop: "maxLookAngle", min: 45, max: 180, hint: "180 = off. Phone/tablet (touch) players are never checked for this" },
  { key: "nuker.lookBuffer", page: "sensitivity", label: "Nuker: blocks broken like that in a row before it counts", kind: "int", obj: NUKER, prop: "lookBuffer", min: 1, max: 20 },
  { key: "fastBreak.percent", page: "sensitivity", label: "Fast break: flag a block broken in less than this % of the time it should take", kind: "int", obj: FAST_BREAK, prop: "percent", min: 0, max: 90, hint: "0 = off" },
  { key: "fastBreak.buffer", page: "sensitivity", label: "Fast break: fast breaks in a row before it counts", kind: "int", obj: FAST_BREAK, prop: "buffer", min: 1, max: 10 },
  { key: "chestSteal.maxLookAngle", page: "sensitivity", label: "Chest stealer: max degrees between where they look and the container they open", kind: "int", obj: CHEST_STEAL, prop: "maxLookAngle", min: 45, max: 180, hint: "180 = off. Phone/tablet (touch) players are never checked for this" },
  { key: "chestSteal.maxOpens", page: "sensitivity", label: "Chest stealer: different containers opened per second", kind: "int", obj: CHEST_STEAL, prop: "maxOpensPerSecond", min: 1, max: 20 },
  { key: "chestSteal.maxStacks", page: "sensitivity", label: "Chest stealer: item stacks taken per second", kind: "int", obj: CHEST_STEAL, prop: "maxStacksPerSecond", min: 5, max: 60 },
  { key: "scaffold.maxLookAngle", page: "sensitivity", label: "Scaffold: max degrees between where they look and the block they place", kind: "int", obj: SCAFFOLD, prop: "maxLookAngle", min: 45, max: 180, hint: "180 = off. Phone/tablet (touch) players are never checked for this" },
  { key: "scaffold.lookBuffer", page: "sensitivity", label: "Scaffold: placements like that in a row before it counts", kind: "int", obj: SCAFFOLD, prop: "lookBuffer", min: 1, max: 20 },
  { key: "scaffold.maxBridgePerSecond", page: "sensitivity", label: "Scaffold: blocks placed under their feet per second (bridging)", kind: "int", obj: SCAFFOLD, prop: "maxBridgePerSecond", min: 4, max: 40 },
  { key: "scaffold.maxTowerPerSecond", page: "sensitivity", label: "Scaffold: blocks placed straight up under themselves per second (towering)", kind: "int", obj: SCAFFOLD, prop: "maxTowerPerSecond", min: 2, max: 40 },
  { key: "vl.decay", page: "sensitivity", label: "Violations forgiven every 10 s", kind: "num", obj: VL_DECAY, prop: "amount", min: 0, max: 10 },
  // Spam
  { key: "spam.maxMessages", page: "spam", label: "Messages allowed in the window", kind: "int", obj: SPAM, prop: "maxMessages", min: 1, max: 20 },
  { key: "spam.windowSeconds", page: "spam", label: "Window (seconds)", kind: "int", obj: SPAM, prop: "windowSeconds", min: 1, max: 30 },
  { key: "spam.maxRepeats", page: "spam", label: "Same message in a row before it's blocked", kind: "int", obj: SPAM, prop: "maxRepeats", min: 2, max: 20 },
  { key: "spam.repeatSeconds", page: "spam", label: "Repeat window (seconds)", kind: "int", obj: SPAM, prop: "repeatSeconds", min: 1, max: 120 },
  {
    key: "spam.muteSteps", page: "spam", label: "Spam mutes, longer each time (the last one repeats; forever = until unmuted)", kind: "text", obj: SPAM, prop: "muteSteps", maxLen: 120,
    validate: (v) => (parseMuteSteps(v) ? undefined : `Spam mutes: "${v}" isn't a list of lengths (like 1m 5m 1h forever)`),
  },
  { key: "spam.muteResetHours", page: "spam", label: "Start again at the first spam mute after this many hours without one (0 = only an Admin resets it)", kind: "int", obj: SPAM, prop: "muteResetHours", min: 0, max: 720 },
  { key: "spam.muteStickyMinutes", page: "spam", label: "Once a spam mute was this many minutes or longer, only an Admin can reset it (0 = always resets)", kind: "int", obj: SPAM, prop: "muteStickyMinutes", min: 0, max: 1440 },
  // Messages
  { key: "msg.skyJailTitle", page: "messages", label: "Sky jail title", kind: "text", obj: MESSAGES, prop: "skyJailTitle", maxLen: 80 },
  { key: "msg.skyJailSubtitle", page: "messages", label: "Sky jail subtitle", kind: "text", obj: MESSAGES, prop: "skyJailSubtitle", maxLen: 120 },
  { key: "msg.skyJailActionBar", page: "messages", label: "Sky jail action bar ({reason} {by})", kind: "text", obj: MESSAGES, prop: "skyJailActionBar", maxLen: 120 },
  { key: "msg.skyJailTitleSeconds", page: "messages", label: "Sky jail title stays (seconds)", kind: "int", obj: MESSAGES, prop: "skyJailTitleSeconds", min: 1, max: 20 },
  { key: "msg.autoKickTitle", page: "messages", label: "Anti-cheat kick screen title", kind: "text", obj: MESSAGES, prop: "autoKickTitle", maxLen: 80 },
  { key: "msg.autoKickReason", page: "messages", label: "Anti-cheat kick reason ({check})", kind: "text", obj: MESSAGES, prop: "autoKickReason", maxLen: 120 },
  { key: "msg.banTitle", page: "messages", label: "Ban screen title", kind: "text", obj: MESSAGES, prop: "banTitle", maxLen: 80 },
  { key: "msg.lockdownTitle", page: "messages", label: "Lockdown screen title", kind: "text", obj: MESSAGES, prop: "lockdownTitle", maxLen: 80 },
  { key: "msg.lockdownText", page: "messages", label: "Lockdown screen text ({by})", kind: "text", obj: MESSAGES, prop: "lockdownText", maxLen: 120 },
  // Ore Alerts
  { key: "ores.veinSeconds", page: "ores", label: "A vein ends after this many seconds of not mining it", kind: "int", obj: ORE_ALERTS, prop: "veinSeconds", min: 2, max: 60 },
  { key: "ores.mildAmount", page: "ores", label: "\"Might want to check on them\" (mild) after mining this many of one ore", kind: "int", obj: ORE_ALERTS, prop: "mildAmount", min: 5, max: 300 },
  { key: "ores.watchAmount", page: "ores", label: "\"Keep an eye on them\" after mining this many of one ore", kind: "int", obj: ORE_ALERTS, prop: "watchAmount", min: 5, max: 300 },
  { key: "ores.suspectAmount", page: "ores", label: "X-RAY SUSPECT mark after mining this many of one ore (stays on their status)", kind: "int", obj: ORE_ALERTS, prop: "suspectAmount", min: 20, max: 1000, hint: "Typed, not a slider" },
  { key: "ores.suspectMinutes", page: "ores", label: "…within this many minutes (counted across rejoins)", kind: "int", obj: ORE_ALERTS, prop: "suspectMinutes", min: 10, max: 180 },
  { key: "ores.windowMinutes", page: "ores", label: "…within this many minutes", kind: "int", obj: ORE_ALERTS, prop: "windowMinutes", min: 5, max: 240 },
  {
    key: "general.pvpMode", page: "pvp", label: "PvP combat control", kind: "choice", obj: LIVE, prop: "pvpMode", choices: ["normal", "relaxed"],
    note: () =>
      "§fNormal§7 (default): hit reach 4.5 blocks, KillAura angle 100° and 3 targets, 20 clicks a second, GhostHand after 2 hits through walls, Velocity (anti-knockback) on.\n" +
      "§bRelaxed§7: only obvious hackers. Hit reach 5.5 blocks against players, KillAura angle 140° and 4 targets, 25 clicks a second, GhostHand after 4 hits, Velocity off.\n" +
      "§7Both: movement checks wait until you land after a hit, TNT, end crystal, wind charge or fishing rod pull.\n" +
      "§8A region can have its own: Regions → a region → PvP combat control.",
  },
  // Anti-Grief has its own menu (Rubedo Settings → Anti-Grief), not a Nerd page
  { key: "antiGrief.enabled", page: "antigrief", label: "Anti-Grief", kind: "bool", obj: ANTI_GRIEF, prop: "enabled" },
  ...Object.keys(ANTI_GRIEF.sources).flatMap((k) => [
    /** @type {NerdSetting} */ ({ key: `antiGrief.${k}.explode`, page: "antigrief", label: `${k}: explode`, kind: "bool", obj: /** @type {any} */ (ANTI_GRIEF.sources)[k], prop: "explode" }),
    /** @type {NerdSetting} */ ({ key: `antiGrief.${k}.breakBlocks`, page: "antigrief", label: `${k}: break blocks`, kind: "bool", obj: /** @type {any} */ (ANTI_GRIEF.sources)[k], prop: "breakBlocks" }),
    /** @type {NerdSetting} */ ({ key: `antiGrief.${k}.hurtMobs`, page: "antigrief", label: `${k}: hurt mobs`, kind: "bool", obj: /** @type {any} */ (ANTI_GRIEF.sources)[k], prop: "hurtMobs" }),
  ]),
  { key: "antiGrief.neverBreak", page: "antigrief", label: "Blocks explosions never break", kind: "text", obj: ANTI_GRIEF, prop: "neverBreak", maxLen: 2000 },
  { key: "antiGrief.neverHurt", page: "antigrief", label: "Mobs explosions never hurt", kind: "text", obj: ANTI_GRIEF, prop: "neverHurt", maxLen: 2000 },
  { key: "antiGrief.alwaysBreak", page: "antigrief", label: "Blocks explosions can still break", kind: "text", obj: ANTI_GRIEF, prop: "alwaysBreak", maxLen: 2000 },
  { key: "antiGrief.noFire", page: "antigrief", label: "Remove fire from explosions", kind: "bool", obj: ANTI_GRIEF, prop: "noFire" },
  { key: "antiGrief.adminExplosives", page: "antigrief", label: "Only Admins can have explosives", kind: "bool", obj: ANTI_GRIEF, prop: "adminExplosives" },
  ...Object.keys(ANTI_GRIEF.explosiveItems).map((id) => /** @type {NerdSetting} */ ({ key: `antiGrief.item.${id}`, page: "antigrief", label: `${id}: Admins only`, kind: "bool", obj: ANTI_GRIEF.explosiveItems, prop: id })),
  { key: "chatFilter.message", page: "chatfilter", label: "Message to the player ({word} = the blocked word)", kind: "text", obj: CHAT_FILTER, prop: "message", maxLen: 120 },
  { key: "chatFilter.blocked", page: "chatfilter", label: "Also block these words (comma-separated)", kind: "text", obj: CHAT_FILTER, prop: "blocked", maxLen: 1000, hint: "noob, ez, trash" },
  { key: "chatFilter.allowed", page: "chatfilter", label: "Let these words through (comma-separated)", kind: "text", obj: CHAT_FILTER, prop: "allowed", maxLen: 1000, hint: "hell, damn" },
  { key: "chatFilter.spelledAround", page: "chatfilter", label: "Catch words spelled around the filter (f*ck, sh1t, fuuuck, motherfucking)", kind: "bool", obj: CHAT_FILTER, prop: "spelledAround" },
  // General
  { key: "general.showRolesInChat", page: "general", label: "Show roles in chat ([Owner] <Steve>)", kind: "bool", obj: LIVE, prop: "showRolesInChat" },
  {
    key: "general.chatPrefix", page: "general", label: "Chat command prefix (beta build)", kind: "text", obj: LIVE, prop: "chatPrefix", maxLen: 3,
    validate: (v) => (!v || /\s/.test(v) || v.startsWith("/") ? "The prefix must be 1-3 characters, no spaces, not /" : undefined),
  },
  { key: "general.operatorsAreStaff", page: "general", label: "Game operators count as Staff", kind: "bool", obj: LIVE, prop: "operatorsAreStaff" },
  { key: "general.checkOperators", page: "general", label: "The anti-cheat checks game operators with the Member role (Staff and higher are still skipped)", kind: "bool", obj: LIVE, prop: "checkOperators",
    // While Beta testing is on this is on too, and can't be turned off here
    lockedOn: () => (LIVE.alertsToEveryone ? "§e⚠ On while Beta testing is on: you can't turn it off unless you turn off Beta testing" : undefined) },
  { key: "general.deopMembers", page: "general", label: "Take operator away from Members (only Staff and higher may be operators)", kind: "bool", obj: LIVE, prop: "deopMembers" },
  { key: "general.alertsToEveryone", page: "general", label: "Beta testing (to catch bugs): everyone sees anti-cheat alerts, and game operators with the Member role are checked too", kind: "bool", obj: LIVE, prop: "alertsToEveryone" },
  { key: "general.antiBot", page: "general", label: "Anti-Bot: new players type a CAPTCHA code, and anyone who connects but never spawns in is kicked", kind: "bool", obj: LIVE, prop: "antiBot", note: () => "§7Stops ad bots that join without spawning in and spam chat. New players get a 4-digit code to type once; staff skip it. Chatting before spawning in (beta build) is a ban forever." },
  { key: "general.catchLongTeleports", page: "general", label: "Fly: catch long teleports (Click TP over 64 blocks) [BETA]", kind: "bool", obj: LIVE, prop: "catchLongTeleports", note: () => "§7Off: jumps over 64 blocks in 1 tick aren't flagged (blink under 64 always is). On: they're flagged as Click TP. Command blocks: add §ftag @p add rubedo:tp§7 before the tp so Members aren't flagged. Ender pearls and staff /tp are always fine." },
  { key: "general.autoPunish", page: "general", label: "Auto Mod punishments: the anti-cheat kicks, bans and mutes", kind: "bool", obj: LIVE, prop: "autoPunish", note: () => "§7Off: cheaters are only flagged (alerts, setbacks and blocked hacks still happen); nobody is kicked, banned or muted automatically. Staff can still punish by hand." },
  { key: "general.velocity", page: "general", label: "Combat: catch Velocity (anti-knockback)", kind: "bool", obj: COMBAT, prop: "velocity", note: () => "§7Off: players who don't move when hit are never flagged. The rest of Combat (killaura, autoclicker, GhostHand) stays on." },
  { key: "general.hopChecks", page: "general", label: "Speed: catch B-hop and V-hop [BETA]", kind: "bool", obj: MOVEMENT, prop: "hopChecks" },
  { key: "general.nukerThroughWalls", page: "general", label: "Nuker: catch breaking blocks through walls", kind: "bool", obj: NUKER, prop: "throughWalls" },
  { key: "general.technoFan", page: "general", label: "Techno fan", kind: "bool", obj: LIVE, prop: "technoFan" },
  { key: "general.guiMoveItems", page: "general", label: "Who can move items in the chest GUI", kind: "choice", obj: LIVE, prop: "guiMoveItems", choices: ["off", "staff", "admin"] },
];

// Check limits: one set per check that can punish.
for (const name of PUNISHABLE) {
  const m = /** @type {any} */ (MODULES)[name];
  SETTINGS.push({ key: `limit.${name}.vl`, page: "limits", label: `${name}: violations before punishment (0 = never)`, kind: "int", obj: m, prop: "vl", min: 0, max: 100 });
  if (CHAT_MODULES.includes(name) && name !== "spam") {
    SETTINGS.push({ key: `limit.${name}.mute`, page: "limits", label: `${name}: mute length (minutes)`, kind: "int", obj: m, prop: "muteMinutes", min: 1, max: 1440 });
  }
  SETTINGS.push({
    key: `limit.${name}.ban`,
    page: "limits",
    label: `${name}: ban length (like 3d, 12h, 30m, forever). Only used when the punishment is a ban`,
    kind: "duration",
    get: () => showDuration(moduleConfig(name).action === "ban" ? (moduleConfig(name).banMinutes ?? 0) : (m.banMinutes ?? 0)),
    set: (minutes) => {
      if (moduleConfig(name).action === "ban") setModuleAction(name, "ban", minutes);
    },
    reset: () => {
      if (moduleConfig(name).action === "ban") setModuleAction(name, "ban", m.action === "ban" ? (m.banMinutes ?? 0) : 0);
    },
  });
}

/** Defaults, taken before anything is overridden */
const DEFAULTS = Object.fromEntries(SETTINGS.filter((s) => s.obj).map((s) => [s.key, s.obj[/** @type {string} */ (s.prop)]]));

/** @returns {Record<string, any>} */
function saved() {
  const v = db_settings.get("nerd");
  return v && typeof v === "object" ? v : {};
}

/** Write saved values (or defaults) into the live config. */
export function applyNerd() {
  const map = saved();
  for (const s of SETTINGS) if (s.obj) s.obj[/** @type {string} */ (s.prop)] = s.key in map ? map[s.key] : DEFAULTS[s.key];
  if (JOIN_GRACE.maxSeconds < JOIN_GRACE.seconds) JOIN_GRACE.maxSeconds = JOIN_GRACE.seconds;
}
system.run(() => {
  try {
    applyNerd();
  } catch (e) {
    console.warn(`[Rubedo] Nerd Settings could not load: ${e}`);
  }
});

/** @param {string} page */
export function settingsOn(page) {
  return SETTINGS.filter((s) => s.page === page);
}

/** @param {NerdSetting} s */
export function currentValue(s) {
  return s.get ? s.get() : s.obj[/** @type {string} */ (s.prop)];
}
/** @param {NerdSetting} s */
export function defaultValue(s) {
  if (s.obj) return DEFAULTS[s.key];
  const m = /** @type {any} */ (MODULES)[s.key.split(".")[1]] ?? {};
  return showDuration(m.action === "ban" ? (m.banMinutes ?? 0) : 0);
}

/**
 * Turn what was typed/picked into a value, or an error.
 * @param {NerdSetting} s @param {any} raw @returns {{value?: any, error?: string}}
 */
export function parseValue(s, raw) {
  if (s.kind === "bool") return { value: !!raw };
  if (s.kind === "choice") return { value: s.choices?.[Number(raw)] ?? currentValue(s) };
  if (s.kind === "duration") {
    const v = parseDuration(raw);
    return v === undefined ? { error: `${s.label.split(":")[0]}: "${raw}" isn't a length (try 3d, 12h, 30m or forever)` } : { value: v };
  }
  if (s.kind === "text") {
    // "&c" is a colour code you can type; it's stored as "§c"
    const v = String(raw ?? "").replace(/&([0-9a-fk-or])/gi, "§$1").slice(0, s.maxLen ?? 120);
    const e = s.validate?.(v);
    return e ? { error: e } : { value: v };
  }
  const n = Number(String(raw).trim());
  if (!Number.isFinite(n)) return { error: `${s.label}: "${raw}" isn't a number` };
  const v = Math.min(s.max ?? n, Math.max(s.min ?? n, s.kind === "int" ? Math.round(n) : Math.round(n * 100) / 100));
  return { value: v };
}

/**
 * Save new values. Returns the labels of what changed.
 * @param {Record<string, any>} values key -> parsed value
 */
export function saveNerd(values) {
  const map = saved();
  const changed = [];
  for (const s of SETTINGS) {
    if (!(s.key in values)) continue;
    const v = values[s.key];
    if (s.set) {
      const before = currentValue(s);
      s.set(v);
      if (currentValue(s) !== before) changed.push(`${s.label.split(" (")[0]} → ${showDuration(v)}`);
      continue;
    }
    if (v === currentValue(s)) continue;
    if (v === DEFAULTS[s.key]) delete map[s.key];
    else map[s.key] = v;
    changed.push(`${s.label.split(" (")[0]} → ${typeof v === "boolean" ? (v ? "on" : "off") : v}`);
  }
  db_settings.set("nerd", map);
  applyNerd();
  return changed;
}

/** Reset one page, or everything (no page). */
export function resetNerd(page) {
  const map = saved();
  for (const s of SETTINGS) {
    if (page && s.page !== page) continue;
    if (s.reset) s.reset();
    else delete map[s.key];
  }
  db_settings.set("nerd", map);
  applyNerd();
}
