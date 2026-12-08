import { world, system } from "@minecraft/server";
/** @typedef {import("@minecraft/server").Player} Player */
import { VERSION, MODULES } from "../config.js";
import { db_settings } from "./db.js";
import { BETA } from "./beta.js";
import { isOperator, isAdmin, moduleOn } from "./utils.js";
import { allBans } from "./itembans.js";

/*
|--------------------------------------------------------------------------
| First-time setup: /function rubedo/start
|--------------------------------------------------------------------------
| Like installing an antivirus: a progress bar "unpacks" Rubedo step by step
| (it really checks each part), then a welcome message explains what Rubedo
| does and what to do next. It can be run again any time. Until someone has
| run it, operators get a reminder when they join.
*/

const KEY = "setup";

/** Has /function rubedo/start been run in this world? */
export function isSetUp() {
  return !!db_settings.get(KEY);
}

/** "■■■■■□□□□□ 50%" @param {number} pct */
function bar(pct) {
  const full = Math.round(pct / 10);
  return `§a${"■".repeat(full)}§8${"■".repeat(10 - full)} §f${pct}%`;
}

/** Each step: progress, what it says. They run in order, one every ~0.75 s. @returns {[number, string][]} */
function steps() {
  const modules = Object.keys(MODULES);
  const on = modules.filter((m) => moduleOn(/** @type {any} */ (m))).length;
  const betaOn = Object.values(BETA).filter(Boolean).length;
  const players = world.getPlayers().length;
  return [
    [10, `Unpacking Rubedo Revived v${VERSION}`],
    [25, `Loading ${modules.length} anti-cheat checks (${on} on)`],
    [40, BETA.chat ? `Beta build: ${betaOn}/6 beta features active` : `Normal build: no experiments needed (${betaOn} extra features)`],
    [55, `Loading the banned items list (${allBans().length} entries)`],
    [70, "Protecting inventories, ender chests and armor"],
    [85, `Scanning ${players} online player${players === 1 ? "" : "s"}`],
    [100, "Protection active"],
  ];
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
  player.sendMessage("§l§4[§cRubedo§4]§r §7Starting setup...");
  const id = system.runInterval(() => {
    if (!player.isValid) return system.clearRun(id);
    const [pct, text] = list[i];
    try {
      player.onScreenDisplay.setActionBar(`§cRubedo §8| ${bar(pct)} §7${text}`);
    } catch {}
    player.sendMessage(`§8[${pct === 100 ? "§a✔" : "§e…"}§8] §7${text}`);
    if (++i < list.length) return;
    system.clearRun(id);
    const first = !isSetUp();
    db_settings.set(KEY, { by: player.name, date: Date.now(), version: VERSION });
    try {
      player.onScreenDisplay.setTitle("§cRubedo §7Revived", { subtitle: "§aProtection active", fadeInDuration: 10, stayDuration: 60, fadeOutDuration: 20 });
      player.playSound("random.levelup");
    } catch {}
    welcome(player);
    console.warn(`[Rubedo] Setup ${first ? "completed" : "run again"} by ${player.name}`);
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

// Until it's been set up, remind operators when they join
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (!initialSpawn || isSetUp() || !(isOperator(player) || isAdmin(player))) return;
  system.runTimeout(() => {
    if (player.isValid && !isSetUp()) player.sendMessage("§l§4[§cRubedo§4]§r §eRubedo Revived is installed! Run §f/function rubedo/start §eto finish setting it up.");
  }, 60);
});
