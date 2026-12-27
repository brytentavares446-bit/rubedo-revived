import { world, system } from "@minecraft/server";
import { FAST_BREAK_BLOCK_TAGS, IMPOSSIBLE_BREAKS, LIVE, FAST_BREAK, NUKER } from "../config.js";
import { usesTouch, lookAngle } from "./place.js";
import { isFullSolid, serverLagging } from "./movement.js";
import { flag, exempt, moduleOn, gameModeOf, effectLevel, isValid, skipNotice } from "../core/utils.js";

/**
 * Minecraft Bedrock Anti Nuker
 * @license MIT
 * @author Smell of curry (original), Rubedo Revived
 * --------------------------------------------------------------------------
 * Logs every block break. If a player breaks blocks faster than
 * IMPOSSIBLE_BREAK_TIME apart, the break is cancelled. Original Rubedo
 * restored the block (and chest contents) after it broke; the before-event
 * now stops it from breaking at all, so there are no dupes or lost items.
 *
 * Fast break (instant break hacks): when a player starts hitting a block,
 * the tick is noted. When it breaks, the time it should have taken is worked
 * out (block hardness, tool, Efficiency, Haste, Mining Fatigue). Being in the
 * air or underwater is left out on purpose, so the expected time is always
 * the fastest legit time. Broken in less than FAST_BREAK.percent of that:
 * cancelled, and flagged after FAST_BREAK.buffer in a row. Blocks not in the
 * hardness table are skipped.
 * --------------------------------------------------------------------------
 */

/** Blocks that break instantly by hand */
const INSTANT_BREAK =
  /(^|_)(grass|fern|flower|tulip|dandelion|poppy|orchid|allium|bluet|daisy|cornflower|lily_of_the_valley|wither_rose|torch|sapling|mushroom|bush|seagrass|kelp|sugar_cane|wheat|carrots|potatoes|beetroot|snow_layer|redstone_wire|tripwire|lily_pad|petals|roots|sprouts|leaf_litter|propagule|dripleaf|lichen|vine|vines|azalea|nether_sprouts|fungus|frogspawn|repeater|comparator|lever|button|rail)$|^(tall_grass|short_grass|large_fern|sunflower|lilac|rose_bush|peony|torchflower|pitcher_plant|dead_bush|firefly_bush|bush|tnt|slime|honey_block|scaffolding|flower_pot|structure_void)$/;

/** Hardness of common blocks (same as vanilla) */
const HARDNESS = {
  stone: 1.5, cobblestone: 2, mossy_cobblestone: 2, deepslate: 3, cobbled_deepslate: 3.5, granite: 1.5, diorite: 1.5, andesite: 1.5,
  polished_granite: 1.5, polished_diorite: 1.5, polished_andesite: 1.5, tuff: 1.5, calcite: 0.75, dripstone_block: 1.5,
  smooth_stone: 2, stone_bricks: 1.5, mossy_stone_bricks: 1.5, cracked_stone_bricks: 1.5, deepslate_bricks: 3.5, deepslate_tiles: 3.5,
  polished_deepslate: 3.5, bricks: 2, sandstone: 0.8, red_sandstone: 0.8, netherrack: 0.4, nether_bricks: 2, end_stone: 3,
  blackstone: 1.5, polished_blackstone: 2, basalt: 1.25, polished_basalt: 1.25, smooth_basalt: 1.25,
  obsidian: 50, crying_obsidian: 50, ancient_debris: 30, netherite_block: 50, respawn_anchor: 50, ender_chest: 22.5,
  iron_block: 5, diamond_block: 5, emerald_block: 5, gold_block: 3, lapis_block: 3, redstone_block: 5, coal_block: 5,
  copper_block: 3, raw_iron_block: 5, raw_gold_block: 5, raw_copper_block: 5, amethyst_block: 1.5, prismarine: 1.5,
  dirt: 0.5, coarse_dirt: 0.5, rooted_dirt: 0.5, grass_block: 0.6, mycelium: 0.6, podzol: 0.5, farmland: 0.6, mud: 0.5, clay: 0.6,
  sand: 0.5, red_sand: 0.5, gravel: 0.6, soul_sand: 0.5, soul_soil: 0.5, packed_mud: 1, mud_bricks: 1.5,
  crafting_table: 2.5, chest: 2.5, trapped_chest: 2.5, barrel: 2.5, bookshelf: 1.5, furnace: 3.5, blast_furnace: 3.5, smoker: 3.5,
  anvil: 5, hopper: 3, crimson_nylium: 0.4, warped_nylium: 0.4, magma: 0.5, terracotta: 1.25, quartz_block: 0.8,
  pumpkin: 1, melon_block: 1, hay_block: 0.5, ice: 0.5, packed_ice: 0.5, blue_ice: 2.8, snow: 0.2, glowstone: 0.3,
};
/** @param {string} id block id without "minecraft:" */
function hardnessOf(id) {
  if (id in HARDNESS) return HARDNESS[id];
  if (id.endsWith("_ore")) return id.startsWith("deepslate_") ? 4.5 : 3;
  if (/_(log|wood|planks|hyphae)$/.test(id) || /^(stripped_)?(crimson|warped)_stem$/.test(id)) return 2;
  if (id.endsWith("_concrete")) return 1.8;
  if (id.endsWith("_glazed_terracotta")) return 1.4;
  if (id.endsWith("_terracotta")) return 1.25;
  if (id.endsWith("_wool")) return 0.8;
  return undefined;
}

const TIER_SPEED = { wooden: 2, stone: 4, copper: 5, iron: 6, diamond: 8, netherite: 9, golden: 12 };
const TOOL_TAG = {
  pickaxe: "minecraft:is_pickaxe_item_destructible",
  axe: "minecraft:is_axe_item_destructible",
  shovel: "minecraft:is_shovel_item_destructible",
  hoe: "minecraft:is_hoe_item_destructible",
};

/**
 * The fastest legit time to break a block, in ticks (0 = instant).
 * Leans fast on purpose: anything unsure counts as the right tool.
 * @param {import("@minecraft/server").Player} player
 * @param {import("@minecraft/server").Block} block
 * @param {import("@minecraft/server").ItemStack | undefined} item
 */
export function breakTicks(player, block, item) {
  const hardness = hardnessOf(block.typeId.replace("minecraft:", ""));
  if (hardness === undefined) return undefined;
  // Tools from add-ons can mine at any speed: not judged
  if (item && !item.typeId.startsWith("minecraft:")) return undefined;
  if (hardness <= 0) return 0;
  const tags = (() => { try { return block.getTags(); } catch { return []; } })();
  const id = item?.typeId.replace("minecraft:", "") ?? "";
  let speed = 1;
  const m = id.match(/^(\w+?)_(pickaxe|axe|shovel|hoe|sword)$/);
  if (m) {
    const [, tier, kind] = m;
    const toolTags = Object.values(TOOL_TAG).filter((t) => tags.includes(t));
    const right = kind === "sword" ? false : toolTags.length === 0 || tags.includes(TOOL_TAG[kind]);
    if (right) {
      speed = TIER_SPEED[tier] ?? 9;
      let eff = 0;
      try {
        const e = /** @type {any} */ (item?.getComponent("minecraft:enchantable"))?.getEnchantments() ?? [];
        eff = e.find((x) => String(x.type?.id ?? x.type).replace("minecraft:", "") === "efficiency")?.level ?? 0;
      } catch {}
      if (eff > 0) speed += eff * eff + 1;
    } else if (kind === "sword") speed = 1.5;
  } else if (id === "shears") speed = 15; // generous: shears are fast on wool and leaves
  const haste = Math.max(effectLevel(player, "haste"), effectLevel(player, "conduit_power"));
  speed *= 1 + 0.2 * haste;
  const fatigue = effectLevel(player, "mining_fatigue");
  if (fatigue > 0) speed *= Math.pow(0.3, Math.min(fatigue, 4));
  const damage = speed / hardness / 30;
  return damage >= 1 ? 0 : Math.ceil(1 / damage - 1e-9);
}

/** Where and when each player started hitting a block @type {Map<string, {key: string, tick: number}>} */
const started = new Map();
/** Breaks that came in before their hit (instant breaks land in the same tick) @type {Map<string, {key: string, tick: number, need: number, name: string}>} */
const unmatched = new Map();
/** Fast breaks in a row @type {Map<string, number>} */
const fastBuf = new Map();
const keyOf = (/** @type {import("@minecraft/server").Vector3} */ l) => `${Math.floor(l.x)},${Math.floor(l.y)},${Math.floor(l.z)}`;

world.afterEvents.entityHitBlock.subscribe(({ damagingEntity, hitBlock }) => {
  if (damagingEntity?.typeId !== "minecraft:player" || !isValid(damagingEntity)) return;
  const id = damagingEntity.id;
  const key = keyOf(hitBlock.location);
  const late = unmatched.get(id);
  if (late && late.key === key && system.currentTick - late.tick <= 1) {
    // It broke in the same tick it was first hit: too late to cancel, but it counts
    unmatched.delete(id);
    fastFlag(/** @type {import("@minecraft/server").Player} */ (damagingEntity), late.name, 0, late.need);
    return;
  }
  if (started.get(id)?.key !== key) started.set(id, { key, tick: system.currentTick });
});

/** @param {import("@minecraft/server").Player} player */
function fastFlag(player, name, took, need) {
  const n = (fastBuf.get(player.id) ?? 0) + 1;
  fastBuf.set(player.id, n);
  if (n >= FAST_BREAK.buffer) flag(player, "fastBreak", `${name} in ${(took / 20).toFixed(2)}s, needs ${(need / 20).toFixed(2)}s`);
}

/** The tick each player last broke a block (for holding: no new "started hitting" then) @type {Map<string, number>} */
const lastBreakTick = new Map();

/** The item in the player's hand (when the event doesn't say) @param {import("@minecraft/server").Player} player */
function heldItem(player) {
  try {
    return /** @type {any} */ (player.getComponent("minecraft:inventory"))?.container?.getItem(player.selectedSlotIndex);
  } catch {
    return undefined;
  }
}

/** When each player was last told a block was put back @type {Map<string, number>} */
const toldPutBack = new Map();
/** @param {import("@minecraft/server").Player} player */
function tellPutBack(player) {
  const now = system.currentTick;
  if (now - (toldPutBack.get(player.id) ?? -1e9) < 60) return;
  toldPutBack.set(player.id, now);
  system.run(() => {
    try {
      player.sendMessage("§c[Rubedo] §7That block broke too fast (instant break), so it was put back.");
    } catch {}
  });
}

/**
 * Fast break check. Returns true if the break should be cancelled.
 * @param {import("@minecraft/server").PlayerBreakBlockBeforeEvent} ev
 */
function fastBreak(ev) {
  const { player, block } = ev;
  const now = system.currentTick;
  const prev = lastBreakTick.get(player.id);
  lastBreakTick.set(player.id, now);
  if (FAST_BREAK.percent <= 0) return false;
  const need = breakTicks(player, block, ev.itemStack ?? heldItem(player));
  if (need === undefined || need < FAST_BREAK.minTicks) return false;
  const key = keyOf(block.location);
  const name = block.typeId.replace("minecraft:", "").replace(/_/g, " ");
  const st = started.get(player.id);
  /** @type {number | undefined} */
  let took;
  if (st && st.key === key) {
    started.delete(player.id);
    took = now - st.tick;
  } else if (prev !== undefined) {
    // Holding the button: Minecraft sends no new "started hitting" for the next
    // block. They can't have mined it longer than since their last break.
    took = now - prev;
  } else {
    unmatched.set(player.id, { key, tick: now, need, name });
    return false;
  }
  if (took < (need * FAST_BREAK.percent) / 100) {
    fastFlag(player, name, took, need);
    tellPutBack(player);
    return true;
  }
  fastBuf.set(player.id, Math.max(0, (fastBuf.get(player.id) ?? 0) - 1));
  return false;
}

/** @type {Map<string, {ms: number, tick: number}>} */
const lastBreak = new Map();
/** @type {Map<string, number[]>} */
const breaksPerSecond = new Map();
/** Breaks of blocks they weren't looking at, in a row @type {Map<string, number>} */
const lookBuf = new Map();

/** Hidden blocks broken in a row (through walls) */
const wallBuf = new Map();

/**
 * Can the player see any part of this block? Lines go from their eyes to the
 * middle and corners of each side facing them; it's hidden only if every
 * line passes through another full solid block (stone, logs, dirt…).
 * @param {import("@minecraft/server").Player} player @param {import("@minecraft/server").Block} block
 * @returns {string | undefined} the block in the way, if it's hidden
 */
function hiddenBehind(player, block) {
  const eye = player.getHeadLocation();
  const dim = player.dimension;
  const at = (x, y, z) => {
    try {
      return dim.getBlock({ x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) });
    } catch {
      return undefined;
    }
  };
  const eyeB = at(eye.x, eye.y, eye.z);
  if (eyeB && isFullSolid(eyeB.typeId)) return undefined; // head in a block (crawling, phase handles it)
  const b = block.location;
  const c = { x: b.x + 0.5, y: b.y + 0.5, z: b.z + 0.5 };
  /** @type {import("@minecraft/server").Vector3[]} */
  const points = [];
  for (const axis of /** @type {const} */ (["x", "y", "z"])) {
    const d = eye[axis] - c[axis];
    if (Math.abs(d) < 0.5) continue; // this side doesn't face them
    const face = { ...c, [axis]: c[axis] + Math.sign(d) * 0.49 };
    const [u, v] = /** @type {const} */ (["x", "y", "z"]).filter((k) => k !== axis);
    points.push(face);
    for (const [du, dv] of [[0.4, 0.4], [0.4, -0.4], [-0.4, 0.4], [-0.4, -0.4]]) points.push({ ...face, [u]: face[u] + du, [v]: face[v] + dv });
  }
  if (!points.length) return undefined; // their eyes are inside its outline
  let wall;
  for (const p of points) {
    const len = Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z);
    const steps = Math.ceil(len / 0.1);
    let blocked;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = eye.x + (p.x - eye.x) * t, y = eye.y + (p.y - eye.y) * t, z = eye.z + (p.z - eye.z) * t;
      if (Math.floor(x) === b.x && Math.floor(y) === b.y && Math.floor(z) === b.z) break; // reached the block
      const w = at(x, y, z);
      if (w && isFullSolid(w.typeId)) {
        blocked = w.typeId;
        break;
      }
    }
    if (!blocked) return undefined;
    wall = blocked;
  }
  return wall;
}

world.beforeEvents.playerBreakBlock.subscribe((ev) => {
  const { player, block } = ev;
  if (ev.cancel) return; // already cancelled (e.g. protected region): not a real break
  const nukerOn = moduleOn("nuker") && !exempt(player, "nuker");
  const fastOn = moduleOn("fastBreak") && !exempt(player, "fastBreak");
  if (gameModeOf(player) === "creative" || (!nukerOn && !fastOn)) return skipNotice(player, ["nuker", "fastBreak"]);
  if (!nukerOn) skipNotice(player, ["nuker"]);
  if (!fastOn) skipNotice(player, ["fastBreak"]);

  if (nukerOn && IMPOSSIBLE_BREAKS.includes(block.typeId)) {
    ev.cancel = true;
    flag(player, "nuker", `tried to break ${block.typeId}`, 2);
    return;
  }
  // Nuker through walls (Fucker, bed breakers): breaking a block they can't see
  if (nukerOn && NUKER.throughWalls) {
    const wall = hiddenBehind(player, block);
    if (wall) {
      ev.cancel = true;
      const n = (wallBuf.get(player.id) ?? 0) + 1;
      wallBuf.set(player.id, n);
      if (n >= 2) {
        wallBuf.set(player.id, 0);
        flag(player, "nuker", `through walls: broke ${block.typeId.replace("minecraft:", "").replace(/_/g, " ")} hidden behind ${wall.replace("minecraft:", "").replace(/_/g, " ")}`);
      }
      return;
    }
    wallBuf.set(player.id, Math.max(0, (wallBuf.get(player.id) ?? 0) - 0.5));
  }
  if (block.getTags().some((t) => FAST_BREAK_BLOCK_TAGS.includes(t))) return;
  // The server is catching up after a freeze: everything they mined meanwhile
  // arrives at once, so the timing can't be judged
  if (serverLagging()) {
    lastBreakTick.delete(player.id);
    started.delete(player.id);
    return;
  }
  // Blocks that break instantly (grass, flowers, torches...): swinging in a
  // fight can break two within 70 ms
  if (INSTANT_BREAK.test(block.typeId.replace("minecraft:", ""))) return;

  // Fast Break: one block mined in an instant
  if (fastOn && fastBreak(ev)) {
    ev.cancel = true;
    return;
  }
  if (!nukerOn) return;

  // Nuker 1: breaking blocks they aren't looking at (touch players skipped)
  if (NUKER.maxLookAngle < 180 && !usesTouch(player)) {
    const angle = lookAngle(player, block.location);
    if (angle > NUKER.maxLookAngle) {
      const n = (lookBuf.get(player.id) ?? 0) + 1;
      lookBuf.set(player.id, n);
      if (n >= NUKER.lookBuffer) {
        ev.cancel = true;
        flag(player, "nuker", `broke a block ${Math.round(angle)}° away from where they look`);
        return;
      }
    } else lookBuf.set(player.id, Math.max(0, (lookBuf.get(player.id) ?? 0) - 1));
  }

  // Nuker 2: too many blocks too fast. Blocks they can legitimately mine
  // instantly (Efficiency V + Haste II on stone) don't count.
  const need = breakTicks(player, block, ev.itemStack ?? heldItem(player));
  if (need === 0) return;
  const now = Date.now();
  const tick = system.currentTick;
  const old = lastBreak.get(player.id) ?? { ms: 0, tick: -1 };
  lastBreak.set(player.id, { ms: now, tick });

  const recent = (breaksPerSecond.get(player.id) ?? []).filter((t) => tick - t < 20);
  recent.push(tick);
  breaksPerSecond.set(player.id, recent);

  // A nuker breaks many blocks in the same tick. A fast pickaxe (Haste, a
  // generator that puts the block straight back) can break one every tick,
  // about 50 ms apart: that's fine. The blocks-a-second limit goes up with
  // how fast this block can be mined (up to one a tick; a block worked out
  // to take 2 ticks can really go in 1, so a tick is taken off).
  const sameTick = tick === old.tick && now - old.ms < LIVE.impossibleBreakTime;
  const perSecond = Math.max(NUKER.maxPerSecond, need === undefined ? 21 : Math.ceil(20 / Math.max(1, need - 1)) + 1);
  if (sameTick || recent.length > perSecond) {
    ev.cancel = true;
    flag(player, "nuker", sameTick ? `${now - old.ms}ms between breaks` : `${recent.length} blocks in 1 second (max ${perSecond})`, 0.5);
  }
});

world.afterEvents.playerLeave.subscribe(({ playerId }) => {
  wallBuf.delete(playerId);
  lastBreak.delete(playerId);
  lastBreakTick.delete(playerId);
  toldPutBack.delete(playerId);
  lookBuf.delete(playerId);
  started.delete(playerId);
  unmatched.delete(playerId);
  fastBuf.delete(playerId);
  breaksPerSecond.delete(playerId);
});
