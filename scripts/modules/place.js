import { world, system } from "@minecraft/server";
import { BANNED_BLOCKS, SCAFFOLD } from "../config.js";
import { flag, exempt, moduleOn, gameModeOf, isValid, skipNotice, effectLevel } from "../core/utils.js";
import { BETA } from "../core/beta.js";

/**
 * Minecraft Bedrock Anti Bad Blocks + Scaffold
 * @license MIT
 * @author Smell of curry (original), Rubedo Revived
 * --------------------------------------------------------------------------
 * Stops non-staff from placing banned blocks. With the beta API the
 * placement is cancelled; otherwise the block is removed right after.
 *
 * Scaffold (both builds): a block placed where the player isn't looking,
 * or bridging / towering under their own feet faster than a person can.
 * The block is removed and it counts as a "place" violation. Settings:
 * SCAFFOLD in config.js, or Nerd Settings → Check sensitivity.
 * --------------------------------------------------------------------------
 */
if (BETA.place) {
  /** @type {any} */ (world.beforeEvents).playerPlaceBlock.subscribe((ev) => {
    if (ev.cancel || !moduleOn("place") || exempt(ev.player, "place")) return;
    const id = ev.permutationToPlace.type.id;
    if (BANNED_BLOCKS.includes(id)) {
      ev.cancel = true;
      flag(ev.player, "place", `tried to place ${id}`);
    }
  });
} else {
  world.afterEvents.playerPlaceBlock.subscribe(({ block, player }) => {
    if (!moduleOn("place") || exempt(player, "place")) return;
    if (BANNED_BLOCKS.includes(block.typeId)) {
      const id = block.typeId;
      block.setType("minecraft:air");
      flag(player, "place", `placed ${id}`);
    }
  });
}

// ── Scaffold ─────────────────────────────────────────────────────────

/** @typedef {{look: number, under: {t: number, x: number, z: number, y: number}[]}} ScaffoldState */
/** @type {Map<string, ScaffoldState>} */
const state = new Map();
world.afterEvents.playerLeave.subscribe(({ playerId }) => state.delete(playerId));

/** Phone/tablet: you can tap a block without aiming at it. @param {import("@minecraft/server").Player} p */
export function usesTouch(p) {
  try {
    return String(/** @type {any} */ (p).inputInfo?.lastInputModeUsed) === "Touch";
  } catch {
    return false;
  }
}

/** Degrees between a view direction from `e` and the middle of block `b` */
function angleFrom(e, d, b) {
  const v = { x: b.x + 0.5 - e.x, y: b.y + 0.5 - e.y, z: b.z + 0.5 - e.z };
  const len = Math.hypot(v.x, v.y, v.z) * Math.hypot(d.x, d.y, d.z);
  if (!len) return 0;
  return (Math.acos(Math.max(-1, Math.min(1, (v.x * d.x + v.y * d.y + v.z * d.z) / len))) * 180) / Math.PI;
}

/**
 * Where each player looked in the last few ticks. Scaffold hacks turn the
 * head toward the block for just the tick they place, then turn it back
 * ("silent rotation"): looking away just before and just after is a snap.
 * @type {Map<string, {t: number, e: import("@minecraft/server").Vector3, d: import("@minecraft/server").Vector3}[]>}
 */
const views = new Map();
system.runInterval(() => {
  if (!moduleOn("place")) return;
  const t = system.currentTick;
  for (const p of world.getPlayers()) {
    try {
      const h = views.get(p.id) ?? [];
      h.push({ t, e: p.getHeadLocation(), d: p.getViewDirection() });
      while (h.length > 6) h.shift();
      views.set(p.id, h);
    } catch {}
  }
}, 1);
world.afterEvents.playerLeave.subscribe(({ playerId }) => views.delete(playerId));
/** The view closest to `t` ticks (at or before it) @param {string} id @param {number} t */
const viewAt = (id, t) => [...(views.get(id) ?? [])].reverse().find((v) => v.t <= t);

/** Degrees between where they look and the middle of the block. @param {import("@minecraft/server").Player} p @param {import("@minecraft/server").Vector3} b */
export function lookAngle(p, b) {
  const e = p.getHeadLocation();
  const d = p.getViewDirection();
  const v = { x: b.x + 0.5 - e.x, y: b.y + 0.5 - e.y, z: b.z + 0.5 - e.z };
  const len = Math.hypot(v.x, v.y, v.z) * Math.hypot(d.x, d.y, d.z);
  if (!len) return 0;
  return (Math.acos(Math.max(-1, Math.min(1, (v.x * d.x + v.y * d.y + v.z * d.z) / len))) * 180) / Math.PI;
}

world.afterEvents.playerPlaceBlock.subscribe(({ block, player }) => {
  if (!moduleOn("place") || !isValid(player)) return;
  const mode = gameModeOf(player);
  if (exempt(player, "place") || mode === "creative" || mode === "spectator") return skipNotice(player, ["place"]);
  // Scaffolding goes to the top or the end of the scaffolding they click, not
  // where they look, and towering up with it is fast: none of this fits it.
  // (It falls 6 blocks out, so it's no good for a bridging hack either.)
  if (block.typeId === "minecraft:scaffolding") return;
  let s = state.get(player.id);
  if (!s) state.set(player.id, (s = { look: 0, under: [] }));
  const b = block.location;
  const loc = player.location;
  const now = system.currentTick;
  /** @type {string | undefined} */
  let why;

  const underFeet = b.y < loc.y - 0.5 && b.y >= loc.y - 2.5 && Math.abs(b.x + 0.5 - loc.x) < 1.6 && Math.abs(b.z + 0.5 - loc.z) < 1.6;
  const st = /** @type {ScaffoldState} */ (s);

  // 1. Not looking at it (skipped for touch controls)
  if (!usesTouch(player)) {
    const angle = lookAngle(player, b);
    if (angle > SCAFFOLD.maxLookAngle) {
      if (++s.look >= SCAFFOLD.lookBuffer) why = `placed a block ${Math.round(angle)}° away from where they look`;
    } else if (underFeet && SCAFFOLD.maxLookAngle < 180) {
      // Looked at it: was it a snap? Check the tick just before and just after.
      // A hack turns the head for only that one tick; a person turning around
      // fast (telly bridging) takes a few ticks, so they're partly turned then.
      const before = viewAt(player.id, now - 1);
      const id = block.typeId;
      system.runTimeout(() => {
        if (!isValid(player)) return;
        const after = viewAt(player.id, now + 1);
        if (!before || !after || after.t <= now) return;
        const a1 = angleFrom(before.e, before.d, b), a2 = angleFrom(after.e, after.d, b);
        if (a1 > SCAFFOLD.maxLookAngle && a2 > SCAFFOLD.maxLookAngle) {
          if (++st.look >= SCAFFOLD.lookBuffer) {
            try {
              if (block.typeId === id) block.setType("minecraft:air");
            } catch {}
            flag(player, "place", `scaffold: head snapped to the block only while placing (${Math.round(a1)}° away before, ${Math.round(a2)}° after)`);
          }
        } else st.look = Math.max(0, st.look - 1);
      }, 2);
    } else s.look = Math.max(0, s.look - 1);
  }

  // 2 + 3. Under their own feet: bridging and towering speed
  if (underFeet) {
    s.under = s.under.filter((u) => now - u.t < 20);
    s.under.push({ t: now, x: b.x, y: b.y, z: b.z });
    const n = s.under.length;
    const first = s.under[0];
    const rose = b.y - first.y;
    const straightUp = s.under.every((u) => u.x === b.x && u.z === b.z);
    // Jump Boost jumps higher (more blocks a jump); Levitation lifts you up
    const towerMax = SCAFFOLD.maxTowerPerSecond + 1.5 * effectLevel(player, "jump_boost");
    if (!why && straightUp && rose >= 2 && n > towerMax && effectLevel(player, "levitation") === 0) why = `towered ${n} blocks in 1 second (max ${towerMax})`;
    else if (!why && !straightUp && n > SCAFFOLD.maxBridgePerSecond) why = `bridged ${n} blocks in 1 second (max ${SCAFFOLD.maxBridgePerSecond})`;
  }

  if (!why) return;
  try {
    block.setType("minecraft:air");
  } catch {}
  flag(player, "place", `scaffold: ${why}`);
});
