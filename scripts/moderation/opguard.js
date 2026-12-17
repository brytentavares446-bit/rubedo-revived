import { world, system } from "@minecraft/server";
import { LIVE, PREFIX } from "../config.js";
import { isUnlocked } from "../core/unlock.js";
import { isOperator, permLevel, ownerRecord, alertStaff, isValid } from "../core/utils.js";
import { logAutomatic } from "../core/adminlog.js";

/*
|--------------------------------------------------------------------------
| Members can't be game operators (Nerd Settings → General, on by default)
|--------------------------------------------------------------------------
| An operator can /give, /gamemode, /tp and /kill, and the anti-cheat skips
| them, so a hacker made operator would be unstoppable. Once Rubedo is
| enabled and has an Owner, operator is taken away from anyone whose role is
| Member. Staff and higher keep it. Before there's an Owner nothing happens,
| so whoever sets Rubedo up can still run /function rubedo/op (Step 2).
|
| Checked the moment they spawn and every half second after, so there's no
| time to type /function rubedo/op or /tag @s add Op first.
|
| The world host (single-player / LAN) and a Realm owner can't lose
| operator: Rubedo tries once, then tells them and staff once and stops.
*/

/** id -> tick Rubedo tried to remove their operator status */
const tried = new Map();
/** Players whose operator can't be removed (host / Realm owner), until they rejoin */
const stuck = new Set();
/** How long to wait for a deop to take effect */
const WAIT = 40;

/** @param {import("@minecraft/server").Player} p */
function check(p) {
  if (!LIVE.deopMembers || !isUnlocked() || !ownerRecord() || !isValid(p)) return;
  const op = isOperator(p);
  if (!op || permLevel(p) >= 1) {
    if (tried.has(p.id) && !op) {
      // It worked
      tried.delete(p.id);
      p.sendMessage(`${PREFIX} §eRubedo removed your operator status: only Staff and higher roles can be operators here. Ask an Admin if you need a role.`);
      alertStaff(`§e${p.name}§7 was a game operator with the Member role: §coperator removed§7 (Nerd Settings → General)`);
      console.warn(`[Rubedo] Removed operator from ${p.name} (role: Member)`);
      logAutomatic("removed operator", p.name, "their role is Member");
    } else tried.delete(p.id);
    return;
  }
  if (stuck.has(p.id)) return;
  const now = system.currentTick;
  const at = tried.get(p.id);
  if (at === undefined) {
    tried.set(p.id, now);
    const name = p.name.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    try {
      world.getDimension("overworld").runCommand(`deop "${name}"`);
    } catch (e) {
      console.warn(`[Rubedo] Couldn't remove operator from ${p.name}: ${e}`);
    }
    return;
  }
  if (now - at < WAIT) return;
  // Still an operator: the world host or a Realm owner. Say so once and stop.
  tried.delete(p.id);
  stuck.add(p.id);
  p.sendMessage(`${PREFIX} §eYou're an operator with the Member role, and Rubedo can't remove it (you're the world host or Realm owner). Ask the Owner for a role, or run §f/function rubedo/op§e if there's no Owner.`);
  alertStaff(`§e${p.name}§7 is an operator with the Member role but §ccan't lose operator§7 (world host or Realm owner)`);
  console.warn(`[Rubedo] ${p.name} can't lose operator (world host or Realm owner)`);
  logAutomatic("couldn't remove operator", p.name, "world host or Realm owner");
}

world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (initialSpawn) system.run(() => check(player));
});
system.runInterval(() => {
  if (!LIVE.deopMembers || !isUnlocked() || !ownerRecord()) return;
  for (const p of world.getPlayers()) check(p);
}, 10);
world.afterEvents.playerLeave.subscribe(({ playerId }) => {
  tried.delete(playerId);
  stuck.delete(playerId);
});
