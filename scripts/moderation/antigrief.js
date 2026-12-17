import { world, system } from "@minecraft/server";
import { ANTI_GRIEF } from "../config.js";
import { isAdmin, isValid } from "../core/utils.js";
import { BETA } from "../core/beta.js";

/**
 * Anti-Grief [BETA] (off by default; Rubedo Settings → Anti-Grief)
 * --------------------------------------------------------------------------
 * - Explosions don't break blocks: TNT, fireballs, end crystals, respawn
 *   anchors, beds and TNT minecarts still blow up (they hurt and push players)
 *   but the ground stays. Creepers have their own two switches: explode
 *   (off: they disappear right before blowing up) and break blocks.
 * - The fire an explosion leaves is put out.
 * - Only Admins and up can have explosives: TNT, end crystals, fire charges,
 *   respawn anchors and TNT minecarts are taken from everyone else, they can't
 *   pick them up, and ones they set off are removed.
 * --------------------------------------------------------------------------
 */

export const EXPLOSIVE_ITEMS = ["minecraft:tnt", "minecraft:end_crystal", "minecraft:fire_charge", "minecraft:respawn_anchor", "minecraft:tnt_minecart"];
const EXPLOSIVE_ENTITIES = ["minecraft:tnt", "minecraft:ender_crystal", "minecraft:end_crystal", "minecraft:tnt_minecart", "minecraft:fireball"];

const on = () => ANTI_GRIEF.enabled;

// ── Explosions don't break blocks ───────────────────────────────────
world.beforeEvents.explosion.subscribe((ev) => {
  if (!on()) return;
  let creeper = false;
  /** @type {import("@minecraft/server").Vector3 | undefined} */
  let at;
  try {
    creeper = ev.source?.typeId === "minecraft:creeper";
    at = ev.source?.location;
  } catch {}
  if (creeper && !ANTI_GRIEF.creeperExplode) {
    // the creeper disappears right before it blows up
    ev.cancel = true;
    const src = ev.source;
    system.run(() => {
      try {
        if (src && isValid(src)) src.remove();
      } catch {}
    });
    return;
  }
  const blocks = ev.getImpactedBlocks();
  if (!at && blocks.length) at = blocks[Math.floor(blocks.length / 2)].location;
  const protect = creeper ? !ANTI_GRIEF.creeperBreakBlocks : ANTI_GRIEF.noBlockDamage;
  if (protect && blocks.length) ev.setImpactedBlocks([]);
  if (ANTI_GRIEF.noFire && at) {
    const where = { ...at };
    const dim = ev.dimension;
    // fire shows up a moment after the blast
    for (const delay of [1, 5, 20]) system.runTimeout(() => putOutFire(dim, where, 7), delay);
  }
});

/** @param {import("@minecraft/server").Dimension} dim @param {import("@minecraft/server").Vector3} c @param {number} r */
function putOutFire(dim, c, r) {
  for (let x = -r; x <= r; x++)
    for (let y = -r; y <= r; y++)
      for (let z = -r; z <= r; z++) {
        try {
          const b = dim.getBlock({ x: Math.floor(c.x) + x, y: Math.floor(c.y) + y, z: Math.floor(c.z) + z });
          if (b && /^minecraft:(soul_)?fire$/.test(b.typeId)) b.setType("minecraft:air");
        } catch {}
      }
}

// ── Only Admins and up have explosives ──────────────────────────────
const explosivesOn = () => on() && ANTI_GRIEF.adminExplosives;
/** told about it in the last minute @type {Map<string, number>} */
const told = new Map();

/** @param {import("@minecraft/server").Player} player */
function tellOnce(player) {
  const now = system.currentTick;
  if (now - (told.get(player.id) ?? -1e9) < 1200) return;
  told.set(player.id, now);
  player.sendMessage("§cOnly Admins can have explosives here (TNT, end crystals, fire charges, respawn anchors). They were removed.");
}

system.runInterval(() => {
  if (!explosivesOn()) return;
  for (const player of world.getPlayers()) {
    if (!isValid(player) || isAdmin(player)) continue;
    try {
      const inv = player.getComponent("minecraft:inventory")?.container;
      if (!inv) continue;
      let took = false;
      for (let i = 0; i < inv.size; i++) {
        const it = inv.getItem(i);
        if (it && EXPLOSIVE_ITEMS.includes(it.typeId)) {
          inv.setItem(i, undefined);
          took = true;
        }
      }
      if (took) tellOnce(player);
    } catch {}
  }
}, 20);

if (BETA.pickup) {
  /** @type {any} */ (world.beforeEvents).entityItemPickup.subscribe((/** @type {any} */ ev) => {
    if (!explosivesOn() || ev.entity?.typeId !== "minecraft:player" || isAdmin(ev.entity)) return;
    if (EXPLOSIVE_ITEMS.includes(ev.item?.getComponent?.("minecraft:item")?.itemStack?.typeId)) ev.cancel = true;
  });
}

// Placed or lit by a non-Admin (with nobody Admin around): removed
world.afterEvents.playerPlaceBlock.subscribe(({ player, block }) => {
  if (!explosivesOn() || isAdmin(player)) return;
  try {
    if (EXPLOSIVE_ITEMS.includes(block.typeId)) {
      block.setType("minecraft:air");
      tellOnce(player);
    }
  } catch {}
});
world.afterEvents.entitySpawn.subscribe(({ entity }) => {
  if (!explosivesOn()) return;
  let id, loc, dimId;
  try {
    id = entity.typeId;
    if (!EXPLOSIVE_ENTITIES.includes(id)) return;
    loc = entity.location;
    dimId = entity.dimension.id;
  } catch {
    return;
  }
  // Who set it off? The nearest player within 8 blocks.
  let nearest, best = 64;
  for (const p of world.getPlayers()) {
    try {
      if (p.dimension.id !== dimId) continue;
      const d = (p.location.x - loc.x) ** 2 + (p.location.y - loc.y) ** 2 + (p.location.z - loc.z) ** 2;
      if (d < best) [nearest, best] = [p, d];
    } catch {}
  }
  if (!nearest || isAdmin(nearest)) return;
  if (id === "minecraft:fireball") return; // ghasts shoot these too: the blast just won't break blocks
  try {
    entity.remove();
    tellOnce(nearest);
  } catch {}
});
