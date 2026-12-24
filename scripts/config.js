/*
|--------------------------------------------------------------------------
| Rubedo Revived configuration
|--------------------------------------------------------------------------
| Based on the original Rubedo config by Smell of curry.
| Every module can be turned on/off in-game with /rubedo:module.
*/

export const VERSION = "2.16.0";

/**
 * Two levels, both plain tags so you can manage them with /tag too:
 *
 *   ADMIN_TAG ("Op")    given by /function rubedo/op. Admins can -op/-deop
 *                       other players and punish staff. Remove it with
 *                       /tag <player> remove Op
 *   STAFF_TAG ("Staff") given by -op <player>. Staff can use the moderation
 *                       commands, the chest GUI and get alerts, but can't op
 *                       anyone. Remove with -deop <name> or /tag <player> remove Staff
 *
 * Only players who can run commands (/function, /tag) can make an admin, so the
 * world's "default permission" should be Member, not Operator.
 */
export const ADMIN_TAG = "Op";
export const STAFF_TAG = "Staff";

/**
 * Roles, from low to high: Member, Staff, Admin, Co-Owner, Owner.
 *   Co-Owner = admin + can give/take Admin. Tags "Op" + CO_OWNER_TAG.
 *   Owner    = only one. The first player to run /function rubedo/op becomes
 *              Owner; they can give Co-Owner and hand ownership over.
 * Nobody can change the role of someone at or above their own role.
 * Custom roles (chat ranks like [VIP], made in Rubedo Settings → Roles or with
 * -rolecreate) give Member, Staff or Admin access.
 */
export const CO_OWNER_TAG = "CoOwner";
export const OWNER_TAG = "Owner";

/** Show roles in chat: "[Owner] <Steve> hi" (beta build only; members have none) */
export const SHOW_ROLES_IN_CHAT = true;

/**
 * false (default): game operators aren't Rubedo staff until opped. They are
 *   exempt from anti-cheat checks (they could /gamemode or /give anyway).
 * true: every game operator is automatically Rubedo staff.
 */
export const OPERATORS_ARE_STAFF = false;

/**
 * false (default): the anti-cheat skips game operators, like before.
 * true: game operators with the Member role are checked like everyone else
 *   (Staff and higher roles are still skipped).
 */
export const CHECK_OPERATORS = false;

/**
 * true (default): once there's an Owner, Rubedo takes operator away from
 * players whose role is Member (only Staff and higher may be operators).
 * Operators can /give, /gamemode and /kill, so a Member shouldn't be one.
 */
export const DEOP_MEMBERS = true;

/**
 * Chest GUI: who can take items out of a player's inventory (into their own)
 * and give items back.
 *   "staff" (default): staff can, from normal players. Moving items of other
 *            staff, admins or operators needs an admin.
 *   "admin": only admins (/function rubedo/op).
 *   "off":   view only.
 * Every move is logged to the server console.
 */
/** @type {"staff" | "admin" | "off"} */
export const GUI_MOVE_ITEMS = /** @type {any} */ ("staff");

/**
 * Chest GUI inventory view: empty slots are coloured glass by section, so
 * you can see where the armor, offhand, inventory and hotbar are.
 * false = plain light gray glass.
 */
export const GUI_LEGEND = true;
export const GUI_LEGEND_COLORS = {
  armor: "minecraft:light_blue_stained_glass_pane",
  offhand: "minecraft:yellow_stained_glass_pane",
  inventory: "minecraft:magenta_stained_glass_pane",
  hotbar: "minecraft:white_stained_glass_pane",
};

/**
 * Settings page: the glass pane under each check.
 *   "action" (default): the pane's colour shows what happens to cheaters
 *            (GUI_ACTION_COLORS below). A check is ON when its icon glows.
 *   "onoff":  the old look: green pane = ON, red pane = OFF.
 */
export const GUI_SETTINGS_PANES = /** @type {"action" | "onoff"} */ ("action");
export const GUI_ACTION_COLORS = {
  none: "minecraft:white_stained_glass_pane", // no punishment: the cheat is just blocked/removed
  chat: "minecraft:yellow_stained_glass_pane", // chat: the message is blocked (mute level)
  kick: "minecraft:red_stained_glass_pane", // kicked (can rejoin)
  ban: "minecraft:black_stained_glass_pane", // banned
};

/** Shown on the ban screen. Change this to your own Discord/website. */
export const APPEAL_LINK = "https://discord.gg/your-server";

export const PREFIX = "§l§4[§cRubedo§4]§r";

/**
 * Chat command prefix, like original Rubedo: -ban, -help, -region add ...
 * Needs the beta API (world.beforeEvents.chatSend). Slash commands
 * (/rubedo:ban) always work too.
 */
export const CHAT_PREFIX = "-";

/**
 * Original Smelly API cancelled the script watchdog so heavy servers don't
 * get their scripts killed. Needs the beta API. Set false to let the watchdog
 * stop runaway scripts (safer while you're editing code).
 */
export const CANCEL_WATCHDOG = true;

/** Default permissions given to new regions */
export const DEFAULT_REGION_PERMISSIONS = {
  break: false, // members may mine (break blocks)
  place: false, // members may place blocks
  doorsAndSwitches: true,
  openContainers: true,
  useBlocks: false, // other blocks: crafting tables, anvils, beds, using items on blocks…
  pvp: false,
  explosions: false, // TNT/creepers may destroy blocks inside
  enter: true, // members may come in (off = pushed back out)
};

/**
 * Violation system. Each failed check adds VL; VL decays over time.
 * action: "none" | "kick" | "ban"  (ban length in minutes, 0 = forever)
 */
export const MODULES = {
  cbe: { enabled: true, action: "kick", vl: 5 }, // hacked items / command block exploits
  crasher: { enabled: true, action: "ban", vl: 1, banMinutes: 0, maxCoordinate: 1_000_000 },
  fly: { enabled: true, action: "kick", vl: 30, damageOnSetback: false },
  speed: { enabled: true, action: "kick", vl: 40 },
  // Noclip / phase: moving through solid blocks. Sets you back, kicked after 20.
  phase: { enabled: true, action: "kick", vl: 20 },
  // Jesus: walking on water or lava. Sets you back, kicked after 20.
  jesus: { enabled: true, action: "kick", vl: 20 },
  // Vehicle: boat / horse / pig flying, too fast, or walking on water (EntityFly, EntitySpeed, EntityJesus)
  vehicle: { enabled: true, action: "kick", vl: 20 },
  // Rubber-band [BETA]: Minecraft keeps pulling them back (its own movement
  // correction on servers). Only an alert by default: lag can do it too.
  rubberBand: { enabled: true, action: "none", vl: 20 },
  gamemode: { enabled: true, action: "ban", vl: 1, banMinutes: 60 },
  nameSpoof: { enabled: true, action: "kick", vl: 1 }, // on join. Duplicate names are only ever kicked (a ban would hit the real player)
  nuker: { enabled: true, action: "ban", vl: 20, banMinutes: 0 }, // nuker wrecks builds fast: banned forever (staff can -unban)
  // Fast break: one block mined in an instant (instant break hacks). Kicked after 20.
  fastBreak: { enabled: true, action: "kick", vl: 20 },
  // Banned blocks and scaffold. Kicked after 20 (a scaffold hack piles these up fast).
  place: { enabled: true, action: "kick", vl: 20 },
  reach: { enabled: true, action: "kick", vl: 20 },
  combat: { enabled: true, action: "kick", vl: 20 }, // killaura + autoclicker
  // Chest stealer / chest aura (Rubedo Settings only, not the chest GUI). Kicked after 10.
  chestSteal: { enabled: true, action: "kick", vl: 10 },
  // Blocks chat messages containing words from lang/profanity.js (shipped with
  // the original but never enabled). Off by default: the list is broad and
  // blocks some normal words. Needs the beta API. Muted after `vl` blocked
  // messages (action "none" = only block them).
  chatFilter: { enabled: true, action: "mute", vl: 3, muteMinutes: 5 },
  // Chat spam: too many messages too fast, or the same message over and over
  // (see SPAM below). Muted after `vl` spam warnings. Needs the beta API.
  spam: { enabled: true, action: "mute", vl: 3, muteMinutes: 5 },
};

/**
 * Chat spam (beta build). Staff and operators are never limited.
 *   slowModeSeconds: everyone must wait this long between messages
 *     (0 = no timer, type as fast as you like). Change it in game with
 *     -slowmode <seconds> or the clock in the GUI's settings page.
 *   maxMessages / windowSeconds: more messages than this in that many
 *     seconds is spam (default: a 4th message within 1 second).
 *   maxRepeats / repeatSeconds: the same message this many times in a row,
 *     each within repeatSeconds of the last, is spam ("hi" = "HI!!").
 *   muteSteps: spam mutes get longer each time: the 1st is 1 minute, the
 *     2nd 2 minutes ... the last one repeats. "forever" = until unmuted.
 *   muteResetHours: a whole day (24 hours) with no spam mute and they start
 *     at the 1st step again (0 = only an Admin can reset it).
 *   muteStickyMinutes: once a spam mute was this long (8 minutes) or more,
 *     the count never resets by itself: only an Admin can reset it.
 */
export const SPAM = {
  slowModeSeconds: 0,
  maxMessages: 3,
  windowSeconds: 1,
  maxRepeats: 4,
  repeatSeconds: 10,
  muteSteps: "1m 2m 3m 5m 8m 14m 30m 1h forever",
  muteResetHours: 24,
  muteStickyMinutes: 8,
};

export const VL_DECAY = { intervalTicks: 200, amount: 1 };

/**
 * Join grace: while a player is still loading in (phones can take a few
 * seconds, and they may float or jump around meanwhile), every check except
 * nuker and crasher ignores them. It ends after `seconds` once they've touched
 * the ground, or after `maxSeconds` at the latest.
 */
export const JOIN_GRACE = { seconds: 10, maxSeconds: 30, ignoredChecksExcept: ["nuker", "crasher"] };

/** Movement tuning (fly / speed / ground spoof / blink) */
export const MOVEMENT = {
  speedLimit: 0.45, // blocks per tick, averaged over 5 ticks
  iceMultiplier: 2.6,
  speedBuffer: 6,
  maxJumpHeight: 1.35,
  hoverTicks: 12,
  groundSpoofBuffer: 12,
  maxTickDistance: 4, // blink: blocks moved in 1 tick
  longTeleport: 64, // a jump this far in 1 tick is a teleport (flagged only with LIVE.catchLongTeleports)
  pearlRadius: 4, // an ender pearl teleport must land this close to where the pearl did
  staffTpRadius: 4, // landing this close to staff or an operator = they /tp'd you (0 = off)
  elytraClimbTicks: 40, // ElytraFly: ticks climbing while gliding without a boost
  elytraMaxSpeed: 3.5, // ElytraFly: blocks per tick while gliding without a boost
  phaseTicks: 3, // ticks moving inside solid blocks before it counts as phase
  jesusTicks: 10, // ticks standing on top of water or lava before it counts as Jesus
  noFallBlocks: 8, // falls at least this high must hurt, or it's NoFall
  rubberBandDistance: 1.5, // Rubber-band: pulled back at least this far in 1 tick
  rubberBandCount: 10, // Rubber-band: this many pull-backs…
  rubberBandSeconds: 30, // …within this many seconds is flagged
  hopChecks: true, // B-hop and V-hop [BETA] (part of Speed)
  bhopJumps: 3, // B-hop: jumps with no air slowdown within 5 seconds before it's flagged
  airTolerance: 0.015, // B-hop: extra speed (blocks a tick) allowed in the air each tick, for lag
  vhopCount: 3, // V-hop: hops (up, then straight back down) within 5 seconds before it's flagged
};

/** Combat tuning */
/**
 * Scaffold (part of the "place" check): placing blocks without looking at
 * them, or bridging / towering faster than a person can.
 *   maxLookAngle: degrees between where they look and the block they placed.
 *     A real player aims at what they place (usually under 40°). Touch
 *     (phone/tablet) players can tap without aiming, so this part skips them.
 *   lookBuffer: suspicious placements in a row before it counts (lag, quick turns)
 *   maxBridgePerSecond: blocks placed under their feet while moving, per second
 *   maxTowerPerSecond: blocks placed straight under themselves while going up, per second
 */
export const SCAFFOLD = { maxLookAngle: 70, lookBuffer: 3, maxBridgePerSecond: 10, maxTowerPerSecond: 4 };

/**
 * Vehicle (riding) checks. Max speed in blocks per tick by what they ride
 * (boats are fast on ice; the others get MOVEMENT.iceMultiplier on ice);
 * defaultSpeed: anything not listed (add-on mounts, happy ghasts); airTicks:
 * ticks a vehicle may rise or float in the air (horse jumps are fine). Only
 * the rider steering is checked, and only the listed ones for flying and
 * walking on water (a happy ghast is meant to fly).
 */
export const VEHICLE = {
  speed: { boat: 4, horse: 1.1, donkey: 1.1, mule: 1.1, camel: 1.5, skeleton_horse: 1.1, zombie_horse: 1.1, pig: 1, strider: 1, minecart: 1.2, llama: 1.1, trader_llama: 1.1, nautilus: 3, zombie_nautilus: 3 },
  defaultSpeed: 1.5,
  airTicks: 20,
};

export const COMBAT = {
  maxEntityReach: 4.5, // eye to hitbox, melee (4.0 blocked real hits in laggy PvP)
  maxBlockReach: 7, // original Rubedo MAX_REACH_LIMIT
  maxAngle: 100,
  maxTargets: 3,
  targetWindowTicks: 5,
  maxCps: 20,
  velocity: true, // Velocity (anti-knockback) on or off (Nerd Settings → General)
  velocityBuffer: 3, // Velocity: hits in a row they don't move at all after
};

/**
 * Anti-Grief (Rubedo Settings → Anti-Grief). Off by default.
 * sources: each exploding thing (anyone can light TNT) has two switches for the
 * world: explode (off: nothing happens, it just disappears) and breakBlocks
 * (off: it still hurts and pushes players, but the ground stays) and hurtMobs
 * (off: mobs aren't hurt; players still are). All on =
 * normal Minecraft. Regions have their own (all off by default) that win
 * inside their border.
 * neverBreak / alwaysBreak: block IDs (comma-separated) explosions never break
 * (even when breaking is on) / can still break (even when it's off).
 * noFire: put out the fire an explosion leaves. adminExplosives: only Admins
 * and up can have explosives.
 */
export const ANTI_GRIEF = {
  enabled: false,
  sources: {
    creeper: { explode: true, breakBlocks: true, hurtMobs: true },
    ghast: { explode: true, breakBlocks: true, hurtMobs: true },
    wither: { explode: true, breakBlocks: true, hurtMobs: true },
    tnt: { explode: true, breakBlocks: true, hurtMobs: true },
    tnt_minecart: { explode: true, breakBlocks: true, hurtMobs: true },
    crystal: { explode: true, breakBlocks: true, hurtMobs: true },
    bed: { explode: true, breakBlocks: true, hurtMobs: true },
  },
  neverBreak: "",
  neverHurt: "", // mob IDs explosions never hurt (villager, wolf, horse…)
  alwaysBreak: "",
  noFire: true,
  adminExplosives: true,
  // the explosive items blacklist (only Admins and up can have these)
  explosiveItems: { "minecraft:tnt": true, "minecraft:end_crystal": true, "minecraft:fire_charge": true, "minecraft:respawn_anchor": true, "minecraft:tnt_minecart": true },
};

/** Chat filter (Nerd Settings → Chat filter). {word} is the word that was blocked. */
export const CHAT_FILTER = {
  message: '§cHey! Sorry, but "§f{word}§c" is offensive here!',
  blocked: "", // your own extra words, comma-separated
  allowed: "", // words to let through, comma-separated
  spelledAround: true, // catch f*ck, sh1t, fuuuck, motherfucking…
};

/** Anti nuker: a block broken faster than this after the last one is cancelled */
export const IMPOSSIBLE_BREAK_TIME = 70; // ms (same as original)

/**
 * Fast break (inside the nuker check): a block broken in less than `percent`% of
 * the time it should take (worked out from the block, tool, Efficiency, Haste
 * and Mining Fatigue) is cancelled; `buffer` of them in a row are flagged.
 * Blocks that should take fewer than `minTicks` ticks are never checked.
 */
export const FAST_BREAK = { percent: 50, buffer: 2, minTicks: 4 };

/**
 * Nuker: breaking lots of blocks around you.
 *   maxPerSecond: blocks broken in 1 second (blocks they can mine instantly
 *     legitimately, like stone with Efficiency V + Haste II, don't count)
 *   maxLookAngle / lookBuffer: breaking blocks they aren't looking at, this
 *     many in a row (touch players skipped)
 *   throughWalls: breaking blocks hidden behind full solid blocks (Fucker,
 *     bed breakers). Cancelled; 2 in a row are flagged.
 */
export const NUKER = { maxPerSecond: 10, maxLookAngle: 75, lookBuffer: 3, throughWalls: true };

/**
 * Chest stealer / chest aura:
 *   maxLookAngle: opening a container while looking more than this many
 *     degrees away from it (touch players are skipped)
 *   maxOpensPerSecond: different containers opened in 1 second
 *   maxStacksPerSecond: item stacks taken into your inventory in 1 second
 *     while a container is open (a fast person shift-clicks about 8-10)
 */
export const CHEST_STEAL = { maxLookAngle: 75, maxOpensPerSecond: 3, maxStacksPerSecond: 15 };

/**
 * Checks (or parts of checks) that are new and may still have bugs. They say
 * [BETA] in the chest GUI, in Rubedo Settings → Auto Mod and in their
 * alerts, so a false flag gets reported as beta feedback. `true` = the whole
 * check; otherwise only the part whose alert detail starts with `detail`.
 * Remove an entry once the check has proven itself.
 * @type {Record<string, true | {part: string, detail: string | string[]}>}
 */
export const BETA_CHECKS = {
  // Proven in game and out of beta in v2.16.0: Phase, Jesus, GhostHand,
  // Velocity, Vehicle, Fast Break, Nuker through walls and ElytraFly.
  chestSteal: true,
  rubberBand: true,
  place: { part: "Scaffold", detail: "scaffold:" },
  cbe: { part: "Enchanted food and other items", detail: "enchanted item that can't be enchanted:" },
  fly: { part: "Long teleports and NoFall", detail: ["teleported ", "nofall:"] },
  speed: { part: "B-hop and V-hop", detail: ["bhop:", "vhop:"] },
};
/** Is this alert from a beta check (or a beta part of one)? @param {string} module @param {string} detail */
export function isBetaFlag(module, detail) {
  const b = BETA_CHECKS[module];
  return b === true || (!!b && [b.detail].flat().some((d) => detail.startsWith(d)));
}
/** Lines explaining a check's beta status (empty when it's stable). @param {string} module */
export function betaNote(module) {
  const b = BETA_CHECKS[module];
  if (!b) return [];
  return b === true
    ? ["§e[BETA] This check is new and may have", "§ebugs. Report false flags on Discord."]
    : [`§e[BETA] ${b.part} ${b.part.includes(" and ") ? "are" : "is"} new and may have`, "§ebugs. Report false flags on Discord."];
}

/** Blocks that may be broken quickly (original VAILD_BLOCK_TAGS) */
export const FAST_BREAK_BLOCK_TAGS = ["snow", "lush_plants_replaceable", "azalea_log_replaceable", "minecraft:crop", "fertilize_area"];

/** Blocks that can never be broken in survival */
export const IMPOSSIBLE_BREAKS = [
  "minecraft:bedrock",
  "minecraft:barrier",
  "minecraft:command_block",
  "minecraft:chain_command_block",
  "minecraft:repeating_command_block",
  "minecraft:structure_block",
  "minecraft:end_portal_frame",
  "minecraft:end_gateway",
  "minecraft:end_portal",
  "minecraft:invisible_bedrock",
  "minecraft:reinforced_deepslate",
];

/** Max length of an item's custom name (original MAX_NAMETAG_LENGTH) */
export const MAX_NAMETAG_LENGTH = 32;

/** Entities that get removed on spawn (original CBE_ENTITIES) */
export const CBE_ENTITIES = ["minecraft:command_block_minecart", "minecraft:npc", "minecraft:agent"];

/**
 * Items non-staff can't hold. Supports "*" wildcards.
 * Trimmed from the original list: legit survival items that were
 * flagged in 2022 (fish/axolotl/tadpole buckets, powder snow bucket,
 * bee nests and beehives) were removed.
 */
export const BANNED_ITEMS = [
  "minecraft:*_spawn_egg",
  "minecraft:spawn_egg",
  "minecraft:allow",
  "minecraft:deny",
  "minecraft:barrier",
  "minecraft:bedrock",
  "minecraft:border_block",
  "minecraft:command_block",
  "minecraft:chain_command_block",
  "minecraft:repeating_command_block",
  "minecraft:command_block_minecart",
  "minecraft:structure_block",
  "minecraft:structure_void",
  "minecraft:jigsaw",
  "minecraft:debug_stick",
  "minecraft:light_block*",
  "minecraft:invisible_bedrock",
  "minecraft:invisiblebedrock",
  "minecraft:moving_block",
  "minecraft:movingblock",
  "minecraft:piston_arm_collision",
  "minecraft:sticky_piston_arm_collision",
  "minecraft:mob_spawner",
  "minecraft:spawner",
  "minecraft:trial_spawner",
  "minecraft:vault",
  "minecraft:end_portal_frame",
  "minecraft:end_portal",
  "minecraft:end_gateway",
  "minecraft:portal",
  "minecraft:frosted_ice",
  "minecraft:reinforced_deepslate",
  "minecraft:budding_amethyst",
  "minecraft:fire",
  "minecraft:soul_fire",
  "minecraft:water",
  "minecraft:flowing_water",
  "minecraft:lava",
  "minecraft:flowing_lava",
  "minecraft:bubble_column",
  "minecraft:info_update",
  "minecraft:info_update2",
  "minecraft:unknown",
  "minecraft:reserved*",
  "minecraft:netherreactor",
  "minecraft:glowingobsidian",
  "minecraft:client_request_placeholder_block",
  "minecraft:npc_spawn",
  "minecraft:camera",
  // Education Edition items
  "minecraft:balloon",
  "minecraft:chemical_heat",
  "minecraft:chemistry_table",
  "minecraft:compound",
  "minecraft:compoundcreator",
  "minecraft:glow_stick",
  "minecraft:hard_glass*",
  "minecraft:hard_stained_glass*",
  "minecraft:ice_bomb",
  "minecraft:medicine",
  "minecraft:rapid_fertilizer",
  "minecraft:sparkler",
  "minecraft:underwater_torch",
  "minecraft:colored_torch*",
];

/** Blocks non-staff can't place (original BANNED_BLOCKS) */
export const BANNED_BLOCKS = ["minecraft:moving_block", "minecraft:piston_arm_collision", "minecraft:sticky_piston_arm_collision"];

/*
|--------------------------------------------------------------------------
| Live settings (Nerd Settings)
|--------------------------------------------------------------------------
| Settings the Owner and Co-Owners can change in game in Rubedo Settings →
| Nerd Settings. These are the defaults; in-game changes are saved in the
| world and override them.
*/
export const LIVE = {
  showRolesInChat: SHOW_ROLES_IN_CHAT,
  chatPrefix: CHAT_PREFIX,
  operatorsAreStaff: OPERATORS_ARE_STAFF,
  checkOperators: CHECK_OPERATORS,
  deopMembers: DEOP_MEMBERS,
  // A little secret in Nerd Settings → General: the crown icon becomes a pig wearing it
  technoFan: false,
  // Beta testing (to catch bugs): anti-cheat alerts (flags and automatic
  // punishments) go to everyone, Members too, and game operators are checked
  // by the anti-cheat. Off by default; turning it off undoes both.
  alertsToEveryone: false,
  // Auto Mod punishments: off = the anti-cheat only alerts (flags, setbacks
  // and cancelled hacks still happen) and never kicks, bans or mutes anyone
  autoPunish: true,
  // Anti-Bot: CAPTCHA for new players, and kick anyone who connects but never
  // spawns in (ad bots). Off by default. Numbers in ANTI_BOT.
  antiBot: false,
  // Fly: catch long teleports (Click TP over MOVEMENT.longTeleport blocks).
  // Off by default: command block teleports would be flagged unless they add
  // the rubedo:tp tag first. Blink (4-64 blocks) is always checked.
  catchLongTeleports: false,
  pvpMode: "normal", // PvP combat control: "normal" or "relaxed" (only obvious hackers)
  guiMoveItems: /** @type {string} */ (GUI_MOVE_ITEMS),
  impossibleBreakTime: IMPOSSIBLE_BREAK_TIME,
};

/**
 * Anti-Bot (Nerd Settings → General → Anti-Bot; off by default)
 *   spawnSeconds: connected but not spawned in after this long → kicked (slow
 *     phones can take a while to load, so keep it generous)
 *   captchaSeconds: time a new player has to type the CAPTCHA code
 *   tries: wrong codes before they're kicked
 */
export const ANTI_BOT = { spawnSeconds: 90, captchaSeconds: 120, tries: 3 };

/**
 * Ore Alerts (Rubedo Settings → Ore Alerts; off by default).
 *   veinSeconds: a vein is finished when nothing was mined from it this long
 *   mildAmount / watchAmount / windowMinutes: someone who mines this many of one
 *     ore within that many minutes gets a mild "might want to check on them"
 *     (30-49 in 1 hour) or a strong "keep an eye on them!" (50+, which stays on
 *     every alert until they leave)
 *   suspectAmount / suspectMinutes: this many of one ore within that many
 *     minutes (2 stacks in 1.5 hours), counted across rejoins, marks them as an
 *     X-RAY SUSPECT on their status until an admin removes the mark
 */
export const ORE_ALERTS = { veinSeconds: 8, mildAmount: 30, watchAmount: 50, windowMinutes: 60, suspectAmount: 128, suspectMinutes: 90 };

/**
 * Texts players see. Fill-ins: {player} {reason} {by} {check}.
 */
export const MESSAGES = {
  skyJailTitle: "§c§lYou have been flagged!",
  skyJailSubtitle: "§eIf this was a mistake, contact the Admins immediately!",
  skyJailActionBar: "§5You are being held in the sky jail §8| §7Reason: §f{reason}",
  skyJailTitleSeconds: 5,
  autoKickTitle: "§cYou have been kicked!",
  autoKickReason: "§aReason: §fHacking: {check}",
  banTitle: "§cYou have been banned!",
  lockdownTitle: "§c§lServer lockdown",
  lockdownText: "§7The server was locked by §f{by}§7. Please try again later.",
};

/** Fill {player}, {reason}, {by}, {check} into a message. @param {string} text @param {Record<string, string>} vars */
export function fill(text, vars) {
  return String(text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}
