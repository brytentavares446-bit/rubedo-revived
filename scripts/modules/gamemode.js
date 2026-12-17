import { world, system, GameMode } from "@minecraft/server";
import { flag, exempt, moduleOn, isValid, isJoining, alertCheck } from "../core/utils.js";

/**
 * Minecraft Bedrock Anti Gamemode
 * @license MIT
 * @author Smell of curry (original), Rubedo Revived
 * --------------------------------------------------------------------------
 * Only staff (and whitelisted players) may be in creative or spectator.
 * - Joining in creative/spectator: they're quietly put in survival. No
 *   punishment, since the world or server may have put them in it.
 * - Getting creative/spectator after they've joined: it's cancelled and
 *   they're punished (a ban by default, see "gamemode" in config.js).
 * --------------------------------------------------------------------------
 */
const ILLEGAL = [GameMode.Creative, GameMode.Spectator];

/** Players that have spawned in. Anyone else in the world is still loading. */
const arrived = new Set();
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (initialSpawn) arrived.add(player.id);
});
world.afterEvents.playerLeave.subscribe(({ playerId }) => arrived.delete(playerId));
// After a /reload everyone online has already joined
system.run(() => {
  for (const p of world.getPlayers()) arrived.add(p.id);
});

/** Still joining: not spawned yet, or in their join grace. @param {import("@minecraft/server").Player} player */
const stillJoining = (player) => !arrived.has(player.id) || isJoining(player);

world.beforeEvents.playerGameModeChange.subscribe((ev) => {
  const player = ev.player;
  if (!moduleOn("gamemode") || !isValid(player) || !ILLEGAL.includes(ev.toGameMode)) return;
  // While joining, Minecraft itself may set their gamemode: let it, the loop below fixes it quietly
  if (stillJoining(player) || exempt(player, "gamemode")) return;
  ev.cancel = true;
  const to = String(ev.toGameMode).toLowerCase();
  console.warn(`[Rubedo] Blocked ${player.name} switching to ${to} (not staff)`);
  system.run(() => {
    if (isValid(player)) flag(player, "gamemode", `tried to switch to ${to}`, 1);
  });
});

system.runInterval(() => {
  if (!moduleOn("gamemode")) return;
  for (const player of world.getPlayers()) {
    if (!isValid(player) || exempt(player, "gamemode", { ignoreJoin: true })) continue;
    let gm;
    try {
      gm = player.getGameMode();
    } catch {
      continue; // not loaded yet
    }
    if (!ILLEGAL.includes(gm)) continue;
    const mode = String(gm).toLowerCase();
    try {
      player.setGameMode(GameMode.Survival);
    } catch {
      continue; // try again next second
    }
    if (stillJoining(player)) {
      player.sendMessage(`§7You joined in §f${mode}§7, so Rubedo's anti-cheat put you in §fsurvival§7.`);
      console.warn(`[Rubedo] ${player.name} joined in ${mode}: set to survival`);
      alertCheck(`§e${player.name}§7 joined in §f${mode}§7 and was set to §fsurvival§7 (no punishment)`);
    } else flag(player, "gamemode", `was in ${mode}`, 1);
  }
}, 20);
