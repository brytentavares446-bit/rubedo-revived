import { world, system, Player } from "@minecraft/server";
import { MODULES, MOVEMENT as M, LIVE } from "../config.js";
import { flag, exempt, moduleOn, gameModeOf, effectLevel, teleportedByRubedo, skipNotice, isValid, isStaff, isOperator } from "../core/utils.js";
import { isFrozen } from "../moderation/freeze.js";

/**
 * Minecraft Bedrock Anti Fly / Speed
 * @license MIT
 * @author Smell of curry, moisesgamingtv9 (original anti fly), Rubedo Revived
 * --------------------------------------------------------------------------
 * The original anti fly measured horizontal velocity while the player
 * wasn't tagged "on_ground" by a player.json animation controller. This
 * version reads movement state straight from the Script API and checks:
 *   fly:   survival flight, rising higher than a jump, hovering mid-air,
 *          claiming to be on the ground over air (NoFall / ground spoof),
 *          blinking / short teleports
 *   speed: horizontal speed averaged over 5 ticks
 *   nofall: landing from a big fall without Minecraft hurting you (fly)
 *   jesus: standing or walking on top of water or lava
 *   phase: moving while your body is inside full solid blocks (noclip),
 *          MOVEMENT.phaseTicks ticks in a row, or walking straight through one
 * Like the original, cheaters get teleported back to their last grounded
 * location (optionally with damage).
 * --------------------------------------------------------------------------
 */

const WINDOW = 5;
const SLOW_BLOCKS = ["web", "powder_snow", "sweet_berry_bush", "scaffolding", "vine", "ladder", "honey_block"];

/**
 * @typedef {{x:number,y:number,z:number}} V3
 * @typedef {{last?: V3, lastDim?: string, safe?: V3 & {dim: string}, hist: {x:number,z:number,t:number}[],
 *   ignoreUntil: number, speedBuf: number, phaseBuf: number, jesus: number, phaseGraceUntil?: number, dead?: boolean, still?: number, lastSpeed?: number, wasInside?: boolean, phaseEntered?: boolean, phaseBlocks?: Set<string>, spoofBuf: number, airTicks: number, groundY?: number,
 *   hover: number, lastIce: number, bounceUntil: number, lastHurt: number, glideClimb?: number, glideHover?: number, glideFast?: number, glideSpeed?: number, knocked?: number, knockLen?: number, lastChorus?: number, lastDy?: number, lastFallHurt?: number, fallPeak?: number, lastPearl: number, lastLaunch: number,
 *   trail: {x:number,y:number,z:number,t:number}[], snaps?: number[], frozenAir?: number, frozenGlide?: number,
 *   airPrev?: V3, hopBad?: number, badJumps?: number[], vhops?: number[], lowCeiling?: number, phaseEntry?: {t: number, x: number, y: number, z: number, b: V3, id: string}, soulUntil?: number, soulLvl?: number,
 *   momentumUntil?: number, rot?: {x: number, y: number}, idle?: number}} MoveState
 */
/** @type {Map<string, MoveState>} */
/**
 * Command blocks: `tag @p add rubedo:tp` right before the `tp` and Rubedo lets
 * that teleport through, however long the server lags (removed on arrival).
 * Players can't add tags without cheats, so Click TP hacks are still caught.
 */
export const TP_TAG = "rubedo:tp";

const states = new Map();

/**
 * Ticks since the player last moved or turned their head. A game that stops
 * sending anything (a phone switched to another app, a frozen game) stays
 * exactly still. @param {Player} player
 */
export function idleTicks(player) {
  return states.get(player.id)?.idle ?? 0;
}

/** Where the player was over the last `ticks` ticks (newest last), for lag compensation @param {string} id @param {number} ticks */
export function recentPositions(id, ticks) {
  const s = states.get(id);
  if (!s?.trail) return [];
  const now = system.currentTick;
  return s.trail.filter((t) => now - t.t <= ticks);
}

/** @param {Player} player */
function getState(player) {
  let s = states.get(player.id);
  if (!s) {
    s = { hist: [], ignoreUntil: system.currentTick + 40, speedBuf: 0, phaseBuf: 0, jesus: 0, spoofBuf: 0, airTicks: 0, hover: 0,
      lastIce: -1e9, bounceUntil: -1e9, lastHurt: -1e9, lastPearl: -1e9, lastLaunch: -1e9, trail: [] };
    states.set(player.id, s);
  }
  return s;
}

/** @param {import("@minecraft/server").Dimension} dim */
function blockAt(dim, x, y, z) {
  try {
    return dim.getBlock({ x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) });
  } catch {
    return undefined;
  }
}

/**
 * Full solid blocks you can't be inside. Only blocks known to be full cubes:
 * slabs, stairs, fences, doors, trapdoors, panes, plants, snow layers, and
 * blocks you sink into (mud, soul sand) or that fall on you (sand, gravel)
 * are never counted.
 */
const SOLID = new Set([
  "stone", "cobblestone", "mossy_cobblestone", "deepslate", "cobbled_deepslate", "granite", "diorite", "andesite",
  "polished_granite", "polished_diorite", "polished_andesite", "tuff", "calcite", "smooth_stone", "stone_bricks",
  "mossy_stone_bricks", "cracked_stone_bricks", "deepslate_bricks", "deepslate_tiles", "polished_deepslate", "bricks",
  "sandstone", "red_sandstone", "netherrack", "nether_bricks", "end_stone", "blackstone", "polished_blackstone", "basalt",
  "polished_basalt", "smooth_basalt", "obsidian", "crying_obsidian", "bedrock", "dirt", "coarse_dirt", "rooted_dirt",
  "grass_block", "mycelium", "podzol", "clay", "packed_mud", "mud_bricks", "iron_block", "gold_block", "diamond_block",
  "emerald_block", "lapis_block", "redstone_block", "coal_block", "copper_block", "netherite_block", "ancient_debris",
  "amethyst_block", "prismarine", "quartz_block", "terracotta", "crafting_table", "bookshelf", "pumpkin", "melon_block",
  "packed_ice", "blue_ice", "snow", "glowstone", "crimson_nylium", "warped_nylium", "magma", "dripstone_block",
]);
/** @param {string | undefined} typeId */
export function isFullSolid(typeId) {
  if (!typeId) return false;
  const id = typeId.replace("minecraft:", "");
  if (SOLID.has(id)) return true;
  if (/slab|stairs|wall|fence|door|pane|button|plate|sign|carpet|leaves|glass/.test(id)) return false;
  return /_ore$|_(log|wood|planks|hyphae)$|^(stripped_)?(crimson|warped)_stem$|_concrete$|_wool$|_terracotta$/.test(id);
}

/**
 * The full solid block the player's body is inside, if any. Checks the
 * center of the body low down, so standing against walls or crawling under
 * trapdoors never counts. @param {Player} player
 */
// Blocks mined in the last 5 minutes. A mine that refills itself (a command
// block putting the stone back) can put a block right where a player is
// standing or walking: that block isn't one they walked through.
const MINED_TICKS = 6000;
/** @type {Map<string, number>} */
const mined = new Map();
/** @param {string} dimId @param {number} x @param {number} y @param {number} z */
const minedKey = (dimId, x, y, z) => `${dimId}|${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`;
world.afterEvents.playerBreakBlock.subscribe(({ block, dimension }) => {
  try {
    const l = block.location;
    mined.set(minedKey(dimension.id, l.x, l.y, l.z), system.currentTick);
    if (mined.size > 50000) {
      for (const [k, t] of mined) if (system.currentTick - t > MINED_TICKS) mined.delete(k);
      while (mined.size > 50000) mined.delete(/** @type {string} */ (mined.keys().next().value));
    }
  } catch {}
});
/** A block mined a moment ago (that came back: a refilling mine). @param {import("@minecraft/server").Dimension} dim @param {number} x @param {number} y @param {number} z */
function refilled(dim, x, y, z) {
  const t = mined.get(minedKey(dim.id, x, y, z));
  return t !== undefined && system.currentTick - t <= MINED_TICKS;
}

function insideBlock(player) {
  const { x, y, z } = player.location;
  for (const dy of [0.2, 0.5]) {
    const b = blockAt(player.dimension, x, y + dy, z);
    if (b && isFullSolid(b.typeId) && !refilled(player.dimension, x, y + dy, z)) return b;
  }
  return undefined;
}

/**
 * The full solid block the body went straight through between last tick and
 * this one, if any. Only counts points deep in a block's middle (0.3 from its
 * sides, half a body width), and only moves of 1 block or less: a real player
 * cutting a corner can never get that deep (it would take a 1.08 block move).
 * @param {import("@minecraft/server").Dimension} dim @param {V3} loc @param {number} dx @param {number} dy @param {number} dz
 */
function passedThrough(dim, loc, dx, dy, dz) {
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.05 || len > 1) return undefined;
  const steps = Math.ceil(len / 0.05);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = loc.x - dx * (1 - t), y = loc.y - dy * (1 - t), z = loc.z - dz * (1 - t);
    const fx = x - Math.floor(x), fz = z - Math.floor(z);
    if (fx < 0.3 || fx > 0.7 || fz < 0.3 || fz > 0.7) continue;
    for (const h of [0.2, 0.5]) {
      const b = blockAt(dim, x, y + h, z);
      if (b && isFullSolid(b.typeId) && !refilled(dim, x, y + h, z)) return b.typeId;
    }
  }
  return undefined;
}

/** A solid block right under the feet (within 0.1). @param {Player} player */
function touchingGround(player) {
  const { x, y, z } = player.location;
  const r = 0.3;
  for (const [ox, oz] of [[0, 0], [r, r], [r, -r], [-r, r], [-r, -r]]) {
    const b = blockAt(player.dimension, x + ox, y - 0.1, z + oz);
    if (b && !b.isAir && !b.isLiquid) return true;
  }
  return false;
}

/**
 * Standing on the surface of water or lava: liquid right under the feet,
 * air at the feet, and nothing solid (or a mob / boat) to stand on.
 * @param {Player} player
 */
function onLiquid(player) {
  const { x, y, z } = player.location;
  const below = blockAt(player.dimension, x, y - 0.1, z);
  if (!below?.isLiquid && !/^minecraft:(flowing_)?(water|lava)$/.test(below?.typeId ?? "")) return false;
  const feet = blockAt(player.dimension, x, y + 0.1, z);
  if (!feet || !feet.isAir) return false; // in it, or on a lily pad / carpet
  if (touchingGround(player)) return false;
  try {
    return !player.dimension.getEntities({ location: { x, y: y - 0.5, z }, maxDistance: 1.5, excludeTypes: ["minecraft:item"] }).some((e) => e.id !== player.id);
  } catch {
    return false;
  }
}

/** Blocks that soften or stop fall damage (a bed, not bedrock) */
const SOFT_LANDING = /slime|hay_block|honey|powder_snow|web|scaffolding|water|bubble|vine|ladder|sweet_berry|(^minecraft:|_)bed$/;

/** Did they land on (or in) something soft: hay, slime, a bed, water, a waterlogged block…? @param {import("@minecraft/server").Dimension} dim @param {V3} loc */
function softLanding(dim, loc) {
  for (const dy of [-0.2, 0.1]) {
    const b = blockAt(dim, loc.x, loc.y + dy, loc.z);
    if (!b) continue;
    if (SOFT_LANDING.test(b.typeId)) return true;
    try {
      if (b.isWaterlogged) return true;
    } catch {}
  }
  return false;
}

/** Is fall damage on in this world? (/gamerule falldamage false: nobody gets hurt by falls) */
function fallDamageOn() {
  try {
    return world.gameRules.fallDamage !== false;
  } catch {
    return true;
  }
}

/** The player is holding a mace (a mace smash cancels the fall damage) @param {Player} player */
function holdsMace(player) {
  try {
    return player.getComponent("minecraft:equippable")?.getEquipment(/** @type {any} */ ("Mainhand"))?.typeId === "minecraft:mace";
  } catch {
    return false;
  }
}

/** Their mace has Wind Burst @param {Player} player */
function maceWindBurst(player) {
  try {
    const item = player.getComponent("minecraft:equippable")?.getEquipment(/** @type {any} */ ("Mainhand"));
    const e = /** @type {any} */ (item?.getComponent("minecraft:enchantable"))?.getEnchantments() ?? [];
    return e.some((/** @type {any} */ x) => String(x.type?.id ?? x.type).replace("minecraft:", "") === "wind_burst");
  } catch {
    return false;
  }
}

/**
 * Entities players can stand on, [half width, height]. A happy ghast is
 * 4 blocks tall, so the usual "something right under the feet" check misses it.
 * @type {Record<string, [number, number]>}
 */
const STAND_ON = {
  "minecraft:happy_ghast": [2.1, 4.0],
  "minecraft:boat": [0.75, 0.6],
  "minecraft:chest_boat": [0.75, 0.6],
  "minecraft:minecart": [0.5, 0.75],
  "minecraft:shulker": [0.55, 1.05],
  "minecraft:player": [0.35, 1.8],
};
/** Standing on top of a happy ghast, a boat, a shulker…? @param {Player} player */
function onEntityTop(player) {
  const { x, y, z } = player.location;
  try {
    return player.dimension.getEntities({ location: { x, y: y - 2.5, z }, maxDistance: 4.5, excludeTypes: ["minecraft:item"] }).some((e) => {
      if (e.id === player.id) return false;
      const [hw, h] = STAND_ON[e.typeId] ?? [0.6, 1.8];
      const l = e.location;
      return Math.abs(y - (l.y + h)) <= 0.6 && Math.abs(x - l.x) <= hw + 0.35 && Math.abs(z - l.z) <= hw + 0.35;
    });
  } catch {
    return false;
  }
}

/** Fall damage they should take from this fall (Feather Falling, Protection, Resistance, Jump Boost). @param {Player} player @param {number} fell */
function fallDamage(player, fell) {
  let dmg = fell - 3 - effectLevel(player, "jump_boost");
  let epf = 0;
  try {
    const eq = player.getComponent("minecraft:equippable");
    for (const slot of ["Head", "Chest", "Legs", "Feet"]) {
      const ench = eq?.getEquipment(/** @type {any} */ (slot))?.getComponent("minecraft:enchantable");
      epf += ench?.getEnchantment("protection")?.level ?? 0;
      if (slot === "Feet") epf += 3 * (ench?.getEnchantment("feather_falling")?.level ?? 0);
    }
  } catch {}
  dmg *= 1 - Math.min(20, epf) * 0.04;
  dmg *= 1 - Math.min(1, 0.2 * effectLevel(player, "resistance"));
  return dmg;
}

/**
 * They landed from a big fall: if Minecraft doesn't hurt them within half a
 * second, it's NoFall. They're flagged and get the damage they skipped.
 * @param {Player} player @param {number} fell @param {number} landed
 */
function expectFallDamage(player, fell, landed) {
  const dmg = fallDamage(player, fell);
  if (dmg < 2) return; // so little a real fall might not hurt (armor, rounding)
  system.runTimeout(() => {
    try {
      const s = states.get(player.id);
      if (!s || !isValid(player) || (s.lastFallHurt ?? -1e9) >= landed - 2 || gameModeOf(player) !== "survival" && gameModeOf(player) !== "adventure") return;
      flag(player, "fly", `nofall: fell ${fell.toFixed(1)} blocks and took no damage`, 2);
      player.applyDamage(Math.floor(dmg), { cause: /** @type {any} */ ("fall") });
    } catch {}
  }, 10);
}

/**
 * The top of the block within `depth` under their feet (any non-air,
 * non-liquid block, leaves too), if there is one. @param {Player} player @param {number} depth
 */
function blockTopUnder(player, depth) {
  const { x, y, z } = player.location;
  const r = 0.3;
  for (const d of [0.1, 0.35, depth]) {
    for (const [ox, oz] of [[0, 0], [r, r], [r, -r], [-r, r], [-r, -r]]) {
      const b = blockAt(player.dimension, x + ox, y - d, z + oz);
      if (b && !b.isAir && !b.isLiquid) return Math.floor(y - d) + 1;
    }
  }
  return undefined;
}

/**
 * Ender pearls they threw, followed until they land: pearl id → where it is.
 * A teleport to where their pearl landed is fine, however long it flew.
 * @type {Map<string, {owner: string, entity: import("@minecraft/server").Entity, loc: import("@minecraft/server").Vector3, dim: string, landedAt?: number}>}
 */
const pearls = new Map();

world.afterEvents.entitySpawn.subscribe(({ entity }) => {
  try {
    if (entity.typeId !== "minecraft:ender_pearl") return;
    let owner;
    try {
      owner = /** @type {any} */ (entity.getComponent("minecraft:projectile"))?.owner?.id;
    } catch {}
    if (!owner) {
      // No owner given: the player who just threw a pearl right next to it
      const now = system.currentTick;
      const near = world.getPlayers().find((p) => {
        const s = states.get(p.id);
        const l = p.location, e = entity.location;
        return s && now - s.lastPearl < 5 && p.dimension.id === entity.dimension.id && Math.hypot(l.x - e.x, l.y + 1.5 - e.y, l.z - e.z) < 4;
      });
      owner = near?.id;
    }
    if (owner) pearls.set(entity.id, { owner, entity, loc: { ...entity.location }, dim: entity.dimension.id });
  } catch {}
});

/** Follow each pearl; keep a landed one for a second, so the teleport can match it */
function trackPearls() {
  const now = system.currentTick;
  for (const [id, p] of pearls) {
    let valid = false;
    try {
      valid = p.entity.isValid;
      if (valid) p.loc = { ...p.entity.location };
    } catch {}
    if (!valid) {
      p.landedAt ??= now;
      if (now - p.landedAt > 20) pearls.delete(id);
    }
    if (!world.getPlayers().some((pl) => pl.id === p.owner)) pearls.delete(id);
  }
}

/** Did they land where one of their pearls is (or just was)? Uses it up. @param {Player} player @param {V3} loc */
function pearlLanded(player, loc) {
  for (const [id, p] of pearls) {
    if (p.owner !== player.id || p.dim !== player.dimension.id) continue;
    if (Math.hypot(p.loc.x - loc.x, p.loc.y - loc.y, p.loc.z - loc.z) <= M.pearlRadius) {
      pearls.delete(id);
      return true;
    }
  }
  return false;
}

/** Teleported right next to a staff member or operator (they ran /tp <player> @s). @param {Player} player @param {V3} loc */
function nextToStaff(player, loc) {
  if (M.staffTpRadius <= 0) return false;
  return world.getPlayers().some((p) => {
    if (p.id === player.id || p.dimension.id !== player.dimension.id) return false;
    const l = p.location;
    return Math.hypot(l.x - loc.x, l.y - loc.y, l.z - loc.z) <= M.staffTpRadius && (isStaff(p) || isOperator(p));
  });
}

/** @param {Player} player */
function supported(player) {
  const { x, y, z } = player.location;
  const r = 0.35;
  /** Below the bottom of the world is the void, not ground (Minecraft gives back nothing there) */
  let minY = -64;
  try {
    minY = player.dimension.heightRange.min;
  } catch {}
  for (const dy of [0.05, 0.55]) {
    if (y - dy < minY) continue;
    for (const [ox, oz] of [[0, 0], [r, r], [r, -r], [-r, r], [-r, -r]]) {
      const b = blockAt(player.dimension, x + ox, y - dy, z + oz);
      if (!b || (!b.isAir && !b.isLiquid)) return true;
    }
  }
  return onEntity(player);
}

/** Standing on a mob, a boat, someone's head or a happy ghast's back? @param {Player} player */
function onEntity(player) {
  const { x, y, z } = player.location;
  try {
    // Mobs, boats and other players (landing on someone's head in PvP)
    if (player.dimension.getEntities({ location: { x, y: y - 0.5, z }, maxDistance: 1.5, excludeTypes: ["minecraft:item"] }).some((e) => e.id !== player.id)) return true;
  } catch {
    return true;
  }
  // Big ones: standing on the back of a happy ghast
  return onEntityTop(player);
}

/**
 * Rubber-band: did this move take them straight back (against the way they
 * were going) to a spot they were at in the last 2 seconds? That's the
 * server pulling them back, not a jump forward like blink.
 * @param {MoveState} s @param {V3} loc @param {number} dx @param {number} dy @param {number} dz @param {number} now
 */
function snappedBack(s, loc, dx, dy, dz, now) {
  const t = s.trail;
  if (t.length < 2) return false;
  const p1 = t[t.length - 1], p0 = t[t.length - 2];
  const vx = p1.x - p0.x, vy = p1.y - p0.y, vz = p1.z - p0.z;
  if (Math.hypot(vx, vy, vz) < 0.05 || dx * vx + dy * vy + dz * vz >= 0) return false;
  for (let i = t.length - 2; i >= 0 && now - t[i].t <= 40; i--) {
    if (Math.hypot(loc.x - t[i].x, loc.y - t[i].y, loc.z - t[i].z) <= 1) return true;
  }
  return false;
}

/** Something solid right over their head (a ceiling stops a jump short) @param {import("@minecraft/server").Dimension} dim @param {V3} at */
function headBlocked(dim, at) {
  const r = 0.3;
  for (const h of [1.9, 2.3]) {
    for (const [ox, oz] of [[0, 0], [r, r], [r, -r], [-r, r], [-r, -r]]) {
      const b = blockAt(dim, at.x + ox, at.y + h, at.z + oz);
      if (b && !b.isAir && !b.isLiquid) return true;
    }
  }
  return false;
}

/** Jump Boost: how high a jump goes at this level (blocks), from Minecraft's jump physics @type {Map<number, number>} */
const jumpHeights = new Map();
/** @param {number} level */
function jumpHeight(level) {
  let h = jumpHeights.get(level);
  if (h === undefined) {
    let v = 0.42 + 0.1 * level, y = 0;
    h = 0;
    for (let i = 0; i < 2000 && v > 0; i++) {
      y += v;
      h = Math.max(h, y);
      v = (v - 0.08) * 0.98;
    }
    jumpHeights.set(level, h);
  }
  return h;
}

/** Soul Speed level on their boots (0 = none) @param {Player} player */
function soulSpeed(player) {
  try {
    const e = /** @type {any} */ (player.getComponent("minecraft:equippable")?.getEquipment(/** @type {any} */ ("Feet"))?.getComponent("minecraft:enchantable"))?.getEnchantments() ?? [];
    return e.find((/** @type {any} */ x) => String(x.type?.id ?? x.type).replace("minecraft:", "") === "soul_speed")?.level ?? 0;
  } catch {
    return 0;
  }
}

/** Sliding down the side of a honey block (that stops fall damage) @param {import("@minecraft/server").Dimension} dim @param {V3} at */
function besideHoney(dim, at) {
  for (const [ox, oz] of [[0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45]]) {
    for (const h of [0.2, 1]) {
      if (blockAt(dim, at.x + ox, at.y + h, at.z + oz)?.typeId.includes("honey_block")) return true;
    }
  }
  return false;
}

/** Was there an end gateway right where they were? (it teleports them far, in the same dimension) @param {import("@minecraft/server").Dimension} dim @param {V3} at */
function gatewayNear(dim, at) {
  for (let ox = -1; ox <= 1; ox++) {
    for (let oy = -1; oy <= 2; oy++) {
      for (let oz = -1; oz <= 1; oz++) {
        if (blockAt(dim, at.x + ox, at.y + oy, at.z + oz)?.typeId === "minecraft:end_gateway") return true;
      }
    }
  }
  return false;
}

/** Another player or a mob right against them: bumping into each other pushes you in the air @param {Player} player */
function crowded(player) {
  try {
    const l = player.location;
    return player.dimension.getEntities({ location: { x: l.x, y: l.y + 0.9, z: l.z }, maxDistance: 1.6, excludeTypes: ["minecraft:item", "minecraft:xp_orb"] }).some((e) => e.id !== player.id);
  } catch {
    return false;
  }
}

/**
 * B-hop and V-hop [BETA] (part of Speed). In the air Minecraft always slows
 * you down (91% of your speed each tick) and you can only steer a little, and
 * a jump always slows down going up and speeds up gradually coming down.
 * B-hop keeps its speed in the air or turns sharply with no slowdown; V-hop
 * goes up and then straight back down. Returns what to flag, if anything.
 * @param {Player} player @param {MoveState} s @param {number} now @param {import("@minecraft/server").Dimension} dim
 * @param {V3} loc @param {number} dx @param {number} dy @param {number} dz @param {boolean} ok checked this tick (moved, no lag, nothing pushing them)
 */
function hops(player, s, now, dim, loc, dx, dy, dz, ok) {
  const prev = s.airPrev;
  const air = !player.isOnGround;
  s.airPrev = ok && air ? { x: dx, y: dy, z: dz } : undefined;
  if (!ok || !air) s.hopBad = 0;
  if (!ok || !prev) return undefined;
  // V-hop: going up, then falling fast right away (no ceiling in the way)
  if (prev.y > 0.1 && dy < -0.1 && dy < (prev.y - 0.08) * 0.98 - 0.3 && !headBlocked(dim, { x: loc.x, y: loc.y - dy, z: loc.z })) {
    s.vhops = (s.vhops ?? []).filter((t) => now - t < 100);
    s.vhops.push(now);
    if (s.vhops.length >= M.vhopCount) {
      const n = s.vhops.length;
      s.vhops = [];
      return `vhop: went up and straight back down ${n} times in 5s`;
    }
  }
  if (!air) return undefined;
  // B-hop: more speed than the air allows, or a sharp turn with no slowdown
  const px = prev.x * 0.91, pz = prev.z * 0.91;
  const v = Math.hypot(dx, dz), p = Math.hypot(px, pz);
  if (v < 0.2) return undefined;
  const tol = 0.026 + M.airTolerance + 0.01 * effectLevel(player, "speed");
  const bad = v - p > tol || (v >= p * 0.9 && Math.hypot(dx - px, dz - pz) > tol + 0.02);
  if (!bad || crowded(player)) return undefined;
  s.hopBad = (s.hopBad ?? 0) + 1;
  // 2 bad ticks make a bad jump (a hack that never lands: every 10 more)
  if (s.hopBad !== 2 && (s.hopBad < 12 || s.hopBad % 10 !== 2)) return undefined;
  s.badJumps = (s.badJumps ?? []).filter((t) => now - t < 100);
  s.badJumps.push(now);
  if (s.badJumps.length < M.bhopJumps) return undefined;
  const n = s.badJumps.length;
  s.badJumps = [];
  return `bhop: no air slowdown in ${n} jumps in 5s (${v.toFixed(2)} blocks a tick)`;
}

/** Count a pull-back; enough of them close together is flagged (alert only by default) @param {Player} player @param {MoveState} s @param {number} now */
function countSnap(player, s, now) {
  if (!moduleOn("rubberBand") || exempt(player, "rubberBand")) return;
  const window = M.rubberBandSeconds * 20;
  s.snaps = (s.snaps ?? []).filter((t) => now - t < window);
  s.snaps.push(now);
  if (s.snaps.length >= M.rubberBandCount) {
    const n = s.snaps.length;
    s.snaps = [];
    flag(player, "rubberBand", `pulled back ${n} times in ${M.rubberBandSeconds}s (movement hack?)`);
  }
}

/** @param {MoveState} s @param {V3} loc */
function reset(s, loc, dim, now) {
  s.last = { x: loc.x, y: loc.y, z: loc.z };
  s.lastDim = dim;
  s.hist = [{ x: loc.x, z: loc.z, t: now }];
  s.trail = [{ x: loc.x, y: loc.y, z: loc.z, t: now }];
  s.airTicks = 0;
  s.hover = 0;
  s.frozenAir = 0;
  s.frozenGlide = 0;
  s.groundY = loc.y;
  // A teleport (or respawn, or a portal) isn't a fall: falling from up high,
  // then teleported down, mustn't look like a huge fall with no damage
  s.fallPeak = undefined;
  // A teleport isn't their speed: it mustn't become a huge lag allowance
  s.lastSpeed = 0;
  s.still = 0;
  // After a teleport or join, being inside a block is "stuck", not phase
  s.phaseBuf = 0;
  s.wasInside = true;
  s.phaseEntered = false;
  s.phaseBlocks?.clear();
  s.airPrev = undefined;
  s.hopBad = 0;
}

/**
 * Rubedo moved this player on purpose (e.g. pushed out of a region): don't
 * count it as speed/fly. @param {Player} player
 */
export function ignoreMove(player) {
  const s = getState(player);
  s.last = undefined;
  s.ignoreUntil = system.currentTick + 10;
}

/** Teleport back to the last grounded location (original PreviousLocation.back). @param {Player} player @param {MoveState} s */
function setback(player, s) {
  s.ignoreUntil = system.currentTick + 3;
  s.hist = [];
  s.trail = [];
  s.airTicks = 0;
  s.hover = 0;
  s.frozenAir = 0;
  s.frozenGlide = 0;
  s.fallPeak = undefined;
  s.airPrev = undefined;
  s.hopBad = 0;
  s.phaseBuf = 0;
  s.phaseEntered = false;
  s.phaseBlocks?.clear();
  s.groundY = undefined;
  const target = s.safe;
  if (!target) return;
  player.teleport({ x: target.x, y: target.y, z: target.z }, { dimension: world.getDimension(target.dim), keepVelocity: false });
  s.last = { x: target.x, y: target.y, z: target.z };
  if (MODULES.fly.damageOnSetback) {
    try {
      player.applyDamage(4);
    } catch {}
  }
}

/** @param {Player} player @param {"fly"|"speed"|"phase"|"jesus"} module @param {string} detail @param {MoveState} s */
function fail(player, module, detail, s, weight = 1) {
  flag(player, module, detail, weight);
  setback(player, s);
}

/** @param {Player} player */
function check(player) {
  const now = system.currentTick;
  const s = getState(player);
  const loc = player.location;
  const dim = player.dimension;

  // Idle: not moving and not turning their head (a game that stopped sending)
  let rot;
  try {
    rot = player.getRotation?.();
  } catch {}
  const turned = !!rot && (!s.rot || Math.abs(rot.x - s.rot.x) > 0.01 || Math.abs(rot.y - s.rot.y) > 0.01);
  if (rot) s.rot = { x: rot.x, y: rot.y };
  const at = s.last;
  s.idle = !turned && at && Math.abs(loc.x - at.x) < 0.001 && Math.abs(loc.y - at.y) < 0.001 && Math.abs(loc.z - at.z) < 0.001 ? (s.idle ?? 0) + 1 : 0;

  // Dead: nothing to check until they respawn (respawning moves them to spawn)
  if (s.dead) {
    s.last = undefined;
    return;
  }
  if (!s.last || s.lastDim !== dim.id || now < s.ignoreUntil || now <= freezeUntil) {
    reset(s, loc, dim.id, now);
    if (player.isOnGround) s.safe = { x: loc.x, y: loc.y, z: loc.z, dim: dim.id };
    return;
  }
  const dx = loc.x - s.last.x, dy = loc.y - s.last.y, dz = loc.z - s.last.z;
  const h = Math.hypot(dx, dz);
  s.last = { x: loc.x, y: loc.y, z: loc.z };
  const prevDy = s.lastDy;
  s.lastDy = dy;

  // Rubber-band: pulled straight back to where they just were (the server
  // undoing their movement). That's never blink. It counts for the
  // rubber-band check unless something real threw them back (a hit, a pearl,
  // slime, water, a piston…).
  const snapped = Math.hypot(dx, dy, dz) >= M.rubberBandDistance && snappedBack(s, loc, dx, dy, dz, now);
  const pulledBack = snapped && !(now - s.lastPearl < 100 || now - (s.lastChorus ?? -1e9) < 100 || now - s.lastLaunch < 80 ||
    now - s.lastHurt < 40 || s.knocked !== undefined || now < s.bounceUntil || player.isInWater || player.isSwimming ||
    now < (s.phaseGraceUntil ?? 0) || teleportedByRubedo(player.id));
  s.trail.push({ x: loc.x, y: loc.y, z: loc.z, t: now });
  while (s.trail.length > 41) s.trail.shift();

  // Lag: a laggy player's movement can stop for a few ticks, then arrive all at
  // once. If they were moving before it stopped, they may catch up the distance
  // they could have covered meanwhile (not if they were standing still).
  const moved = h > 0.001 || Math.abs(dy) > 0.001;
  let lagAllowance = 0;
  if (!moved) {
    s.still = (s.still ?? 0) + 1;
  } else {
    const stuck = Math.min(s.still ?? 0, 30);
    if (stuck >= 2 && (s.lastSpeed ?? 0) > 0.05) lagAllowance = stuck * Math.max(s.lastSpeed ?? 0, 0.3) * 1.5;
    s.still = 0;
    // being pulled back isn't their speed either
    if (!pulledBack) s.lastSpeed = lagAllowance ? s.lastSpeed : h;
  }

  // A command block holding them in place (a jail that teleports them to the
  // same spot every tick) adds the rubedo:tp tag first: being held still in
  // the air isn't hovering. The tag goes once they're on the ground again
  // (or arrive from a long teleport, below).
  if (player.hasTag(TP_TAG)) {
    if (!moved) {
      reset(s, loc, dim.id, now);
      return;
    }
    if (player.isOnGround && h <= M.maxTickDistance && dy <= 5) player.removeTag(TP_TAG);
  }

  const gm = gameModeOf(player);
  const riding = !!player.getComponent("minecraft:riding");
  if (gm === "creative" || gm === "spectator" || riding || exempt(player, "speed") || isFrozen(player)) {
    // Beta testing: flying or moving fast while skipped? Say why (once a minute)
    if (!riding && (h > M.speedLimit || (!player.isOnGround && !player.isGliding && dy >= 0))) skipNotice(player, ["fly", "speed", "phase"]);
    reset(s, loc, dim.id, now);
    s.safe = { x: loc.x, y: loc.y, z: loc.z, dim: dim.id };
    return;
  }
  const flyOn = moduleOn("fly") && !exempt(player, "fly");
  const speedOn = moduleOn("speed");
  if (pulledBack) countSnap(player, s, now);

  const gliding = player.isGliding;
  const inWater = player.isInWater || player.isSwimming;
  const climbing = player.isClimbing;
  // Knocked back (a hit, TNT, end crystal, wind charge, fishing rod): skipped
  // until they land again, however long they fly (10s at most)
  if (s.knocked !== undefined && (now - s.knocked > (s.knockLen ?? 200) || (player.isOnGround && now - s.knocked > 5))) s.knocked = undefined;
  const recentHurt = now - s.lastHurt < 40 || s.knocked !== undefined;
  const belowId = blockAt(dim, loc.x, loc.y - 0.2, loc.z)?.typeId ?? "";
  const feetId = blockAt(dim, loc.x, loc.y + 0.1, loc.z)?.typeId ?? "";
  if (belowId.includes("ice")) s.lastIce = now;
  if (belowId.includes("slime") || belowId.endsWith("bed")) s.bounceUntil = now + 60;
  // A bubble column (soul sand) throws you up out of the water at the top,
  // several blocks high: like a launch (3 seconds)
  if (feetId.includes("bubble_column") || belowId.includes("bubble_column")) s.lastLaunch = Math.max(s.lastLaunch, now - 20);
  // Gliding or swimming fast (Dolphin's Grace, Depth Strider) carries you on for a moment
  if (gliding || inWater) s.momentumUntil = now + 20;
  const recentLaunch = now - s.lastLaunch < 80;

  // Blink / teleport
  if (flyOn) {
    const limit = (gliding || recentHurt ? M.maxTickDistance * 2 : M.maxTickDistance) + lagAllowance;
    if (!pulledBack && (h > limit || dy > 5)) {
      if (now - (s.lastChorus ?? -1e9) < 100 || recentLaunch || teleportedByRubedo(player.id)) return reset(s, loc, dim.id, now);
      // Their ender pearl landed here (however long it took: water, PvP...)
      if (pearlLanded(player, loc)) return reset(s, loc, dim.id, now);
      // A command block teleport: it adds the rubedo:tp tag first (removed now, on arrival)
      if (player.hasTag(TP_TAG)) {
        player.removeTag(TP_TAG);
        return reset(s, loc, dim.id, now);
      }
      // Staff or an operator teleported them to themselves (/tp <player> @s)
      if (nextToStaff(player, loc)) return reset(s, loc, dim.id, now);
      // They walked into an end gateway (it sends you far away in the End)
      if (gatewayNear(dim, { x: loc.x - dx, y: loc.y - dy, z: loc.z - dz })) return reset(s, loc, dim.id, now);
      const lim = MODULES.crasher.maxCoordinate;
      if (Math.abs(loc.x) > lim || Math.abs(loc.z) > lim) return reset(s, loc, dim.id, now); // the crasher check handles it
      // Long jumps: a Click TP hack or an untagged command block tp. Only
      // flagged when Catch long teleports is on (Nerd Settings → General).
      const dist = Math.hypot(h, dy);
      if (dist > M.longTeleport) {
        if (!LIVE.catchLongTeleports) return reset(s, loc, dim.id, now);
        return fail(player, "fly", `teleported ${dist.toFixed(0)} blocks in 1 tick`, s, 2);
      }
      return fail(player, "fly", `blink: moved ${dist.toFixed(2)} blocks in 1 tick`, s, 2);
    }
    if (player.isFlying) return fail(player, "fly", "flying in survival", s, 2);

    // ElytraFly: a real elytra can't climb for long, hover, or go super fast
    // without a boost (firework, trident, wind charge). A hit, an explosion
    // (TNT launchers) or a shulker's levitation can push a real glider too.
    if (gliding && !recentLaunch && !inWater && !recentHurt && effectLevel(player, "levitation") === 0) {
      if (!moved) {
        // Nothing reached the server (lag, or their game froze for a moment):
        // that's not hovering unless it goes on for a long time
        s.frozenGlide = (s.frozenGlide ?? 0) + 1;
        if (s.frozenGlide > M.hoverTicks * 5) {
          const n = s.frozenGlide;
          s.frozenGlide = 0;
          return fail(player, "fly", `elytra fly: hovering without moving for ${n} ticks`, s, 2);
        }
      } else {
        s.frozenGlide = 0;
        // a real elytra pulling up trades speed for height: it always slows down
        const speed3 = Math.hypot(h, dy);
        const keepsSpeed = speed3 >= (s.glideSpeed ?? 0) - 0.01;
        s.glideSpeed = speed3;
        s.glideClimb = dy > 0.05 && keepsSpeed ? (s.glideClimb ?? 0) + 1 : 0;
        s.glideHover = h < 0.1 && Math.abs(dy) < 0.05 ? (s.glideHover ?? 0) + 1 : 0;
        s.glideFast = h > M.elytraMaxSpeed ? (s.glideFast ?? 0) + 1 : Math.max(0, (s.glideFast ?? 0) - 1);
        if (s.glideClimb >= M.elytraClimbTicks) {
          const secs = (s.glideClimb / 20).toFixed(1);
          s.glideClimb = 0;
          return fail(player, "fly", `elytra fly: climbing for ${secs}s without a firework`, s, 2);
        }
        if (s.glideHover >= 20) {
          s.glideHover = 0;
          return fail(player, "fly", "elytra fly: hovering while gliding", s, 2);
        }
        if (s.glideFast >= 5) {
          s.glideFast = 0;
          return fail(player, "fly", `elytra fly: ${h.toFixed(2)} blocks a tick without a firework (max ${M.elytraMaxSpeed})`, s, 2);
        }
      }
    } else {
      s.glideSpeed = 0;
      s.glideClimb = 0;
      s.glideHover = 0;
      s.glideFast = 0;
      s.frozenGlide = 0;
    }
  }

  // Phase / noclip: moving while inside full solid blocks. It only counts if
  // they walked into solid blocks from open air, or moved from one solid
  // block into another. Being pushed out of a block you got stuck in (a
  // teleport, a world edit, joining inside one) never counts.
  const insideB = insideBlock(player);
  const inside = insideB?.typeId;
  // Walked right through a block in a tick or two (too fast for the ticks
  // below). Not when they started out stuck inside one, after lag, or when
  // pulled back to where they just were (the way back isn't the path).
  // Ending up inside the block (a command block teleporting them into a
  // wall) isn't walking through it yet: only coming out the other side is.
  if ((!s.wasInside || s.phaseEntered) && !lagAllowance && !snapped && moduleOn("phase") && !exempt(player, "phase") && now - s.lastPearl >= 100 && now >= (s.phaseGraceUntil ?? 0)) {
    let through = passedThrough(dim, loc, dx, dy, dz);
    if (insideB) {
      if (!s.wasInside) s.phaseEntry = { t: now, x: loc.x - dx, y: loc.y - dy, z: loc.z - dz, b: insideB.location, id: insideB.typeId };
      through = undefined;
    } else if (!insideB && s.wasInside && s.phaseEntry && now - s.phaseEntry.t <= 10) {
      const e = s.phaseEntry;
      /** @param {number} a @param {number} c @param {number} lo */
      const across = (a, c, lo) => (a < lo && c > lo + 1) || (a > lo + 1 && c < lo);
      if (across(e.x, loc.x, e.b.x) || across(e.y, loc.y, e.b.y) || across(e.z, loc.z, e.b.z)) through = e.id;
    }
    if (!insideB) s.phaseEntry = undefined;
    if (through) {
      s.phaseBuf = 0;
      s.phaseEntered = false;
      s.phaseBlocks?.clear();
      s.wasInside = false;
      return fail(player, "phase", `walked through ${through.replace("minecraft:", "").replace(/_/g, " ")}`, s, 2);
    }
  }
  if (insideB && moduleOn("phase") && !exempt(player, "phase") && now - s.lastPearl >= 100 && now >= (s.phaseGraceUntil ?? 0)) {
    const moving = h > 0.05 || Math.abs(dy) > 0.05;
    const l = insideB.location;
    if (moving) {
      if (!s.wasInside) s.phaseEntered = true;
      (s.phaseBlocks ??= new Set()).add(`${l.x},${l.y},${l.z}`);
      if ((s.phaseEntered || s.phaseBlocks.size >= 2) && ++s.phaseBuf >= M.phaseTicks) {
        const ticks = s.phaseBuf;
        s.wasInside = true;
        return fail(player, "phase", `moving inside ${insideB.typeId.replace("minecraft:", "").replace(/_/g, " ")} for ${ticks} ticks`, s, 2);
      }
    }
  } else {
    s.phaseBuf = 0;
    s.phaseEntered = false;
    s.phaseBlocks?.clear();
  }
  s.wasInside = !!insideB;

  // Speed (a lag catch-up or a pull-back starts the measuring again, so the
  // jump doesn't count)
  if (lagAllowance || snapped) {
    s.hist = [];
    s.speedBuf = Math.max(0, s.speedBuf - 1);
  }
  s.hist.push({ x: loc.x, z: loc.z, t: now });
  while (s.hist.length > WINDOW + 1) s.hist.shift();
  if (speedOn && !(gliding || inWater || recentHurt || recentLaunch) && now >= (s.momentumUntil ?? 0) && s.hist.length > WINDOW) {
    const first = s.hist[0];
    const avg = Math.hypot(loc.x - first.x, loc.z - first.z) / Math.max(1, now - first.t);
    let limit = M.speedLimit * (1 + 0.2 * effectLevel(player, "speed"));
    if (now - s.lastIce < 40) limit *= M.iceMultiplier;
    if (now < s.bounceUntil) limit *= 1.5;
    // Sprint-jumping under a low ceiling (a 2-high tunnel) is faster: each
    // jump is cut short, so you get the jump's push far more often
    if (avg > limit && now - (s.lowCeiling ?? -1e9) >= 20 && headBlocked(dim, loc)) s.lowCeiling = now;
    if (now - (s.lowCeiling ?? -1e9) < 20) limit *= 1.25;
    // Soul Speed boots on soul sand or soul soil
    if (/soul_(sand|soil)/.test(belowId)) {
      const lvl = soulSpeed(player);
      if (lvl > 0) {
        s.soulUntil = now + 20;
        s.soulLvl = lvl;
      }
    }
    if (now < (s.soulUntil ?? 0)) limit *= 1.3 + 0.15 * (s.soulLvl ?? 1);
    // Standing on a boat, minecart or happy ghast that's moving: it carries them
    if (avg > limit && player.isOnGround && onEntityTop(player)) s.hist = [{ x: loc.x, z: loc.z, t: now }];
    else if (avg > limit) {
      if (++s.speedBuf > M.speedBuffer) {
        s.speedBuf = M.speedBuffer / 2;
        return fail(player, "speed", `${avg.toFixed(2)} b/t > ${limit.toFixed(2)}`, s);
      }
    } else s.speedBuf = Math.max(0, s.speedBuf - 0.25);
  }

  // NoFall: a big fall that didn't hurt. Tracks the highest point since they
  // last really touched a block; on landing, Minecraft must hurt them. A fall
  // starts over like in Minecraft: water, cobwebs, berry bushes, powder snow,
  // ladders… And a hit or an explosion on the way down (knockback) skips it.
  if (inWater || gliding || climbing || recentLaunch || s.knocked !== undefined || now - s.lastPearl < 100 || now < s.bounceUntil ||
    now - (s.lastChorus ?? -1e9) < 20 || SLOW_BLOCKS.some((b) => feetId.includes(b)) || effectLevel(player, "levitation") > 0 ||
    effectLevel(player, "slow_falling") > 0 || (s.fallPeak !== undefined && dy < 0 && dy > -0.2 && besideHoney(dim, loc))) s.fallPeak = undefined;
  else if (!touchingGround(player)) {
    // Standing on a happy ghast (it can carry them down from way up), a boat
    // or a shulker is ground too
    if (player.isOnGround && onEntity(player)) s.fallPeak = undefined;
    else s.fallPeak = Math.max(s.fallPeak ?? loc.y, loc.y);
  } else if (s.fallPeak !== undefined) {
    const fell = s.fallPeak - loc.y;
    s.fallPeak = undefined;
    if (flyOn && fell >= M.noFallBlocks && fallDamageOn() && !softLanding(dim, loc)) expectFallDamage(player, fell, now);
  }

  // Jesus: on top of water or lava without sinking (not swimming in it,
  // nothing solid under the feet: lily pads, Frost Walker ice and boats are fine).
  // Jesus hacks keep the feet a little under the surface, so the game says
  // they're "in water": a real player floating there has their feet over a
  // block deeper, so feet right at the surface and not bobbing is still Jesus.
  const skimming = inWater && !player.isSwimming && Math.abs(dy) < 0.1;
  if (moduleOn("jesus") && !exempt(player, "jesus") && (!inWater || skimming) && !gliding && dy > -0.1 && onLiquid(player)) {
    if (++s.jesus >= M.jesusTicks) {
      const what = belowId.includes("lava") ? "lava" : "water";
      const ticks = s.jesus;
      s.jesus = 0;
      return fail(player, "jesus", `walking on ${what} for ${ticks} ticks`, s, 2);
    }
  } else s.jesus = 0;

  // B-hop and V-hop [BETA] (part of Speed)
  const hopOk = speedOn && M.hopChecks && moved && !lagAllowance && !snapped && !gliding && !inWater && !climbing && !recentHurt && !recentLaunch &&
    now >= s.bounceUntil && effectLevel(player, "levitation") === 0 && effectLevel(player, "slow_falling") === 0 && !SLOW_BLOCKS.some((b) => feetId.includes(b));
  const hop = hops(player, s, now, dim, loc, dx, dy, dz, hopOk);
  if (hop) return fail(player, "speed", hop, s);

  // Ground spoof / NoFall
  if (player.isOnGround) {
    if (flyOn && !inWater && !climbing && !supported(player)) {
      if (++s.spoofBuf > M.groundSpoofBuffer) {
        s.spoofBuf = 0;
        return fail(player, "fly", "ground spoof: on ground while standing on air", s);
      }
    } else {
      s.spoofBuf = Math.max(0, s.spoofBuf - 0.5);
      s.airTicks = 0;
      s.hover = 0;
      s.frozenAir = 0;
      s.groundY = loc.y;
      if (!inside) s.safe = { x: loc.x, y: loc.y, z: loc.z, dim: dim.id };
    }
    return;
  }

  // Airborne
  s.airTicks++;
  const airExempt =
    gliding || inWater || climbing || recentHurt || recentLaunch || now < s.bounceUntil ||
    effectLevel(player, "levitation") > 0 || effectLevel(player, "slow_falling") > 0 ||
    SLOW_BLOCKS.some((b) => feetId.includes(b));
  // Hills: hopping up a slope, the game can miss the one tick you were on the
  // ground. A solid block right under your feet counts as ground.
  if (!airExempt && s.groundY !== undefined && dy <= 0.01 && touchingGround(player)) s.groundY = Math.max(s.groundY, loc.y);
  // Bunny-hopping (leaves, a staircase of blocks): they landed and jumped again
  // between two ticks, so neither tick was on the ground. Going down, then up
  // again in mid-air, with a block just under their feet: they pushed off it.
  if (!airExempt && s.groundY !== undefined && dy > 0 && (prevDy ?? 0) <= 0.01) {
    const top = blockTopUnder(player, 0.6);
    if (top !== undefined) s.groundY = Math.max(s.groundY, Math.min(top, loc.y));
  }
  if (airExempt || s.groundY === undefined) {
    s.groundY = loc.y;
    s.hover = 0;
    s.frozenAir = 0;
    return;
  }
  if (!flyOn) return;

  const jb = effectLevel(player, "jump_boost");
  const maxH = Math.max(M.maxJumpHeight + 0.75 * jb, jumpHeight(jb) + M.maxJumpHeight - jumpHeight(0));
  const gained = loc.y - s.groundY;
  if (gained > maxH) {
    // Standing on a happy ghast (or a boat) that's going up isn't flying
    if (onEntityTop(player)) {
      s.groundY = loc.y;
      return;
    }
    return fail(player, "fly", `rose ${gained.toFixed(2)} blocks (max ${maxH.toFixed(2)})`, s);
  }

  if (!moved) {
    // Not moving at all: nothing reached the server (lag), or their game froze
    // for a moment (a phone loading chunks). Only a long freeze counts.
    s.frozenAir = (s.frozenAir ?? 0) + 1;
    if (s.airTicks > 5 && s.frozenAir > M.hoverTicks * 5 && !onEntityTop(player)) {
      const n = s.frozenAir;
      s.frozenAir = 0;
      fail(player, "fly", `hovering without moving for ${n} ticks`, s);
    }
    return;
  }
  s.frozenAir = 0;
  if (s.airTicks > 5 && Math.abs(dy) < 0.02) s.hover++;
  else s.hover = Math.max(0, s.hover - 1);
  if (s.hover > M.hoverTicks) {
    if (onEntityTop(player)) {
      s.hover = 0;
      return;
    }
    fail(player, "fly", `hovering for ${s.hover} ticks`, s);
  }
}

// Server freezes: when a server tick takes much longer than 50 ms (a clear
// lag command, a big save, the server "running slowly"), players keep moving
// on their own screens and it all arrives in one tick, like a teleport. Skip
// the movement checks for that tick and a few after, so it isn't blink or speed.
const FREEZE_MS = 150;
const FREEZE_GRACE = 3;
let lastTickMs = 0;
let freezeUntil = -1;

/**
 * Is the server catching up after a freeze right now? Everything players did
 * meanwhile (moving, mining, riding) arrives at once, so timing checks must
 * not judge it. Also true while a long tick is still going (events of the
 * catch-up tick run before the movement loop notices the freeze).
 */
export function serverLagging() {
  return system.currentTick <= freezeUntil || (lastTickMs > 0 && Date.now() - lastTickMs > FREEZE_MS);
}

system.runInterval(() => {
  const ms = Date.now();
  if (lastTickMs && ms - lastTickMs > FREEZE_MS) freezeUntil = system.currentTick + FREEZE_GRACE;
  lastTickMs = ms;
  trackPearls();
  for (const player of world.getPlayers()) {
    try {
      check(player);
    } catch (e) {
      console.warn(`[Rubedo] movement error for ${player.name}: ${e}`);
    }
  }
}, 1);

// Things that legitimately cause odd movement
world.afterEvents.entityDie.subscribe(({ deadEntity }) => {
  if (deadEntity.typeId === "minecraft:player") getState(/** @type {Player} */ (deadEntity)).dead = true;
});
world.afterEvents.playerSpawn.subscribe(({ player }) => {
  const s = getState(player);
  s.dead = false;
  s.last = undefined;
  s.ignoreUntil = system.currentTick + 40;
});
world.afterEvents.playerLeave.subscribe(({ playerId }) => states.delete(playerId));
world.afterEvents.entityHurt.subscribe(({ hurtEntity, damageSource }) => {
  if (hurtEntity.typeId !== "minecraft:player") return;
  const s = getState(/** @type {Player} */ (hurtEntity));
  s.lastHurt = system.currentTick;
  if (String(damageSource?.cause) === "fall") s.lastFallHurt = system.currentTick;
  else knock(s, String(damageSource?.cause) === "entityAttack" ? 60 : 200);
});

/** Skip the air checks until they land (at most len ticks) @param {MoveState} s @param {number} len */
function knock(s, len) {
  const now = system.currentTick;
  // a new push never shortens a longer one still going
  if (s.knocked !== undefined && now - s.knocked < (s.knockLen ?? 0) && s.knocked + (s.knockLen ?? 0) > now + len) return;
  s.knocked = now;
  s.knockLen = len;
}

/** Everyone within r blocks of a spot gets knocked (explosions, wind charges) @param {string} dimId @param {V3} at @param {number} r @param {number} [len] */
function knockNear(dimId, at, r, len = 200) {
  for (const p of world.getPlayers()) {
    try {
      if (p.dimension.id !== dimId) continue;
      const l = p.location;
      if (Math.hypot(l.x - at.x, l.y - at.y, l.z - at.z) <= r) knock(getState(p), len);
    } catch {}
  }
}
// TNT, creepers, end crystals, beds…: they push players even through armor
// that blocks the damage
world.beforeEvents.explosion.subscribe((ev) => {
  try {
    let at = ev.source?.location;
    if (!at) {
      const b = ev.getImpactedBlocks();
      if (b.length) at = b[Math.floor(b.length / 2)].location;
    }
    if (at) {
      const where = { ...at };
      const dimId = ev.dimension.id;
      system.run(() => knockNear(dimId, where, 12));
    }
  } catch {}
});
// Wind charges (anyone's) and fishing rod bobbers hooking a player
const hits = /** @type {any} */ (world.afterEvents);
hits.projectileHitBlock?.subscribe((/** @type {any} */ ev) => {
  if (/wind_charge/.test(ev.projectile?.typeId ?? "")) knockNear(ev.dimension.id, ev.location, 5, 100);
});
hits.projectileHitEntity?.subscribe((/** @type {any} */ ev) => {
  const id = ev.projectile?.typeId ?? "";
  if (/wind_charge/.test(id)) knockNear(ev.dimension.id, ev.location, 5, 100);
  const hit = ev.getEntityHit?.()?.entity;
  // Anything thrown or shot at a player pushes them (snowballs and eggs too, with no damage)
  if (hit?.typeId === "minecraft:player" && !/fishing_hook/.test(id)) knock(getState(hit), 40);
  if (/fishing_hook/.test(id) && hit?.typeId === "minecraft:player") {
    knock(getState(hit), 60);
    hooked.set(hit.id, system.currentTick);
  }
});
/** Players a bobber is stuck on: reeling in pulls them @type {Map<string, number>} */
const hooked = new Map();
world.afterEvents.itemUse.subscribe(({ itemStack }) => {
  if (itemStack?.typeId !== "minecraft:fishing_rod" || !hooked.size) return;
  const now = system.currentTick;
  for (const [id, t] of hooked) {
    if (now - t > 600) {
      hooked.delete(id);
      continue;
    }
    const p = world.getPlayers().find((q) => q.id === id);
    if (p) knock(getState(p), 100);
    hooked.delete(id);
  }
});
/**
 * A block placed or pushed by a piston right next to a player could end up
 * inside them (lag, add-ons). Phase doesn't count for them for 1 second.
 * @param {import("@minecraft/server").Dimension} dim @param {import("@minecraft/server").Vector3} at
 */
function phaseGraceNear(dim, at, radius) {
  for (const p of world.getPlayers()) {
    try {
      if (p.dimension.id !== dim.id) continue;
      const l = p.location;
      if (Math.hypot(l.x - at.x - 0.5, l.y - at.y, l.z - at.z - 0.5) > radius) continue;
      const s = states.get(p.id);
      if (s) s.phaseGraceUntil = system.currentTick + 20;
    } catch {}
  }
}
world.afterEvents.playerPlaceBlock.subscribe(({ block, dimension }) => phaseGraceNear(dimension, block.location, 2.5));
world.afterEvents.pistonActivate.subscribe(({ block, dimension }) => phaseGraceNear(dimension, block.location, 15));

// Towering: a block placed under your own feet is new ground, even before
// the game says you're on the ground again (otherwise "rose 1.75 blocks").
world.afterEvents.playerPlaceBlock.subscribe(({ player, block }) => {
  const s = states.get(player.id);
  if (!s || s.groundY === undefined) return;
  const loc = player.location;
  const b = block.location;
  const top = b.y + 1;
  if (top > s.groundY && top <= loc.y + 0.6 && Math.abs(b.x + 0.5 - loc.x) < 1.6 && Math.abs(b.z + 0.5 - loc.z) < 1.6) s.groundY = top;
});
world.afterEvents.itemUse.subscribe(({ source, itemStack }) => {
  if (!itemStack) return;
  const s = getState(source);
  if (itemStack.typeId === "minecraft:ender_pearl") s.lastPearl = system.currentTick;
  if (itemStack.typeId === "minecraft:wind_charge" || itemStack.typeId === "minecraft:firework_rocket") s.lastLaunch = system.currentTick;
});
// A spear with Lunge throws the player forward on every jab: like a short
// launch (1.5 s, not the 4 s of a wind charge). Plain spears don't.
world.afterEvents.playerSwingStart?.subscribe(({ player, heldItemStack }) => {
  if (!heldItemStack?.typeId.endsWith("_spear")) return;
  let lunge = false;
  try {
    const e = /** @type {any} */ (heldItemStack.getComponent("minecraft:enchantable"))?.getEnchantments() ?? [];
    lunge = e.some((/** @type {any} */ x) => String(x.type?.id ?? x.type).replace("minecraft:", "") === "lunge");
  } catch {}
  if (!lunge) return;
  const s = getState(player);
  s.lastLaunch = Math.max(s.lastLaunch, system.currentTick - 50); // launches last 80 ticks: 30 left
});
// A mace smash cancels the attacker's fall damage: their fall starts over
world.afterEvents.entityHitEntity.subscribe(({ damagingEntity }) => {
  if (damagingEntity?.typeId !== "minecraft:player") return;
  const s = states.get(damagingEntity.id);
  if (!s || !holdsMace(/** @type {Player} */ (damagingEntity))) return;
  s.fallPeak = undefined;
  // Wind Burst throws the attacker high up after a smash: like a wind charge
  if (maceWindBurst(/** @type {Player} */ (damagingEntity))) s.lastLaunch = system.currentTick;
});
// Fall damage another add-on cancels (spawn protection…) was still real fall damage: not NoFall
/** @type {any} */ (world.beforeEvents).entityHurt?.subscribe((/** @type {any} */ ev) => {
  try {
    if (ev.hurtEntity?.typeId !== "minecraft:player" || String(ev.damageSource?.cause) !== "fall") return;
    const s = states.get(ev.hurtEntity.id);
    if (s) s.lastFallHurt = system.currentTick;
  } catch {}
});
world.afterEvents.itemCompleteUse.subscribe(({ source, itemStack }) => {
  if (itemStack.typeId === "minecraft:chorus_fruit") getState(source).lastChorus = system.currentTick;
});
world.afterEvents.itemReleaseUse.subscribe(({ source, itemStack }) => {
  if (itemStack?.typeId === "minecraft:trident") getState(source).lastLaunch = system.currentTick;
});
