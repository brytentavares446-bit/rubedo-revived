import { world, system } from "@minecraft/server";
/** @typedef {import("@minecraft/server").Player} Player */
import { VERSION } from "../config.js";
import { db_settings } from "./db.js";
import { BETA } from "./beta.js";
import { isOperator, isAdmin } from "./utils.js";
import { runChecks, reportLines, summary } from "./selfcheck.js";

/*
|--------------------------------------------------------------------------
| Welcome + /function rubedo/start
|--------------------------------------------------------------------------
| No extra step: the first time an Owner, Admin or operator joins, they get
| the welcome message (what Rubedo does, what to do next), and the self-check
| (core/selfcheck.js) runs by itself. /function rubedo/start runs the
| self-check now, with a progress bar where every step is a real check.
*/

const KEY = "setup";

/** Has the welcome been shown in this world? */
export function isSetUp() {
  return !!db_settings.get(KEY);
}

/** "■■■■■□□□□□ 50%" @param {number} pct */
function bar(pct) {
  const full = Math.round(pct / 10);
  return `§a${"■".repeat(full)}§8${"■".repeat(10 - full)} §f${pct}%`;
}

/** Each step is a real self-check: progress, its line. @returns {[number, string][]} */
function steps() {
  const checks = runChecks();
  const icon = { ok: "§a✔", warn: "§c⚠", info: "§b•" };
  return checks.map((c, i) => [Math.round(((i + 1) / checks.length) * 100), `${icon[c.status]} §f${c.name}: §7${c.text}${c.fix ? `\n   §8→ ${c.status === "warn" ? "§e" : "§7"}${c.fix}` : ""}`]);
}

/** The message shown when it's done. @param {Player} player */
function welcome(player) {
  const lines = [
    "§4§l============ §cRubedo §7Revived §4============",
    `§a§lInstalled and running! §r§7(v${VERSION}, ${BETA.chat ? "beta" : "normal"} build)`,
    "",
    "§fRubedo is an anti-cheat made to protect",
    "§e§lWorlds§r§f, §b§lRealms §r§fand §d§lServers§r§f.",
    "",
    "§6What it does:",
    " §a✔ §7Stops fly, speed, reach, killaura, nuker and crashers",
    " §a✔ §7Removes hacked items (32k, illegal stacks, banned items)",
    ` §a✔ §7Bans, kicks, ${BETA.chat ? "mutes, " : ""}freezes, regions and lockdown`,
    " §a✔ §7Rubedo Settings menu, reports and a chest GUI",
    "",
    "§6Next steps:",
    ` §f1. §e/function rubedo/op §7- become a Rubedo admin${isAdmin(player) ? " §a(done)" : ""}`,
    ` §f2. §e${BETA.chat ? "-gui" : "/rubedo:gui"} §7- Rubedo Settings (§e-gui get§7: the chest GUI diamond)`,
    ` §f3. §e${BETA.chat ? "-help" : "/rubedo:help"} §7- every command`,
    ` §f4. §e${BETA.chat ? "-examples" : "/rubedo:examples"} §7- how to ban, kick and mute`,
    "",
    "§7Tip: set the world's default permission to §fMember§7,",
    "§7so only people you trust can run commands.",
    "§8Original Rubedo by Smell of curry. Revived for today's Bedrock.",
    "§4§l=====================================",
  ];
  player.sendMessage(lines.join("\n"));
}

/** Run the setup for a player. @param {Player} player */
export function runSetup(player) {
  const list = steps();
  let i = 0;
  try {
    player.playSound("random.click");
  } catch {}
  player.sendMessage("§l§4[§cRubedo§4]§r §7Running the self-check...");
  const id = system.runInterval(() => {
    if (!player.isValid) return system.clearRun(id);
    const [pct, text] = list[i];
    try {
      player.onScreenDisplay.setActionBar(`§cRubedo §8| ${bar(pct)} §7Checking…`);
    } catch {}
    player.sendMessage(`§8[${pct}%] ${text}`);
    if (++i < list.length) return;
    system.clearRun(id);
    const first = !isSetUp();
    db_settings.set(KEY, { by: player.name, date: Date.now(), version: VERSION });
    try {
      player.onScreenDisplay.setTitle("§cRubedo §7Revived", { subtitle: "§aProtection active", fadeInDuration: 10, stayDuration: 60, fadeOutDuration: 20 });
      player.playSound("random.levelup");
    } catch {}
    if (first) welcome(player);
    const checks = runChecks();
    player.sendMessage(`${summary(checks)}${checks.some((c) => c.status === "warn") ? "\n" + reportLines(checks.filter((c) => c.status === "warn")).join("\n") : ""}`);
    console.warn(`[Rubedo] Self-check run by ${player.name}: ${summary(checks).replace(/§./g, "")}`);
  }, 15);
}

system.afterEvents.scriptEventReceive.subscribe((ev) => {
  if (ev.id !== "rubedo:start") return;
  const p = ev.sourceEntity;
  if (p?.typeId === "minecraft:player") return runSetup(/** @type {Player} */ (p));
  // From the server console: no screen to show, just mark it done
  db_settings.set(KEY, { by: "Console", date: Date.now(), version: VERSION });
  console.warn(`[Rubedo] Rubedo Revived v${VERSION} set up from the console. Protects Worlds, Realms and Servers.`);
});

// No extra step needed: the first time an Owner, Admin or operator joins,
// they get the welcome message once (the self-check runs by itself too).
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (!initialSpawn || isSetUp() || !(isOperator(player) || isAdmin(player))) return;
  system.runTimeout(() => {
    if (!player.isValid || isSetUp()) return;
    db_settings.set(KEY, { by: player.name, date: Date.now(), version: VERSION, auto: true });
    welcome(player);
  }, 60);
});
