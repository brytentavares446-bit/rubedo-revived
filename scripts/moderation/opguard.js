import { world, system } from "@minecraft/server";
import { LIVE } from "../config.js";
import { isUnlocked } from "../core/unlock.js";
import { isOperator, permLevel, ownerRecord, alertStaff, isValid, isJoining } from "../core/utils.js";

/*
|--------------------------------------------------------------------------
| Members can't be game operators (Nerd Settings → General, on by default)
|--------------------------------------------------------------------------
| An operator can /give, /gamemode, /tp and /kill, and the anti-cheat skips
| them, so a hacker made operator would be unstoppable. Once Rubedo is
| enabled and has an Owner, operator is taken away from anyone whose role is
| Member. Staff and higher keep it. Before there's an Owner nothing happens,
| so whoever sets Rubedo up can still run /function rubedo/op (Step 2).
*/

/** id -> tick we last removed it, so a slow deop isn't repeated every check */
const recent = new Map();

system.runInterval(() => {
  if (!LIVE.deopMembers || !isUnlocked() || !ownerRecord()) return;
  const now = system.currentTick;
  for (const p of world.getPlayers()) {
    if (!isValid(p) || isJoining(p) || !isOperator(p) || permLevel(p) >= 1) continue;
    if (now - (recent.get(p.id) ?? -1e9) < 200) continue;
    recent.set(p.id, now);
    const name = p.name.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    try {
      world.getDimension("overworld").runCommand(`deop "${name}"`);
    } catch (e) {
      console.warn(`[Rubedo] Couldn't remove operator from ${p.name}: ${e}`);
      continue;
    }
    p.sendMessage("§eRubedo removed your operator status: only Staff and higher roles can be operators here. Ask an Admin if you need a role.");
    alertStaff(`§e${p.name}§7 was a game operator with the Member role: §coperator removed§7 (Nerd Settings → General)`);
    console.warn(`[Rubedo] Removed operator from ${p.name} (role: Member)`);
  }
}, 40);
world.afterEvents.playerLeave.subscribe(({ playerId }) => recent.delete(playerId));
