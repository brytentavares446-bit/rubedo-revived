import { world, system } from "@minecraft/server";
import { VERSION, PREFIX } from "../config.js";
import { isOperator, isStaff } from "./utils.js";

/*
| Detects a second Rubedo pack running in the same world (e.g. the beta and
| the stable build both added, or an old version left in the pack list).
| Two copies fight: each one's anti-dupe code deletes the other's GUI item and
| chest, and they disagree on who is staff.
|
|  - Older copies registered the same /rubedo: commands first -> registration fails.
|  - Newer copies announce themselves with a script event every 10 seconds.
*/

const ME = Math.random().toString(36).slice(2, 10);
/** @type {Set<string>} */
export const OTHER_COPIES = new Set();

export function duplicateDetected() {
  return OTHER_COPIES.size > 0;
}

/** @param {string} what */
export function reportDuplicate(what) {
  if (!OTHER_COPIES.has(what)) console.warn(`[Rubedo] another Rubedo pack is active: ${what}`);
  OTHER_COPIES.add(what);
}

system.afterEvents.scriptEventReceive.subscribe((ev) => {
  if (ev.id !== "rubedo:instance") return;
  const [id, version] = ev.message.split("|");
  if (id && id !== ME) reportDuplicate(`Rubedo Revived v${version}`);
});
system.runInterval(() => {
  try {
    system.sendScriptEvent("rubedo:instance", `${ME}|${VERSION}`);
  } catch {}
}, 200);

export function duplicateWarning() {
  return `${PREFIX} §cTwo Rubedo packs are running in this world (${[...OTHER_COPIES].join(", ")}). They fight each other: the GUI item disappears and the chest won't open. Keep only ONE Rubedo behavior pack in World Settings > Behavior Packs, then reload the world.`;
}

function warnAdmins() {
  if (!duplicateDetected()) return;
  for (const p of world.getPlayers()) if (isStaff(p) || isOperator(p)) p.sendMessage(duplicateWarning());
}
world.afterEvents.playerSpawn.subscribe(({ initialSpawn }) => {
  if (initialSpawn) system.runTimeout(warnAdmins, 60);
});
system.runInterval(warnAdmins, 20 * 60);
