import { world, system } from "@minecraft/server";
import { VEHICLE, MOVEMENT } from "../config.js";
import { flag, exempt, moduleOn, gameModeOf, isValid } from "../core/utils.js";
import { serverLagging } from "./movement.js";

/**
 * Vehicle (EntityFly, EntitySpeed, EntityJesus)
 * --------------------------------------------------------------------------
 * The movement checks skip anyone riding, so hacks that move the boat or
 * horse they ride are checked here instead:
 * - fly: the vehicle rises or floats in the air for VEHICLE.airTicks
 *   (horse jumps are short, so they're fine)
 * - speed: faster than that kind of mob or boat can go (VEHICLE.speed)
 * - Jesus: a horse or pig walking on water (boats float, striders walk on lava)
 * The vehicle is put back where it last was on the ground or water.
 * Only the rider steering it is checked (not passengers), and flying / water
 * only for rides that can't do that (a happy ghast or an add-on dragon can fly).
 * --------------------------------------------------------------------------
 */

/** @typedef {import("@minecraft/server").Vector3} V3 */
/** @type {Map<string, {vehicle: string, last: V3, safe: V3, air: number, water: number, hist: number[], speedBuf: number, ignoreUntil: number, lastIce: number}>} */
const state = new Map();

/** @param {import("@minecraft/server").Dimension} dim @param {number} x @param {number} y @param {number} z */
function blockAt(dim, x, y, z) {
  try {
    return dim.getBlock({
      x: Math.floor(x),
      y: Math.floor(y),
      z: Math.floor(z),
    });
  } catch {
    return undefined;
  }
}
const LIQUID = /^minecraft:(flowing_)?(water|lava)$/;
const isLiquid = (/** @type {any} */ b) =>
  !!b && (b.isLiquid || LIQUID.test(b.typeId));

/** Something under the vehicle: a block, or water/lava for it to float on. @param {import("@minecraft/server").Entity} v */
function supported(v) {
  const { x, y, z } = v.location;
  const r = 0.5;
  for (const d of [0.1, 0.6]) {
    for (const [ox, oz] of [
      [0, 0],
      [r, r],
      [r, -r],
      [-r, r],
      [-r, -r],
    ]) {
      const b = blockAt(v.dimension, x + ox, y - d, z + oz);
      if (!b || !b.isAir) return true;
    }
  }
  return false;
}

/** Rides that can't fly or walk on water: only these get the EntityFly and EntityJesus checks */
const GROUND_RIDES = new Set(["boat", "minecart", "horse", "donkey", "mule", "camel", "skeleton_horse", "zombie_horse", "pig", "strider", "llama", "trader_llama"]);

/** Is this player the one steering (the first rider)? Passengers just come along. @param {import("@minecraft/server").Player} player @param {import("@minecraft/server").Entity} v */
function steering(player, v) {
  try {
    const riders = /** @type {any} */ (v.getComponent("minecraft:rideable"))?.getRiders?.();
    if (riders?.length) return riders[0].id === player.id;
  } catch {}
  return true;
}

/** On ice (packed, blue, frosted…)? @param {import("@minecraft/server").Entity} v */
function onIce(v) {
  const { x, y, z } = v.location;
  for (const d of [0.1, 0.6]) {
    if (blockAt(v.dimension, x, y - d, z)?.typeId.includes("ice")) return true;
  }
  return false;
}

/** "minecraft:oak_boat" → "boat", "minecraft:horse" → "horse" @param {string} typeId */
function kind(typeId) {
  const id = typeId.replace("minecraft:", "");
  if (/boat|raft/.test(id)) return "boat";
  if (/minecart/.test(id)) return "minecart";
  return id;
}

/** @param {import("@minecraft/server").Player} player @param {import("@minecraft/server").Entity} v @param {string} detail @param {NonNullable<ReturnType<typeof state.get>>} s */
function fail(player, v, detail, s) {
  flag(player, "vehicle", detail, 2);
  try {
    v.teleport(s.safe, { dimension: v.dimension, keepVelocity: false });
  } catch {}
  s.last = { ...s.safe };
  s.air = 0;
  s.water = 0;
  s.hist = [];
  s.ignoreUntil = system.currentTick + 5;
}

system.runInterval(() => {
  if (!moduleOn("vehicle")) return;
  const now = system.currentTick;
  for (const player of world.getPlayers()) {
    /** @type {import("@minecraft/server").Entity | undefined} */
    let v;
    try {
      v = /** @type {any} */ (player.getComponent("minecraft:riding"))
        ?.entityRidingOn;
    } catch {}
    if (!v || !isValid(v)) {
      state.delete(player.id);
      continue;
    }
    const gm = gameModeOf(player);
    if (gm === "creative" || gm === "spectator" || exempt(player, "vehicle") || !steering(player, v)) {
      state.delete(player.id);
      continue;
    }
    const loc = v.location;
    let s = state.get(player.id);
    if (!s || s.vehicle !== v.id) {
      state.set(
        player.id,
        (s = {
          vehicle: v.id,
          last: { ...loc },
          safe: { ...loc },
          air: 0,
          water: 0,
          hist: [],
          speedBuf: 0,
          ignoreUntil: now + 10,
          lastIce: -1e9,
        }),
      );
      continue;
    }
    const dx = loc.x - s.last.x,
      dy = loc.y - s.last.y,
      dz = loc.z - s.last.z;
    const h = Math.hypot(dx, dz);
    s.last = { ...loc };
    if (now < s.ignoreUntil || h > 20) continue; // just got on, or teleported
    // The server is catching up after a freeze: the ride's movement arrives all at once
    if (serverLagging()) {
      s.hist = [];
      s.air = 0;
      continue;
    }
    const k = kind(v.typeId);

    const ground = GROUND_RIDES.has(k);

    // EntityFly: rising or floating in the air
    if (!ground) {
      s.air = 0;
      s.safe = { ...loc };
    } else if (!supported(v)) {
      if (dy >= -0.01) s.air++;
      if (s.air >= VEHICLE.airTicks) {
        fail(player, v, `entity fly: ${k} in the air for ${s.air} ticks`, s);
        continue;
      }
    } else {
      s.air = 0;
      s.safe = { ...loc };
    }

    // EntityJesus: a horse or pig on top of water (boats float, striders walk on lava)
    if (ground && k !== "boat" && k !== "strider") {
      const below = blockAt(v.dimension, loc.x, loc.y - 0.1, loc.z);
      const at = blockAt(v.dimension, loc.x, loc.y + 0.1, loc.z);
      let inWater = false;
      try {
        inWater = !!(/** @type {any} */ (v).isInWater);
      } catch {}
      if (isLiquid(below) && at?.isAir && !inWater) {
        if (++s.water >= 20) {
          fail(
            player,
            v,
            `entity jesus: ${k} walking on ${below?.typeId.includes("lava") ? "lava" : "water"}`,
            s,
          );
          continue;
        }
      } else s.water = 0;
    }

    // EntitySpeed: faster than this ride can go (5-tick average)
    s.hist.push(h);
    if (s.hist.length > 5) s.hist.shift();
    const avg = s.hist.reduce((a, b) => a + b, 0) / s.hist.length;
    if (onIce(v)) s.lastIce = now;
    // Horses, pigs and the rest are much faster on ice (boats already are: their limit is high)
    const max =
      (/** @type {Record<string, number>} */ (VEHICLE.speed)[k] ??
        VEHICLE.defaultSpeed) *
      (k !== "boat" && now - s.lastIce < 40 ? MOVEMENT.iceMultiplier : 1);
    if (s.hist.length === 5 && avg > max) {
      if (++s.speedBuf >= 6) {
        s.speedBuf = 0;
        fail(
          player,
          v,
          `entity speed: ${k} at ${avg.toFixed(2)} blocks a tick (max ${+max.toFixed(2)})`,
          s,
        );
        continue;
      }
    } else s.speedBuf = Math.max(0, s.speedBuf - 0.5);
  }
}, 1);

world.afterEvents.playerLeave.subscribe(({ playerId }) =>
  state.delete(playerId),
);
