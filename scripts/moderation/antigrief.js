import { world, system } from "@minecraft/server";
import { ANTI_GRIEF } from "../config.js";
import { isAdmin, isValid } from "../core/utils.js";
import { BETA } from "../core/beta.js";
import { regionAtCached, regionExplosionRule, regionExplosives } from "./region.js";

/**
 * Anti-Grief [BETA] (off by default; Rubedo Settings → Anti-Grief)
 * --------------------------------------------------------------------------
 * - Every exploding thing (creepers, ghast fireballs, withers, TNT, TNT
 *   minecarts, end crystals, beds and respawn anchors; anyone can light TNT)
 *   has two switches: explode (off: nothing happens, it just disappears) and
 *   break blocks (off: it still hurts and pushes players, the ground stays).
 *   In the world they're all on (normal Minecraft) until you change them.
 * - Regions have their own switches (all off: protected) that win inside the
 *   border, even over a thing that's blocked in the world.
 * - Hurt mobs (per thing, world and regions): off = mobs aren't hurt by it
 *   (players still are). A Never hurt list keeps some mobs safe from all.
 * - Block lists: blocks explosions never break, and blocks they can still break.
 * - The fire an explosion leaves is put out.
 * - Only Admins and up can have explosives (a blacklist you pick from: TNT,
 *   end crystals, fire charges, respawn anchors, TNT minecarts): taken from
 *   everyone else, who can't pick them up or place them. Regions follow it
 *   (synced) but can allow some there only; only explosives are ever taken.
 * --------------------------------------------------------------------------
 */

export const EXPLOSIVE_ITEMS = ["minecraft:tnt", "minecraft:end_crystal", "minecraft:fire_charge", "minecraft:respawn_anchor", "minecraft:tnt_minecart"];

/** [key, name, mob?, icon] in menu order */
export const EXPLOSION_SOURCES = /** @type {const} */ ([
  ["creeper", "Creepers", true, "textures/items/gunpowder"],
  ["ghast", "Ghast fireballs", true, "textures/items/fireball"],
  ["wither", "Withers", true, "textures/items/nether_star"],
  ["tnt", "TNT", false, "textures/blocks/tnt_side"],
  ["tnt_minecart", "TNT minecarts", false, "textures/items/minecart_tnt"],
  ["crystal", "End crystals", false, "textures/items/end_crystal"],
  ["bed", "Beds and respawn anchors", false, "textures/items/bed_red"],
]);

/** What blew up? No source: a bed or respawn anchor. @param {string | undefined} typeId */
export function sourceOf(typeId) {
  if (!typeId) return "bed";
  const id = typeId.replace("minecraft:", "");
  if (id === "creeper") return "creeper";
  if (id === "fireball") return "ghast"; // ghasts, and fire charges from dispensers
  if (/^wither/.test(id)) return "wither";
  if (id === "tnt") return "tnt";
  if (id === "tnt_minecart") return "tnt_minecart";
  if (/(ender|end)_crystal/.test(id)) return "crystal";
  return undefined; // wind charges and the like: they don't break blocks anyway
}

const on = () => ANTI_GRIEF.enabled;
/** "chest, minecraft:beacon" → Set of full IDs @param {string} list */
export const blockList = (list) =>
  new Set(
    String(list ?? "")
      .split(/[,\s]+/)
      .map((w) => w.trim().toLowerCase())
      .filter(Boolean)
      .map((w) => (w.includes(":") ? w : `minecraft:${w}`)),
  );

/** The world's rule for this thing, or undefined (Anti-Grief off) @param {string} src */
const worldRule = (src) => (on() ? /** @type {any} */ (ANTI_GRIEF.sources)[src] : undefined);

world.beforeEvents.explosion.subscribe((ev) => {
  /** @type {any} */ let source;
  /** @type {string | undefined} */ let typeId;
  /** @type {import("@minecraft/server").Vector3 | undefined} */ let at;
  try {
    source = ev.source;
    typeId = source?.typeId;
    at = source?.location;
  } catch {}
  const src = sourceOf(typeId);
  if (!src) return;
  const dimId = ev.dimension.id;
  const blocks = ev.getImpactedBlocks();
  if (!at && blocks.length) at = blocks[Math.floor(blocks.length / 2)].location;
  const region = at ? regionAtCached(at, dimId) : undefined;
  const rule = region ? regionExplosionRule(region, src) : worldRule(src);
  if (rule && !rule.explode) {
    // no explosion at all: the creeper or TNT just disappears
    ev.cancel = true;
    system.run(() => {
      try {
        if (source && isValid(source)) source.remove();
      } catch {}
    });
    return;
  }
  const never = blockList(ANTI_GRIEF.neverBreak);
  const always = blockList(ANTI_GRIEF.alwaysBreak);
  let protectedAny = false;
  const kept = blocks.filter((b) => {
    const r = regionAtCached(b.location, dimId);
    const rr = r ? regionExplosionRule(r, src) : worldRule(src);
    if (!rr) return true; // Anti-Grief off, outside regions: normal Minecraft
    /** @type {string | undefined} */ let id;
    try {
      id = b.typeId;
    } catch {}
    if (id && never.has(id)) return false;
    if (rr.breakBlocks || (id && always.has(id))) return true;
    protectedAny = true;
    return false;
  });
  if (kept.length !== blocks.length) ev.setImpactedBlocks(kept);
  const fireOff = (on() && ANTI_GRIEF.noFire) || (region && protectedAny);
  if (fireOff && at) {
    const where = { ...at };
    const dim = ev.dimension;
    // fire shows up a moment after the blast
    for (const delay of [1, 5, 20]) system.runTimeout(() => putOutFire(dim, where, 7), delay);
  }
});

// ── Explosions hurting mobs ─────────────────────────────────────────
/**
 * Should this explosion damage to a mob be stopped? Players are never
 * protected here (that's PvP / the explode switch).
 * @param {import("@minecraft/server").Entity} hurt @param {any} damageSource
 */
function mobSafe(hurt, damageSource) {
  const cause = String(damageSource?.cause ?? "");
  if (cause !== "entityExplosion" && cause !== "blockExplosion") return false;
  if (!hurt || hurt.typeId === "minecraft:player") return false;
  let src;
  if (cause === "blockExplosion") src = "bed";
  else {
    const by = damageSource.damagingEntity?.typeId;
    src = sourceOf(by) ?? (by === "minecraft:player" ? "tnt" : undefined); // TNT lit by a player
  }
  if (!src) return false;
  let r;
  try {
    r = regionAtCached(hurt.location, hurt.dimension.id);
  } catch {}
  const rule = r ? regionExplosionRule(r, src) : worldRule(src);
  if (!rule) return false; // Anti-Grief off, outside regions
  if (blockList(ANTI_GRIEF.neverHurt).has(hurt.typeId)) return true;
  return !rule.hurtMobs;
}
if (BETA.hurt) {
  world.beforeEvents.entityHurt.subscribe((ev) => {
    if (mobSafe(ev.hurtEntity, ev.damageSource)) ev.cancel = true;
  });
} else {
  // older games: heal it back
  world.afterEvents.entityHurt.subscribe(({ hurtEntity, damageSource, damage }) => {
    if (!mobSafe(hurtEntity, damageSource)) return;
    try {
      const h = /** @type {any} */ (hurtEntity.getComponent("minecraft:health"));
      if (h) h.setCurrentValue(Math.min(h.effectiveMax, h.currentValue + damage));
    } catch {}
  });
}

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
/** On the world's blacklist? @param {string} id */
const worldBans = (id) => on() && ANTI_GRIEF.adminExplosives && !!(/** @type {any} */ (ANTI_GRIEF.explosiveItems)[id]);
/**
 * Can't this player have this explosive where they are? Inside a region, its
 * own setting: synced with the world, minus what it allows there.
 * @param {import("@minecraft/server").Player} player @param {string | undefined} id
 */
export function explosiveBannedFor(player, id) {
  if (!id || !EXPLOSIVE_ITEMS.includes(id) || isAdmin(player)) return false;
  let r;
  try {
    r = regionAtCached(player.location, player.dimension.id);
  } catch {}
  if (!r) return worldBans(id);
  const ex = regionExplosives(r);
  return ex.sync && worldBans(id) && !ex.allowed.includes(id);
}
/** told about it in the last minute @type {Map<string, number>} */
const told = new Map();

/** @param {import("@minecraft/server").Player} player */
function tellOnce(player) {
  const now = system.currentTick;
  if (now - (told.get(player.id) ?? -1e9) < 1200) return;
  told.set(player.id, now);
  player.sendMessage("§cOnly Admins can have some explosives here (TNT, end crystals…). They were removed. Nothing else was taken.");
}

system.runInterval(() => {
  if (!on() || !ANTI_GRIEF.adminExplosives) return;
  for (const player of world.getPlayers()) {
    if (!isValid(player) || isAdmin(player)) continue;
    try {
      const inv = player.getComponent("minecraft:inventory")?.container;
      if (!inv) continue;
      let took = false;
      for (let i = 0; i < inv.size; i++) {
        const it = inv.getItem(i);
        if (it && explosiveBannedFor(player, it.typeId)) {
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
    if (ev.entity?.typeId !== "minecraft:player") return;
    if (explosiveBannedFor(ev.entity, ev.item?.getComponent?.("minecraft:item")?.itemStack?.typeId)) ev.cancel = true;
  });
}

// Placed by someone who can't have it here: removed
world.afterEvents.playerPlaceBlock.subscribe(({ player, block }) => {
  try {
    if (explosiveBannedFor(player, block.typeId)) {
      block.setType("minecraft:air");
      tellOnce(player);
    }
  } catch {}
});
