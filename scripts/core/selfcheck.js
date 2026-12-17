import { world, system, ItemTypes } from "@minecraft/server";
import { VERSION, MODULES, PREFIX, LIVE } from "../config.js";
import { db_settings } from "./db.js";
import { BETA } from "./beta.js";
import { moduleOn, ownerRecord, isStaff, isOperator, isJoining } from "./utils.js";
import { isUnlocked } from "./unlock.js";
import { duplicateDetected } from "./instance.js";
import { isLockdown } from "../moderation/lockdown.js";
import { oreAlertsOn } from "../moderation/ores.js";
/** @typedef {import("@minecraft/server").Player} Player */

/*
|--------------------------------------------------------------------------
| Self-check
|--------------------------------------------------------------------------
| Rubedo checks itself: scripts, commands, saving, items, anti-cheat checks,
| a second Rubedo pack, an Owner. It runs by itself when the world starts:
| each Owner/Admin sees the result the first time they join. Also in
| Rubedo Settings → Self-check, and /function rubedo/start.
|
| The resource pack can't be checked: Minecraft doesn't tell scripts which
| resource packs are on, so it explains how to check it yourself.
*/

/** @typedef {{name: string, status: "ok" | "warn" | "info", text: string, fix?: string}} Check */

/** Checks that matter most; one of these being off is a warning */
const IMPORTANT = ["cbe", "crasher", "nuker", "fly", "speed"];

/** @type {{ok: number, failed: string[], total: number, done: boolean} | undefined} */
let registration;
/** commands.js reports how registration went. @param {{ok: number, failed: string[], done: boolean}} r @param {number} total */
export function setRegistration(r, total) {
  registration = { ...r, total };
}

/** @param {{starting?: boolean}} [opts] starting: called by /function rubedo/start while it runs @returns {Check[]} */
export function runChecks(opts = {}) {
  /** @type {Check[]} */
  const out = [];
  out.push({ name: "Scripts", status: "ok", text: `Rubedo Revived v${VERSION} is running` });
  out.push(isUnlocked() ? { name: "Enabled", status: "ok", text: opts.starting ? "Rubedo is starting (/function rubedo/start is currently running)" : "Rubedo is enabled (/function rubedo/start was run)" } : { name: "Enabled", status: "warn", text: "Rubedo isn't enabled: nothing works yet", fix: "Run /function rubedo/start" });

  const beta = Object.entries(BETA).filter(([, v]) => v).map(([k]) => k);
  out.push({
    name: "Build",
    status: "info",
    text: BETA.chat ? `Beta build: ${beta.length}/6 beta features work (${beta.join(", ")})` : `Normal build (no experiments)${beta.length ? `, ${beta.length} extra features` : ""}`,
  });

  if (!registration || !registration.done) out.push({ name: "Commands", status: "warn", text: "Commands didn't load", fix: "Restart the world. If it keeps happening, another add-on may be breaking Rubedo" });
  else if (registration.failed.length) out.push({ name: "Commands", status: "warn", text: `${registration.failed.length} commands didn't load (${registration.failed.slice(0, 4).join(", ")}${registration.failed.length > 4 ? "…" : ""})`, fix: "Another add-on (or a second Rubedo pack) already uses /rubedo:… Remove it" });
  else out.push({ name: "Commands", status: "ok", text: `All ${registration.ok} /rubedo: commands loaded` });

  try {
    const v = Math.random().toString(36).slice(2);
    db_settings.set("selfcheck.test", v);
    const back = db_settings.get("selfcheck.test");
    db_settings.delete("selfcheck.test");
    out.push(back === v ? { name: "Saving", status: "ok", text: "Bans, roles and settings can be saved" } : { name: "Saving", status: "warn", text: "Saving data doesn't work", fix: "The world may be read-only or full. Bans and settings won't be kept" });
  } catch (e) {
    out.push({ name: "Saving", status: "warn", text: `Saving data failed: ${e}`, fix: "Bans and settings won't be kept. Check the world isn't read-only" });
  }

  let item = false;
  try {
    item = !!ItemTypes.get("rubedo:gui");
  } catch {}
  out.push(item ? { name: "Pack items", status: "ok", text: "The Rubedo GUI diamond is loaded" } : { name: "Pack items", status: "warn", text: "The Rubedo GUI item is missing", fix: "Re-import the .mcaddon: the behavior pack seems incomplete" });

  const names = Object.keys(MODULES);
  const off = names.filter((n) => !moduleOn(/** @type {any} */ (n)));
  const offImportant = off.filter((n) => IMPORTANT.includes(n));
  out.push(
    offImportant.length
      ? { name: "Anti-cheat", status: "warn", text: `${names.length - off.length}/${names.length} checks on. Off: ${off.join(", ")}`, fix: `${offImportant.join(", ")} ${offImportant.length === 1 ? "is" : "are"} off: turn on in Rubedo Settings → Auto Mod` }
      : { name: "Anti-cheat", status: "ok", text: `${names.length - off.length}/${names.length} checks on${off.length ? ` (off: ${off.join(", ")})` : ""}` },
  );

  out.push(duplicateDetected() ? { name: "One pack", status: "warn", text: "Two Rubedo packs are running", fix: "Remove one of them in the world's behavior packs (keep only Normal or Beta)" } : { name: "One pack", status: "ok", text: "Only one Rubedo pack is on" });

  const owner = ownerRecord();
  out.push(owner ? { name: "Owner", status: "ok", text: `Owner: ${owner.name}` } : { name: "Owner", status: "info", text: "Nobody is Owner yet", fix: "Next: Step 2, /function rubedo/op (the first one becomes Owner and gets the GUI diamond)" });

  out.push({ name: "Resource pack", status: "info", text: "Can't be checked automatically", fix: "Open the chest GUI (the diamond): if it looks like a chest, the resource pack works" });
  // A reminder, so nobody forgets to turn testing off
  if (LIVE.alertsToEveryone) out.push({ name: "Beta testing", status: "warn", text: "Beta testing is ON: everyone sees anti-cheat alerts and operators are checked", fix: "Done testing? Turn it off in Rubedo Settings → Nerd Settings → General" });
  if (isLockdown()) out.push({ name: "Lockdown", status: "info", text: "Lockdown is ON: only admins can join" });
  out.push({ name: "Ore Alerts", status: "info", text: oreAlertsOn() ? "Ore Alerts are on" : "Ore Alerts are off (off by default)" });
  return out;
}

const ICON = { ok: "§a✔", warn: "§c⚠", info: "§b•" };

/** One line per check. @param {Check[]} checks */
export function reportLines(checks) {
  return checks.map((c) => `${ICON[c.status]} §f${c.name}: §7${c.text}${c.fix ? `\n   §8→ ${c.status === "warn" ? "§e" : "§7"}${c.fix}` : ""}`);
}

/** "✔ All checks passed (7/7)" or "⚠ 2 problems". @param {Check[]} checks */
export function summary(checks) {
  const graded = checks.filter((c) => c.status !== "info");
  const bad = graded.filter((c) => c.status === "warn");
  return bad.length ? `§c⚠ Self-check: ${bad.length} problem${bad.length === 1 ? "" : "s"}` : `§a✔ Self-check: all checks passed §7(${graded.length}/${graded.length})`;
}

/** The short version for chat. @param {Player} player @param {Check[]} checks */
export function sendShort(player, checks) {
  const bad = checks.filter((c) => c.status === "warn");
  player.sendMessage(
    [
      `${PREFIX} §fRubedo v${VERSION} ${summary(checks)}`,
      ...bad.map((c) => ` §c⚠ §f${c.name}: §7${c.text}${c.fix ? `\n   §8→ §e${c.fix}` : ""}`),
      "§8Details: Rubedo Settings → Self-check",
    ].join("\n"),
  );
}

/** Staff and up who already saw this session's check */
const shown = new Set();

// Runs by itself once Rubedo is unlocked: Staff and up see the result
// the first time they join, after they've finished loading (slow devices or
// slow internet don't miss it).
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (!initialSpawn || !isUnlocked()) return;
  let waited = 0;
  const id = system.runInterval(() => {
    waited += 20;
    if (!player.isValid) return system.clearRun(id);
    if (isJoining(player) && waited < 40 * 20) return; // still loading in
    system.clearRun(id);
    // Staff and up. Game operators only while there's no Owner yet (they're
    // the ones setting Rubedo up); after that an operator with the Member
    // role doesn't see it.
    if (shown.has(player.id) || !(isStaff(player) || (isOperator(player) && !ownerRecord()))) return;
    shown.add(player.id);
    sendShort(player, runChecks());
  }, 20);
});

// And in the server log when the world starts
system.runTimeout(() => {
  try {
    const c = runChecks();
    console.warn(`[Rubedo] ${summary(c).replace(/§./g, "")}${c.filter((x) => x.status === "warn").map((x) => ` | ${x.name}: ${x.text}`).join("")}`);
  } catch (e) {
    console.warn(`[Rubedo] Self-check failed: ${e}`);
  }
}, 60);
