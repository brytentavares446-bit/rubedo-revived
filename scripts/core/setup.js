import { world, system } from "@minecraft/server";
/** @typedef {import("@minecraft/server").Player} Player */
import { VERSION } from "../config.js";
import { BETA } from "./beta.js";
import { isOperator, isAdmin, isJoining } from "./utils.js";
import { isUnlocked, unlock } from "./unlock.js";
import { giveGuiItemMiddle } from "../gui/chestgui.js";
import { runChecks, reportLines, summary } from "./selfcheck.js";

/*
|--------------------------------------------------------------------------
| Step 1: /function rubedo/start
|--------------------------------------------------------------------------
| Like the original Rubedo, nothing works (core/unlock.js) until an operator
| runs /function rubedo/start. It runs the self-check with a progress bar
| where every step is a real check (Rubedo is enabled first, so the checks
| see it running), and shows the welcome with Step 2: /function rubedo/op,
| which makes them the Owner and puts the GUI diamond in the middle of
| their hotbar. Until then, operators are
| reminded in chat when they join (once they've finished loading) and every 10 minutes.
*/

/** Has /function rubedo/start unlocked Rubedo in this world? */
export const isSetUp = isUnlocked;

/** "■■■■■□□□□□ 50%" @param {number} pct */
function bar(pct) {
  const full = Math.round(pct / 10);
  return `§a${"■".repeat(full)}§8${"■".repeat(10 - full)} §f${pct}%`;
}

/** Each step is a real self-check: progress, its line. @returns {[number, string][]} */
function steps() {
  const checks = runChecks({ starting: true });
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
    " §a✔ §7Stops fly, speed, phase, Jesus, reach, killaura, nuker and crashers",
    " §a✔ §7Removes hacked items (32k, illegal stacks, banned items)",
    ` §a✔ §7Bans, kicks, ${BETA.chat ? "mutes, " : ""}freezes, regions and lockdown`,
    " §a✔ §7Rubedo Settings menu, reports and a chest GUI",
    "",
    "§6Next steps:",
    " §a✔ §7Step 1: §f/function rubedo/start §7- done, Rubedo is enabled",
    ` §f§lStep 2: §r§e/function rubedo/op §7- become the Owner and get the GUI diamond${isAdmin(player) ? " §a(done)" : ""}`,
    ` §f3. §e${BETA.chat ? "-gui" : "/rubedo:gui"} §7- Rubedo Settings (or right-click the GUI diamond)`,
    ` §f4. §e${BETA.chat ? "-help" : "/rubedo:help"} §7- every command`,
    ` §f5. §e${BETA.chat ? "-examples" : "/rubedo:examples"} §7- how to ban, kick and mute`,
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
  // Enable Rubedo first, so the self-check sees it running (no false
  // "not enabled" or "0 checks on" while it's starting)
  const first = !isSetUp();
  if (first) unlock(player.name, { version: VERSION });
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
    if (!first) unlock(player.name, { version: VERSION });
    try {
      player.onScreenDisplay.setTitle("§cRubedo §7Revived", { subtitle: "§aProtection active", fadeInDuration: 10, stayDuration: 60, fadeOutDuration: 20 });
      player.playSound("random.levelup");
    } catch {}
    // Already Owner/Admin: the GUI diamond goes in the middle of their hotbar now.
    // Otherwise /function rubedo/op (Step 2) gives it.
    if (isAdmin(player)) {
      try {
        giveGuiItemMiddle(player);
      } catch {}
    }
    if (first) {
      try {
        player.onScreenDisplay.setTitle("§a§lRubedo is enabled!", { subtitle: isAdmin(player) ? "§aThe GUI diamond is in your hotbar" : "§eStep 2: /function rubedo/op", fadeInDuration: 10, stayDuration: 80, fadeOutDuration: 20 });
      } catch {}
      welcome(player);
    }
    player.sendMessage(isAdmin(player) ? "§l§4[§cRubedo§4]§r §bThe Rubedo GUI diamond is in the middle of your hotbar: right-click it." : "§l§4[§cRubedo§4]§r §eNext: run §f/function rubedo/op §e(Step 2) to become the Owner and get the GUI diamond.");
    const checks = runChecks();
    player.sendMessage(`${summary(checks)}${checks.some((c) => c.status === "warn") ? "\n" + reportLines(checks.filter((c) => c.status === "warn")).join("\n") : ""}`);
    console.warn(`[Rubedo] Self-check run by ${player.name}: ${summary(checks).replace(/§./g, "")}`);
  }, 15);
}

system.afterEvents.scriptEventReceive.subscribe((ev) => {
  if (ev.id !== "rubedo:start") return;
  const p = ev.sourceEntity;
  if (p?.typeId === "minecraft:player") return runSetup(/** @type {Player} */ (p));
  // From the server console: no screen to show, just unlock it
  unlock("Console", { version: VERSION });
  console.warn(`[Rubedo] Rubedo Revived v${VERSION} set up from the console. Protects Worlds, Realms and Servers.`);
});

// Until it's unlocked, every operator/admin who joins is told Step 1, once
// they've finished loading (so slow devices or slow internet don't miss it),
// on screen and in chat. It repeats every join until it's done.
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (!initialSpawn || isSetUp()) return;
  let waited = 0;
  const id = system.runInterval(() => {
    waited += 20;
    if (!player.isValid || isSetUp()) return system.clearRun(id);
    if (isJoining(player) && waited < 40 * 20) return; // still loading in
    system.clearRun(id);
    if (!(isOperator(player) || isAdmin(player))) return;
    remind(player);
  }, 20);
});

/** "Rubedo isn't enabled yet: Step 1", in chat only (no title or action bar). @param {Player} player */
function remind(player) {
  player.sendMessage(`§l§4[§cRubedo§4]§r §c§lRubedo is NOT enabled yet! §r§e§lStep 1: §r§fRun §e/function rubedo/start §fto enable it.\n§7Until then nothing works: no anti-cheat, no Rubedo Settings, no GUI, no commands. §8Step 2 after that: /function rubedo/op`);
}

// And every 10 minutes after that, until it's enabled.
system.runInterval(() => {
  if (isSetUp()) return;
  for (const p of world.getPlayers()) if (isOperator(p) || isAdmin(p)) remind(p);
}, 12000);
