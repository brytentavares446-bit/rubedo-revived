import { world, system } from "@minecraft/server";
import { ActionFormData, ModalFormData, FormCancelationReason } from "@minecraft/server-ui";
import { PREFIX, VERSION, MODULES, ORE_ALERTS, LIVE, BETA_CHECKS, ANTI_GRIEF } from "../config.js";
import { isStaff, isAdmin, moduleOn, alertAdmins, moduleConfig, setModuleAction, PUNISHABLE, CHAT_MODULES } from "../core/utils.js";
import { db_settings } from "../core/db.js";
import { BETA } from "../core/beta.js";
import { formatMs } from "../core/time.js";
import { getSlowMode, setSlowMode, SLOWMODE_STEPS, spamMuteMinutes } from "../moderation/spam.js";
import { banItem, unbanItem, allBans, liftedBans, resetItemBans, normalizeId } from "../core/itembans.js";
import { openReports, getReport, dismissReport, clearReports } from "../moderation/report.js";
import { isLockdown, lockdownState, setLockdown } from "../moderation/lockdown.js";
import { getAppealLink, setAppealLink } from "../moderation/ban.js";
import { MODULE_INFO, moduleCategories, openGui, openInventory, openEnder, openInventoryFromUI, openEnderFromUI } from "./chestgui.js";
import { ban } from "../moderation/ban.js";
import { mute, unmute, getMute, MUTE_SUPPORTED } from "../moderation/mute.js";
import { freeze, unfreeze, isFrozen } from "../moderation/freeze.js";
import { canPunish } from "../moderation/staff.js";
import { setWhitelist, whitelistBlocked, setGameModeFor, wipeEnderChest, setSurvivalFly, WL_KINDS } from "../moderation/whitelist.js";
import { skyJail, releaseSkyJail, jailOf } from "../moderation/skyjail.js";
import { NERD_PAGES, settingsOn, currentValue, defaultValue, parseValue, saveNerd, resetNerd } from "../core/nerd.js";
import { logAction, adminLog, actionsBy, clearAdminLog, MAX_LOG } from "../core/adminlog.js";
import { runChecks, reportLines, summary } from "../core/selfcheck.js";
import { getAllRegions, getRegion, createRegion, deleteRegion, regionAt, setRegionPermission, setRegionPvpMode, regionExplosionRule, setRegionExplosionRule, regionExplosives, setRegionExplosives, playersIn, allowed, MEMBER_SWITCHES } from "../moderation/region.js";
import { EXPLOSION_SOURCES, EXPLOSIVE_ITEMS, blockList } from "../moderation/antigrief.js";
import { isUnlocked, tellLocked } from "../core/unlock.js";
import { addPunishment, allHistory, historyOf, clearHistoryOf, clearAllHistory, flushHistory, headIcon, suspectOf, clearSuspect, spamMutesOf, spamMutesSticky, resetSpamMutes } from "../moderation/history.js";
import { oreAlertsOn, setOreAlerts, trackedOres, addOre, removeOre, resetOres, oreHistory, clearOreHistory, oreName, MAX_HISTORY, setOreWhitelist } from "../moderation/ores.js";
import { openReports as reportsList } from "../moderation/report.js";
import { kick, alertStaff, getViolations, clearViolations, gameModeOf, whitelistOf, WL_FLY, WL_ORES } from "../core/utils.js";
import { allRoles, roleOf, whyNot, setRole, createRole, editRole, deleteRole, roleCounts, COLORS, LEVEL_NAMES } from "../moderation/roles.js";
import { permLevel, customRoles, isOperator, remindBetaTesting, noteTeleport } from "../core/utils.js";
/** @typedef {import("@minecraft/server").Player} Player */

/*
|--------------------------------------------------------------------------
| Rubedo Settings (form menu)
|--------------------------------------------------------------------------
| The settings menu from the original Rubedo: a list of buttons with icons.
| Open it with -gui (or -settings). The chest GUI (inventories, ender chests,
| quick ban...) is still there: right-click the Rubedo GUI diamond, or the
| "Chest GUI" button here.
|
| New settings go here, not in the chest GUI.
*/

const TITLE = "Rubedo Settings";
const BACK = "§8« Back";

/**
 * Show a form. While chat is open (right after typing -gui) the player is
 * "busy", so keep trying for a few seconds.
 * @param {Player} player @param {any} form @param {(res: any) => void} then
 */
function showForm(player, form, then, attempt = 0) {
  form
    .show(player)
    .then((/** @type {any} */ res) => {
      if (res.canceled) {
        if (res.cancelationReason === FormCancelationReason.UserBusy && attempt < 100) {
          system.runTimeout(() => showForm(player, form, then, attempt + 1), 4);
        } else remindBetaTesting(player); // closed Rubedo Settings
        return;
      }
      if (!isStaff(player)) return; // lost staff while the form was open
      then(res);
    })
    .catch((/** @type {any} */ e) => console.warn(`[Rubedo] settings form failed: ${e}`));
}

/**
 * A button list. Each entry: [text, icon or undefined, what clicking does].
 * @param {Player} player @param {string} title @param {string} body
 * @param {[string, string | undefined, () => void][]} buttons
 */
function menu(player, title, body, buttons) {
  const form = new ActionFormData().title(title).body(body);
  for (const [text, icon] of buttons) form.button(text, icon);
  showForm(player, form, (res) => buttons[res.selection]?.[2]());
}

/** @param {Player} player @param {string} msg */
const tell = (player, msg) => player.sendMessage(`${PREFIX} ${msg}`);

// ── Main menu ────────────────────────────────────────────────────────

/** Open Rubedo Settings. @param {Player} player */
export function openSettingsMenu(player) {
  if (!isUnlocked()) return tellLocked(player);
  if (!isStaff(player)) return tell(player, "§cOnly Rubedo staff can open the settings");
  const admin = isAdmin(player);
  const names = Object.keys(MODULES);
  const on = names.filter((n) => moduleOn(/** @type {any} */ (n))).length;
  const slow = getSlowMode();
  const reports = openReports().length;
  const lock = isLockdown();
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = [
    [`Auto Mod\n§8${on}/${names.length} checks on`, "textures/items/totem", () => openAutoMod(player)],
    [`Banned Items\n§8${allBans().length} banned`, "textures/items/nether_star", () => openItemBans(player)],
    [`Chat\n§8Slow mode: ${slow ? `${slow}s` : "off"}`, "textures/items/book_writable", () => openChat(player)],
    [`${reports ? "§c" : ""}Reports\n§8${reports} open`, "textures/items/paper", () => openReportList(player)],
    [`Roles\n§8You: ${roleOf(player).name}`, "textures/items/name_tag", () => openRolesMenu(player)],
  ];
  if (admin) {
    buttons.push(
      [`${lock ? "§c" : ""}Lockdown\n§8${lock ? "ON: only admins can join" : "off"}`, "textures/blocks/tnt_side", () => openLockdown(player)],
      ["Appeal Link\n§8Shown on the ban screen", "textures/items/sign", () => openAppeal(player)],
    );
  }
  buttons.push([`Players\n§8${world.getPlayers().length} online`, "textures/ui/rubedo_earth", () => openPlayerList(player)]);
  buttons.push([`Ore Alerts\n§8${oreAlertsOn() ? "§aon" : "off"} · ${oreHistory().length} finds`, "textures/blocks/diamond_ore", () => openOreAlerts(player)]);
  buttons.push([`Admin Log\n§8What staff did (${adminLog().length})`, "textures/items/book_written", () => openAdminLog(player)]);
  buttons.push([`Player History\n§8Everyone who has joined`, "textures/ui/rubedo_head_1", () => openHistoryList(player)]);
  if (permLevel(player) >= 3) buttons.push(["§5Nerd Settings\n§8Owner & Co-Owners: change everything", "textures/items/redstone_dust", () => openNerd(player)]);
  if (admin) buttons.push([`Anti-Grief\n§8${ANTI_GRIEF.enabled ? "§aon" : "off"} · explosions and explosives`, "textures/ui/rubedo_creeper", () => openAntiGrief(player)]);
  if (admin) buttons.push([`Regions\n§8${getAllRegions().length} protected area${getAllRegions().length === 1 ? "" : "s"}`, "textures/items/map_filled", () => openRegions(player)]);
  buttons.push([`Self-check\n§8Is everything working?`, "textures/items/spyglass", () => openSelfCheck(player)]);
  buttons.push([`Operators\n§8Members lose operator: ${LIVE.deopMembers ? "§aon" : "§coff"}`, crownIcon(), () => openOperators(player)]);
  buttons.push(["Chest GUI\n§8Inventories, quick ban...", "textures/items/diamond", () => openGui(player)]);
  menu(
    player,
    TITLE,
    `§4§lRubedo §r§7v${VERSION}\n§7Hi §f${player.name}§7 (${roleOf(player).color}${roleOf(player).name}§7)\n§8New world? Always run §7/function rubedo/start§8 first, then §7/function rubedo/op§8.\n§7The chest GUI also opens with the §bRubedo GUI§7 diamond (-gui get).`,
    buttons,
  );
}

// ── Auto Mod: turn checks on and off ─────────────────────────────────

/**
 * The punishments to pick from for a check. Mute only for chat checks.
 * The current one is added if it isn't a standard choice (e.g. "ban 60 min" from config.js).
 * @param {string} name @returns {{label: string, action: string, banMinutes: number}[]}
 */
export function punishmentChoices(name) {
  const list = [
    { label: "No punishment", action: "none", banMinutes: 0 },
    ...(CHAT_MODULES.includes(name) ? [{ label: "Mute", action: "mute", banMinutes: 0 }] : []),
    { label: "Kick", action: "kick", banMinutes: 0 },
    { label: "Ban 1 day", action: "ban", banMinutes: 1440 },
    { label: "Ban 7 days", action: "ban", banMinutes: 10080 },
    { label: "Ban forever", action: "ban", banMinutes: 0 },
  ];
  const cur = moduleConfig(name);
  const curAction = cur.action ?? "none";
  if (!list.some((c) => c.action === curAction && (curAction !== "ban" || c.banMinutes === (cur.banMinutes ?? 0)))) {
    list.push({ label: curAction === "ban" ? `Ban ${formatMs((cur.banMinutes ?? 0) * 60000)}` : curAction, action: curAction, banMinutes: cur.banMinutes ?? 0 });
  }
  return list;
}
/** @param {string} name */
function currentChoice(name) {
  const cur = moduleConfig(name);
  const a = cur.action ?? "none";
  return Math.max(0, punishmentChoices(name).findIndex((c) => c.action === a && (a !== "ban" || c.banMinutes === (cur.banMinutes ?? 0))));
}

/**
 * Auto Mod: each check has an on/off switch, and (if it can punish) a
 * dropdown right below it for what happens to cheaters: no punishment,
 * mute (chat checks), kick or ban. The chest GUI's settings page shows the
 * result as the pane colour.
 * @param {Player} player
 */
function openAutoMod(player) {
  const names = Object.keys(MODULES);
  const form = new ModalFormData().title("Auto Mod");
  /** @type {{name: string, kind: "on" | "punish" | "master"}[]} */
  const fields = [];
  form.toggle("§l§cPunishments§r §7(kick, ban, mute)\n§8Off: the anti-cheat only alerts. Flags, setbacks and blocked hacks still happen.", { defaultValue: LIVE.autoPunish });
  fields.push({ name: "", kind: "master" });
  // Grouped like the chest GUI: a heading above the first check of each category
  /** @type {Map<string, string>} */
  const heading = new Map();
  const ordered = moduleCategories().flatMap((c) => {
    if (c.modules[0]) heading.set(c.modules[0], c.name);
    return c.modules;
  });
  for (const n of ordered) {
    const info = /** @type {any} */ (MODULE_INFO)[n];
    const needsBeta = CHAT_MODULES.includes(n) && !BETA.chat;
    const head = heading.has(n) ? `§6§l— ${heading.get(n)} —\n§r` : "";
    const b = /** @type {any} */ (BETA_CHECKS)[n];
    const betaTag = b === true ? " §r§e[BETA] §8new, may have bugs" : b ? ` §r§8(${b.part.toLowerCase()}: §eBETA§8)` : "";
    const tip = info?.tip ? `\n§r${info.tip.join(" ").replace(/§b/g, "§7")}` : "";
    form.toggle(`${head}§l${info?.name ?? n}${betaTag}${needsBeta ? " §r§e(beta build)" : ""}${tip}`, { defaultValue: moduleOn(/** @type {any} */ (n)) });
    fields.push({ name: n, kind: "on" });
    if (PUNISHABLE.includes(/** @type {any} */ (n))) {
      const vl = moduleConfig(n).vl;
      form.dropdown(`§7Punishment${vl ? ` (at ${vl} violations)` : ""}`, punishmentChoices(n).map((c) => c.label), { defaultValueIndex: currentChoice(n) });
      fields.push({ name: n, kind: "punish" });
    }
  }
  form.toggle("§6Reset every check and punishment to its default", { defaultValue: false });
  showForm(player, form, (res) => {
    const values = res.formValues ?? [];
    if (values[fields.length] === true) {
      for (const n of names) {
        db_settings.delete(`module.${n}`);
        db_settings.delete(`action.${n}`);
      }
      alertAdmins(`§e${player.name}§7 reset all anti-cheat checks and punishments to their defaults`);
      console.warn(`[Rubedo] ${player.name} reset all modules to defaults`);
      return openSettingsMenu(player);
    }
    const changed = [];
    fields.forEach(({ name: n, kind }, i) => {
      if (kind === "master") {
        if (typeof values[i] === "boolean" && values[i] !== LIVE.autoPunish) {
          saveNerd({ "general.autoPunish": values[i] });
          changed.push(`Punishments ${values[i] ? "§aON" : "§cOFF (alerts only)"}`);
        }
        return;
      }
      const label = /** @type {any} */ (MODULE_INFO)[n]?.name ?? n;
      const want = values[i];
      if (kind === "on") {
        if (typeof want !== "boolean" || want === moduleOn(/** @type {any} */ (n))) return;
        db_settings.set(`module.${n}`, want);
        changed.push(`${label} ${want ? "§aON" : "§cOFF"}`);
        return;
      }
      if (typeof want !== "number" || want === currentChoice(n)) return;
      const pick = punishmentChoices(n)[want];
      if (!pick) return;
      setModuleAction(n, pick.action, pick.banMinutes);
      changed.push(`${label} §7→ §c${pick.label}`);
    });
    if (changed.length) {
      alertAdmins(`§e${player.name}§7 changed Auto Mod: ${changed.join("§7, ")}`);
      logAction(player.name, "changed Auto Mod", "", changed.join(", "));
      console.warn(`[Rubedo] ${player.name} changed modules: ${changed.join(", ").replace(/§./g, "")}`);
    }
    openSettingsMenu(player);
  });
}

// ── Banned items ─────────────────────────────────────────────────────

/** @param {Player} player */
function openItemBans(player) {
  const bans = allBans();
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = [
    ["§2+ Ban an item\n§8Type its name", undefined, () => openBanItemInput(player)],
    ["§2+ Ban the item in my hand", undefined, () => banHeld(player)],
    ...bans.map((b) => /** @type {[string, string | undefined, () => void]} */ ([`§c${b.id.replace("minecraft:", "")}\n§8${b.custom ? "Banned in game" : "Default"} · tap to unban`, undefined, () => openUnbanItem(player, b.id)])),
  ];
  if (bans.some((b) => b.custom) || liftedBans().length) {
    buttons.push([
      "§6Reset to defaults\n§8Undo in-game bans and unbans",
      undefined,
      () => {
        resetItemBans();
        alertAdmins(`§e${player.name}§7 reset banned items to the defaults`);
        openItemBans(player);
      },
    ]);
  }
  buttons.push([BACK, "textures/items/arrow", () => openSettingsMenu(player)]);
  menu(player, "Banned Items", `§7Players who have a banned item lose it (staff keep theirs).\n§7${bans.length} banned. Tap one to unban it.`, buttons);
}

/** @param {Player} player */
function openBanItemInput(player) {
  const form = new ModalFormData().title("Ban an item").textField("Item ID, like §ftnt§r or §fminecraft:elytra§r (* = anything)", "tnt");
  showForm(player, form, (res) => {
    const text = String(res.formValues?.[0] ?? "").trim();
    if (!text) return openItemBans(player);
    if (!/^[a-z0-9_:.*-]+$/i.test(text)) {
      tell(player, `§c"${text}" isn't an item ID. Use letters, numbers and _ like §fdiamond_sword`);
      return openItemBans(player);
    }
    doBan(player, text);
    openItemBans(player);
  });
}

/** @param {Player} player */
function banHeld(player) {
  const held = player.getComponent("minecraft:inventory")?.container?.getItem(player.selectedSlotIndex);
  if (!held) {
    tell(player, "§cYou're not holding anything");
    return openItemBans(player);
  }
  doBan(player, held.typeId);
  openItemBans(player);
}

/** @param {Player} player @param {string} id */
function doBan(player, id) {
  const typeId = normalizeId(id);
  if (!banItem(typeId)) return tell(player, `§e${typeId} is already banned`);
  tell(player, `§cBanned item §f${typeId}§c: players who have it lose it`);
  alertAdmins(`§e${player.name}§7 banned the item §f${typeId}`);
}

/** @param {Player} player @param {string} id */
function openUnbanItem(player, id) {
  menu(player, "Unban item?", `§7Unban §f${id}§7?\n§7Players will be able to have it again.`, [
    [
      "§aUnban",
      undefined,
      () => {
        if (unbanItem(id)) {
          tell(player, `§aUnbanned item §f${id}`);
          alertAdmins(`§e${player.name}§7 unbanned the item §f${id}`);
        }
        openItemBans(player);
      },
    ],
    [BACK, "textures/items/arrow", () => openItemBans(player)],
  ]);
}

// ── Chat: slow mode ──────────────────────────────────────────────────

/** @param {Player} player */
function openChat(player) {
  if (!BETA.chat) {
    return menu(player, "Chat", "§eSlow mode needs the beta build (Beta APIs): the normal build can't see chat messages.", [[BACK, "textures/items/arrow", () => openSettingsMenu(player)]]);
  }
  const slow = getSlowMode();
  const steps = SLOWMODE_STEPS.includes(slow) ? SLOWMODE_STEPS : [...SLOWMODE_STEPS, slow].sort((a, b) => a - b);
  const form = new ModalFormData()
    .title("Chat")
    .dropdown("Slow mode: how long players wait between messages (staff aren't limited). Spam is caught either way.", steps.map((s) => (s ? `${s} seconds` : "Off")), { defaultValueIndex: steps.indexOf(slow) });
  showForm(player, form, (res) => {
    const pick = steps[Number(res.formValues?.[0])];
    if (pick !== undefined && pick !== slow) {
      setSlowMode(pick);
      alertAdmins(`§e${player.name}§7 set slow mode to ${pick ? `§f${pick}s` : "§aOFF"}`);
    }
    openSettingsMenu(player);
  });
}

// ── Reports ──────────────────────────────────────────────────────────

/** @param {Player} player */
function openReportList(player) {
  const reports = openReports();
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = reports.slice(0, 50).map((r) => [`§c${r.target}§r\n§8by ${r.by} · ${formatMs(Date.now() - r.at)} ago`, undefined, () => openReport(player, r.id)]);
  if (reports.length) {
    buttons.push([
      "§cDismiss all",
      undefined,
      () => {
        const n = clearReports();
        alertAdmins(`§e${player.name}§7 dismissed all ${n} reports`);
        openReportList(player);
      },
    ]);
  }
  buttons.push([BACK, "textures/items/arrow", () => openSettingsMenu(player)]);
  menu(player, "Reports", reports.length ? `§7${reports.length} open report${reports.length === 1 ? "" : "s"}, newest first.\n§7Members report players with §f-report <player> <reason>§7.` : "§aNo open reports.\n§7Members report players with §f-report <player> <reason>§7.", buttons);
}

/** @param {Player} player @param {string} id */
function openReport(player, id) {
  const r = getReport(id);
  if (!r) {
    tell(player, "§eThat report was already dismissed");
    return openReportList(player);
  }
  const online = world.getPlayers().find((p) => p.id === r.targetId);
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = [];
  if (online) buttons.push([`View ${r.target}'s inventory`, "textures/blocks/chest_front", () => openInventoryFromUI(player, online.id, () => openReport(player, id))]);
  buttons.push(
    [
      "§aDismiss (handled)",
      undefined,
      () => {
        dismissReport(id);
        tell(player, `§aReport on §f${r.target}§a dismissed`);
        openReportList(player);
      },
    ],
    [BACK, "textures/items/arrow", () => openReportList(player)],
  );
  menu(
    player,
    `Report: ${r.target}`,
    [`§7Player: §f${r.target} ${online ? "§a(online)" : "§8(offline)"}`, `§7Reported by: §f${r.by}`, `§7When: §f${formatMs(Date.now() - r.at)} ago`, "", `§7Reason: §f${r.reason}`].join("\n"),
    buttons,
  );
}

// ── Roles ────────────────────────────────────────────────────────────

/** @param {Player} player */
function openRolesMenu(player) {
  const mine = permLevel(player);
  const me = roleOf(player);
  const counts = roleCounts();
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = [];
  if (mine >= 2) {
    buttons.push(["§2Give a role\n§8To a player below you", undefined, () => openGiveRole(player)]);
    buttons.push(["§2+ Make a custom role\n§8A chat rank like [VIP]", undefined, () => openCreateRole(player)]);
  }
  for (const r of customRoles()) {
    buttons.push([`${r.color}[${r.name}]§r\n§8${LEVEL_NAMES[r.level]} access · ${(counts[r.id] ?? []).length} online`, undefined, () => openCustomRole(player, r.id)]);
  }
  buttons.push([BACK, "textures/items/arrow", () => openSettingsMenu(player)]);
  const ladder = allRoles()
    .filter((r) => !r.custom)
    .map((r) => `${r.color}${r.name}§7: ${r.desc}`)
    .join("\n");
  menu(
    player,
    "Roles",
    `§7Your role: ${me.color}§l${me.name}§r\n\n${ladder}\n\n§7Custom roles show in chat (like ${"§6[VIP]"}§7) and give Member, Staff or Admin access.${mine >= 2 ? "" : "\n§8Only admins and above can change roles."}`,
    buttons,
  );
}

/** Roles this player may give. @param {Player} player */
function givableRoles(player) {
  const mine = permLevel(player);
  return allRoles().filter((r) => r.level < mine || (r.id === "owner" && mine === 4));
}

/** @param {Player} player @param {string} [onlyRole] */
function openGiveRole(player, onlyRole) {
  const targets = world.getPlayers().filter((p) => p.id !== player.id && permLevel(p) < permLevel(player));
  const roles = onlyRole ? allRoles().filter((r) => r.id === onlyRole) : givableRoles(player);
  if (!targets.length || !roles.length) {
    return menu(player, "Give a role", "§7Nobody online is below your role.", [[BACK, "textures/items/arrow", () => openRolesMenu(player)]]);
  }
  const form = new ModalFormData()
    .title("Give a role")
    .dropdown("Player", targets.map((p) => `${p.name} §8(${roleOf(p).name})`))
    .dropdown("Role", roles.map((r) => `${r.color}${r.name}`));
  showForm(player, form, (res) => {
    const target = targets[Number(res.formValues?.[0])];
    const role = roles[Number(res.formValues?.[1])];
    if (!target?.isValid || !role) return openRolesMenu(player);
    const why = whyNot(player, target, role);
    if (why) tell(player, `§c${why}`);
    else {
      setRole(target, role, player.name);
      tell(player, `§aGave §f${target.name}§a the role ${role.color}${role.name}`);
    }
    openRolesMenu(player);
  });
}

/** Access levels this player can put on a custom role (below their own, max Admin). @param {Player} player */
function accessChoices(player) {
  return [0, 1, 2].filter((l) => l < permLevel(player));
}

/** @param {Player} player */
function openCreateRole(player) {
  const levels = accessChoices(player);
  const form = new ModalFormData()
    .title("Make a custom role")
    .textField("Name (shown in chat, up to 16 letters)", "VIP")
    .dropdown("Colour", COLORS.map(([n, c]) => `${c}${n}`), { defaultValueIndex: 3 })
    .dropdown("Access", levels.map((l) => `${LEVEL_NAMES[l]}${l === 0 ? " (rank only)" : l === 1 ? " (moderation)" : " (everything)"}`));
  showForm(player, form, (res) => {
    const [name, colorI, levelI] = res.formValues ?? [];
    if (!String(name ?? "").trim()) return openRolesMenu(player);
    const out = createRole(player, String(name), COLORS[Number(colorI)]?.[1] ?? "§f", levels[Number(levelI)] ?? 0);
    tell(player, typeof out === "string" ? `§c${out}` : `§aMade the role ${out.color}[${out.name}]`);
    openRolesMenu(player);
  });
}

/** @param {Player} player @param {string} id */
function openCustomRole(player, id) {
  const r = customRoles().find((x) => x.id === id);
  if (!r) return openRolesMenu(player);
  const can = permLevel(player) > r.level && permLevel(player) >= 2;
  const who = roleCounts()[r.id] ?? [];
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = [];
  if (can) {
    buttons.push(
      ["§2Give it to a player", undefined, () => openGiveRole(player, r.id)],
      ["Change colour / access", undefined, () => openEditRole(player, r.id)],
      [
        "§cDelete this role",
        undefined,
        () => {
          const e = deleteRole(player, r.id);
          tell(player, e ? `§c${e}` : `§aDeleted the role §f[${r.name}]`);
          openRolesMenu(player);
        },
      ],
    );
  }
  buttons.push([BACK, "textures/items/arrow", () => openRolesMenu(player)]);
  menu(player, `Role: ${r.name}`, `${r.color}§l[${r.name}]§r\n§7Access: §f${LEVEL_NAMES[r.level]}\n§7Online with it: §f${who.join(", ") || "nobody"}${can ? "" : "\n\n§8You can only change roles with less access than yours."}`, buttons);
}

/** @param {Player} player @param {string} id */
function openEditRole(player, id) {
  const r = customRoles().find((x) => x.id === id);
  if (!r) return openRolesMenu(player);
  const levels = accessChoices(player);
  const form = new ModalFormData()
    .title(`Edit ${r.name}`)
    .dropdown("Colour", COLORS.map(([n, c]) => `${c}${n}`), { defaultValueIndex: Math.max(0, COLORS.findIndex(([, c]) => c === r.color)) })
    .dropdown("Access", levels.map((l) => LEVEL_NAMES[l]), { defaultValueIndex: Math.max(0, levels.indexOf(r.level)) });
  showForm(player, form, (res) => {
    const [colorI, levelI] = res.formValues ?? [];
    const e = editRole(player, id, { color: COLORS[Number(colorI)]?.[1], level: levels[Number(levelI)] });
    if (e) tell(player, `§c${e}`);
    openCustomRole(player, id);
  });
}

// ── Players ──────────────────────────────────────────────────────────

/** @param {Player} p */
const asOrigin = (p) => /** @type {import("@minecraft/server").CustomCommandOrigin} */ (/** @type {any} */ ({ sourceType: "Entity", sourceEntity: p, initiator: p }));

/** "Member · survival · 2 flags · muted · whitelisted (fly + gamemode)" @param {Player} p */
function statusLine(p) {
  const flags = Object.values(getViolations(p)).reduce((a, b) => a + b, 0);
  const wl = whitelistOf(p);
  return [
    roleOf(p).name,
    gameModeOf(p),
    flags >= 1 ? `§c${Math.floor(flags)} flag${Math.floor(flags) === 1 ? "" : "s"}§8` : "no flags",
    ...(getMute(p) ? ["§emuted§8"] : []),
    ...(isFrozen(p) ? ["§bfrozen§8"] : []),
    ...(jailOf(p) ? ["§5sky jail§8"] : []),
    ...(p.hasTag(WL_FLY) ? ["§bsurvival flying§8"] : []),
    ...(p.hasTag(WL_ORES) ? ["§6§lWHITELISTED FOR MINING ALERTS!§r§8"] : []),
    ...(suspectOf(p.id) ? ["§4§l⚠ X-RAY SUSPECT§r§8"] : []),
    ...(wl ? [`§6whitelisted (${wl === "full" ? "every check" : "fly + gamemode"})§8`] : []),
  ].join(" · ");
}

/** Everyone online, with their status. @param {Player} player */
function openPlayerList(player) {
  const all = world.getPlayers().sort((a, b) => a.name.localeCompare(b.name));
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = all.map((p) => [`${p.id === player.id ? "§2" : ""}${p.name}\n§8${statusLine(p)}`, headIcon(p.id), () => openPlayerPage(player, p.id)]);
  buttons.push([BACK, "textures/items/arrow", () => openSettingsMenu(player)]);
  menu(player, "Players", `§7${all.length} online. Tap a player for their options.`, buttons);
}

/** @param {string} id */
const online = (id) => world.getPlayers().find((p) => p.id === id);

/** One player's options. @param {Player} player @param {string} id */
export function openPlayerPage(player, id) {
  const t = online(id);
  if (!t) {
    tell(player, "§cThat player left");
    return openPlayerList(player);
  }
  const self = t.id === player.id;
  const punish = !self && canPunish(asOrigin(player), t);
  const adminOk = !whitelistBlocked(player, t);
  const muted = getMute(t);
  const frozen = isFrozen(t);
  const vls = Object.entries(getViolations(t)).filter(([, v]) => v >= 1).map(([k, v]) => `${k} ${Math.floor(v)}`);
  const wl = whitelistOf(t);
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = [
    ["View inventory", "textures/blocks/chest_front", () => openInventoryFromUI(player, id, () => openPlayerPage(player, id))],
    ["View ender chest", "textures/blocks/ender_chest_front", () => openEnderFromUI(player, id, () => openPlayerPage(player, id))],
    ["History\n§8Ores, flags, punishments", headIcon(id), () => openHistoryOf(player, id, () => openPlayerPage(player, id))],
  ];
  const did = actionsBy(t.name).length;
  if (permLevel(t) >= 1 || did) buttons.push([`Admin actions (${did})\n§8What ${t.name} did as ${roleOf(t).name}`, "textures/items/book_written", () => openAdminLog(player, t.name, () => openPlayerPage(player, id))]);
  if (punish) {
    buttons.push(
      ["§6Kick", "textures/items/iron_boots", () => openKickForm(player, id)],
      ["§cBan", "textures/blocks/barrier", () => openBanForm(player, id)],
    );
    if (MUTE_SUPPORTED) buttons.push(muted ? ["§aUnmute", "textures/blocks/noteblock", () => doUnmute(player, id)] : ["§eMute", "textures/blocks/noteblock", () => openMuteForm(player, id)]);
    buttons.push(frozen ? ["§aUnfreeze", "textures/items/blaze_powder", () => doFreeze(player, id, false)] : ["§bFreeze", "textures/blocks/ice", () => doFreeze(player, id, true)]);
    buttons.push(jailOf(t) ? ["§aBring back from sky jail", "textures/items/ender_pearl", () => doRelease(player, id)] : ["§5Sky jail\n§8Send to 0, 1000, 0", "textures/items/feather", () => openSkyJailForm(player, id)]);
  }
  if (vls.length) buttons.push(["Clear flags", "textures/items/bucket_milk", () => { const x = online(id); if (x) { clearViolations(x); tell(player, `§aCleared ${x.name}'s flags`); } openPlayerPage(player, id); }]);
  if (adminOk) {
    buttons.push(["Gamemode\n§8" + gameModeOf(t), "textures/blocks/grass_side_carried", () => openGamemode(player, id)]);
    buttons.push([`Survival flying\n§8${t.hasTag(WL_FLY) ? "§aon" : "off"}`, "textures/items/elytra", () => toggleSurvivalFly(player, id)]);
    if (!self) buttons.push([`Whitelist\n§8${wl ? (wl === "full" ? "every check" : "fly + gamemode") : "off"}`, "textures/items/book_enchanted", () => openWhitelist(player, id)]);
    if (!self) buttons.push([t.hasTag(WL_ORES) ? "§aMining alerts: whitelisted\n§8Tap to watch their mining again" : "Whitelist from mining alerts\n§8Stop Ore Alerts for this player", "textures/blocks/diamond_ore", () => {
      const x = adminTarget(player, id);
      if (x) setOreWhitelist(x, !x.hasTag(WL_ORES), player.name);
      openPlayerPage(player, id);
    }]);
    if (!self && suspectOf(t.id)) buttons.push(["§aRemove X-RAY SUSPECT mark\n§8After you've checked them", "textures/items/bucket_milk", () => removeSuspect(player, id, () => openPlayerPage(player, id))]);
    if (!self && spamMutesOf(t.id)) buttons.push(["§aReset spam mutes\n§8Next spam mute is short again", "textures/blocks/noteblock", () => doResetSpamMutes(player, id, () => openPlayerPage(player, id))]);
    if (!self) buttons.push(["§4Wipe ender chest", "textures/items/bucket_lava", () => openWipeConfirm(player, id)]);
  }
  buttons.push([BACK, "textures/items/arrow", () => openPlayerList(player)]);
  const body = [
    `§f§l${t.name}§r`,
    `§7Role: ${roleOf(t).color}${roleOf(t).name}`,
    `§7Gamemode: §f${gameModeOf(t)}`,
    `§7Flags: ${vls.length ? `§c${vls.join(", ")}` : "§anone"}`,
    `§7Muted: ${muted ? `§eyes§7 (${muted.expire ? formatMs(muted.expire - Date.now()) + " left" : "forever"})` : "§fno"}`,
    ...spamLine(t.id),
    `§7Frozen: ${frozen ? "§byes" : "§fno"}`,
    ...(jailOf(t) ? [`§7Sky jail: §5yes§7 (by ${jailOf(t)?.by}: ${jailOf(t)?.reason})`] : []),
    ...(t.hasTag(WL_ORES) ? ["§6§lWHITELISTED FOR MINING ALERTS!"] : []),
    ...((s) => (s ? [`§4§l⚠ X-RAY SUSPECT§r§c: ${s.amount} ${s.ore} in ${s.minutes} min (${formatMs(Date.now() - s.at)} ago)`] : []))(suspectOf(t.id)),
    `§7Whitelist: ${wl ? `§6${wl === "full" ? "every check" : "fly + gamemode"}${wl === "gm" ? " (until back to survival)" : ""}` : "§foff"}`,
    ...(!self && !punish ? ["", "§8They're staff or higher than you: you can't punish them."] : []),
  ].join("\n");
  menu(player, t.name, body, buttons);
}

const KICK_REASONS = ["Hacking", "Spamming", "Griefing", "Being rude", "Other (type below)"];
const BAN_LENGTHS = /** @type {[string, number | null][]} */ ([["1 hour", 3_600_000], ["1 day", 86_400_000], ["7 days", 604_800_000], ["30 days", 2_592_000_000], ["Forever", null]]);
const MUTE_LENGTHS = /** @type {[string, number][]} */ ([["5 minutes", 300_000], ["30 minutes", 1_800_000], ["1 hour", 3_600_000], ["1 day", 86_400_000]]);

/** Reason from a dropdown + an optional typed one. @param {any[]} v @param {number} i */
function reasonFrom(v, i) {
  const typed = String(v[i + 1] ?? "").replace(/§./g, "").trim().slice(0, 80);
  return typed || (KICK_REASONS[Number(v[i])] ?? "No reason").replace(" (type below)", "");
}

/** Target still there and still punishable? @param {Player} player @param {string} id */
function punishable(player, id) {
  const t = online(id);
  if (!t) tell(player, "§cThat player left");
  else if (!canPunish(asOrigin(player), t)) tell(player, "§cYou can't punish them");
  else return t;
  return undefined;
}

/** @param {Player} player @param {string} id */
function openKickForm(player, id) {
  const form = new ModalFormData().title("Kick").dropdown("Reason", KICK_REASONS).textField("Or type a reason", "");
  showForm(player, form, (res) => {
    const t = punishable(player, id);
    if (!t) return openPlayerList(player);
    const why = reasonFrom(res.formValues ?? [], 0);
    const name = t.name;
    addPunishment(t, "kick", player.name, why);
    kick(t, [`§cYou have been kicked by §f${player.name}`, `§7Reason: §f${why}`], () => tell(player, `§cCouldn't kick ${name} (the world host can't be kicked)`));
    alertStaff(`§e${player.name} §6kicked §e${name}§6. Reason: "${why}"`);
    console.warn(`[Rubedo] ${player.name} kicked ${name} (menu): ${why}`);
    system.runTimeout(() => player.isValid && openPlayerList(player), 2);
  });
}

/** @param {Player} player @param {string} id */
function openBanForm(player, id) {
  const form = new ModalFormData()
    .title("Ban")
    .dropdown("Reason", KICK_REASONS)
    .textField("Or type a reason", "")
    .dropdown("How long", BAN_LENGTHS.map(([n]) => n), { defaultValueIndex: 2 });
  showForm(player, form, (res) => {
    const t = punishable(player, id);
    if (!t) return openPlayerList(player);
    const v = res.formValues ?? [];
    const why = reasonFrom(v, 0);
    const ms = BAN_LENGTHS[Number(v[2])]?.[1] ?? null;
    const name = t.name;
    ban(t, ms, why, player.name);
    alertStaff(`§e${player.name} §cbanned §e${name}§c for ${formatMs(ms)}. Reason: "${why}"`);
    console.warn(`[Rubedo] ${player.name} banned ${name} (menu) for ${formatMs(ms)}: ${why}`);
    system.runTimeout(() => player.isValid && openPlayerList(player), 2);
  });
}

/** @param {Player} player @param {string} id */
function openMuteForm(player, id) {
  const form = new ModalFormData()
    .title("Mute")
    .dropdown("How long", MUTE_LENGTHS.map(([n]) => n))
    .textField("Reason", "Spamming");
  showForm(player, form, (res) => {
    const t = punishable(player, id);
    if (!t) return openPlayerList(player);
    const v = res.formValues ?? [];
    const ms = MUTE_LENGTHS[Number(v[0])]?.[1] ?? 300_000;
    const why = String(v[1] ?? "").replace(/§./g, "").trim().slice(0, 80) || "No reason";
    mute(t, ms, why, player.name);
    t.sendMessage(`§cYou have been muted by §f"${player.name}"§c for ${formatMs(ms)}. Reason: "${why}"`);
    alertStaff(`§e${player.name}§7 muted §e${t.name}§7 for ${formatMs(ms)}: ${why}`);
    openPlayerPage(player, id);
  });
}

/** @param {Player} player @param {string} id */
function doUnmute(player, id) {
  const t = punishable(player, id);
  if (!t) return openPlayerList(player);
  unmute(t.name);
  logAction(player.name, "unmute", t.name);
  alertStaff(`§e${player.name}§7 unmuted §e${t.name}`);
  openPlayerPage(player, id);
}

/** @param {Player} player @param {string} id */
function openSkyJailForm(player, id) {
  const form = new ModalFormData()
    .title("Sky jail")
    .dropdown("Reason", KICK_REASONS)
    .textField("Or type a reason", "");
  showForm(player, form, (res) => {
    const t = punishable(player, id);
    if (!t) return openPlayerList(player);
    skyJail(t, reasonFrom(res.formValues ?? [], 0), player.name);
    openPlayerPage(player, id);
  });
}

/** @param {Player} player @param {string} id */
function doRelease(player, id) {
  const t = punishable(player, id);
  if (!t) return openPlayerList(player);
  releaseSkyJail(t, player.name);
  openPlayerPage(player, id);
}

/** @param {Player} player @param {string} id @param {boolean} on */
function doFreeze(player, id, on) {
  const t = punishable(player, id);
  if (!t) return openPlayerList(player);
  if (on) {
    freeze(t, "Frozen by staff", player.name);
    t.sendMessage(`§cYou have been frozen by §f"${player.name}"`);
  } else {
    unfreeze(t);
    logAction(player.name, "unfreeze", t.name);
    t.sendMessage("§aYou can move again");
  }
  alertStaff(`§e${player.name}§7 ${on ? "froze" : "unfroze"} §e${t.name}`);
  openPlayerPage(player, id);
}

/** @param {Player} player @param {string} id */
function adminTarget(player, id) {
  const t = online(id);
  const why = t ? whitelistBlocked(player, t) : "That player left";
  if (why) {
    tell(player, `§c${why}`);
    return undefined;
  }
  return t;
}

const MODE_ICONS = {
  survival: "textures/blocks/grass_side_carried",
  creative: "textures/blocks/diamond_block",
  adventure: "textures/items/iron_sword",
  spectator: "textures/items/ender_eye",
};

/** Survival flying on/off: runs /ability (needs Education Edition on in the world). @param {Player} player @param {string} id */
function toggleSurvivalFly(player, id) {
  const t = adminTarget(player, id);
  if (!t) return openPlayerList(player);
  const res = setSurvivalFly(t, !t.hasTag(WL_FLY), player.name);
  tell(player, res.ok ? `§a${res.message}` : `§c${res.message}`);
  openPlayerPage(player, id);
}

/** @param {Player} player @param {string} id */
function openGamemode(player, id) {
  const t = adminTarget(player, id);
  if (!t) return openPlayerList(player);
  const auto = !whitelistOf(t) && t.id !== player.id;
  /** @type {[string, "survival" | "creative" | "adventure" | "spectator"][]} */
  const modes = [["Survival", "survival"], ["Creative", "creative"], ["Adventure", "adventure"], ["Spectator", "spectator"]];
  menu(
    player,
    `Gamemode: ${t.name}`,
    `§7Now: §f${gameModeOf(t)}\n\n§7Creative and spectator ${auto ? "whitelist them for §efly + gamemode§7 automatically, so the anti-cheat doesn't punish them. Setting them back to survival or adventure removes it." : "are allowed: they're staff or already whitelisted."}`,
    [
      ...modes.map(([label, mode]) => /** @type {[string, string | undefined, () => void]} */ ([`${label}${auto && (mode === "creative" || mode === "spectator") ? "\n§8+ auto whitelist" : ""}`, MODE_ICONS[mode], () => {
        const x = adminTarget(player, id);
        if (x) setGameModeFor(x, mode, player.name);
        openPlayerPage(player, id);
      }])),
      [BACK, "textures/items/arrow", () => openPlayerPage(player, id)],
    ],
  );
}

/** @param {Player} player @param {string} id */
function openWhitelist(player, id) {
  const t = adminTarget(player, id);
  if (!t) return openPlayerList(player);
  const wl = whitelistOf(t);
  /** @param {"auto" | "full" | "off"} kind */
  const set = (kind) => () => {
    const x = adminTarget(player, id);
    if (x) setWhitelist(x, kind, player.name);
    openPlayerPage(player, id);
  };
  menu(
    player,
    `Whitelist: ${t.name}`,
    [
      `§7Now: §f${wl ? (wl === "full" ? "every check" : wl === "gm" ? "fly + gamemode (until back to survival)" : "fly + gamemode") : "off"}`,
      "",
      "§eAuto§7: only the §ffly§7 and §fgamemode§7 checks skip them. Every other check still works.",
      "§cFull§7: §cevery§7 check skips them, so they could use hacked items, nuker or killaura without being stopped. Only for people you completely trust.",
      "",
      "§8A whitelist never gives staff powers. Admins are alerted every time.",
    ].join("\n"),
    [
      ["§eAuto\n§8fly + gamemode only", "textures/items/feather", set("auto")],
      ["§cFull\n§8every check (careful!)", "textures/items/totem", () => menu(player, "Full whitelist?", `§c§lEvery§r§c anti-cheat check will skip ${t.name}.§r\n§7Hacked items, nuker, killaura, reach, fly, speed and spam won't be stopped for them.\n\n§7Only do this for someone you completely trust.`, [["§c§lYes, whitelist every check", undefined, set("full")], ["Cancel", undefined, () => openWhitelist(player, id)]])],
      ["§aOff\n§8normal checks", "textures/blocks/barrier", set("off")],
      [BACK, "textures/items/arrow", () => openPlayerPage(player, id)],
    ],
  );
}

/** @param {Player} player @param {string} id */
function openWipeConfirm(player, id) {
  const t = adminTarget(player, id);
  if (!t) return openPlayerList(player);
  menu(player, "Wipe ender chest?", `§c§lThis deletes everything in ${t.name}'s ender chest.§r\n§7It can't be undone: the items are gone for good.\n\n§7Tip: view their ender chest first and take anything you want to keep.`, [
    [
      "§4§lYes, wipe it",
      "textures/items/bucket_lava",
      () => {
        const x = adminTarget(player, id);
        if (x) {
          const n = wipeEnderChest(x, player.name);
          tell(player, n < 0 ? "§cCouldn't read their ender chest" : `§aWiped ${x.name}'s ender chest (${n} stack${n === 1 ? "" : "s"})`);
        }
        openPlayerPage(player, id);
      },
    ],
    ["Cancel", undefined, () => openPlayerPage(player, id)],
  ]);
}

// ── Ore Alerts ───────────────────────────────────────────────────────

/** A picture for an ore ID. @param {string} id */
function oreIcon(id) {
  const n = id.replace(/^[^:]+:/, "").replace(/^deepslate_/, "");
  const map = /** @type {Record<string, string>} */ ({ ancient_debris: "ancient_debris_side", nether_quartz_ore: "quartz_ore" });
  const known = ["diamond_ore", "emerald_ore", "gold_ore", "iron_ore", "lapis_ore", "redstone_ore", "coal_ore", "copper_ore", "quartz_ore", "nether_gold_ore", "ancient_debris_side"];
  const tex = map[n] ?? n;
  return known.includes(tex) ? `textures/blocks/${tex}` : "textures/items/iron_pickaxe";
}

/** @param {Player} player */
function openOreAlerts(player) {
  const on = oreAlertsOn();
  const admin = isAdmin(player);
  const finds = oreHistory();
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = [];
  if (admin) {
    buttons.push(
      [on ? "§aOre alerts: ON\n§8Tap to turn off" : "§cOre alerts: OFF\n§8Tap to turn on", "textures/items/redstone_dust", () => {
        if (!isAdmin(player)) return;
        setOreAlerts(!on);
        logAction(player.name, `Ore Alerts ${!on ? "on" : "off"}`);
        alertStaff(`§e${player.name}§7 turned Ore Alerts ${!on ? "§aON" : "§cOFF"}`);
        openOreAlerts(player);
      }],
      [`Which ores\n§8${trackedOres().map(oreName).join(", ") || "none"}`, "textures/items/iron_pickaxe", () => openOreList(player)],
    );
    if (finds.length) buttons.push([`§cClear history (${finds.length})`, "textures/items/bucket_lava", () => menu(player, "Clear ore history?", `§7Delete all ${finds.length} ore finds from the history? This can't be undone.`, [
      ["§c§lYes, clear it", "textures/items/bucket_lava", () => { if (!isAdmin(player)) return; const n = clearOreHistory(); logAction(player.name, "cleared the ore history", "", `${n} finds`); alertStaff(`§e${player.name}§7 cleared the ore history (${n} finds)`); openOreAlerts(player); }],
      ["Cancel", "textures/items/arrow", () => openOreAlerts(player)],
    ])]);
  }
  for (const f of finds) {
    buttons.push([`§f${f.player}§7: ${f.count} ${oreName(f.ore)}${f.watch ? " §c(!)" : f.mild ? " §e(?)" : ""}\n§8${formatMs(Date.now() - f.at)} ago · ${f.x}, ${f.y}, ${f.z}`, oreIcon(f.ore), () => openOreFind(player, f)]);
  }
  buttons.push([BACK, "textures/items/arrow", () => openSettingsMenu(player)]);
  const body = [
    `§7Ore Alerts are ${on ? "§aON" : "§cOFF"}§7${on ? "" : " (off by default: nothing is tracked, warned or marked X-RAY SUSPECT until it's on)"}.`,
    "§7Staff get a message when someone mines a vein of a tracked ore. A whole vein is one alert. Nothing in the world is changed.",
    `§7History: the newest ${MAX_HISTORY} finds; the oldest is removed when a new one comes in.`,
    ...(admin ? [] : ["", "§8Only Admins and up can change these settings."]),
  ].join("\n");
  menu(player, "Ore Alerts", body, buttons);
}

/** A picture for a block ID (most blocks have one under textures/blocks) @param {string} id */
function blockIcon(id) {
  const n = id.replace("minecraft:", "");
  /** @type {Record<string, string>} */
  const special = {
    chest: "blocks/chest_front", trapped_chest: "blocks/chest_front", ender_chest: "blocks/ender_chest_front", barrel: "blocks/barrel_side",
    crafting_table: "blocks/crafting_table_front", furnace: "blocks/furnace_front_off", grass_block: "blocks/grass_side_carried", grass: "blocks/grass_side_carried",
    tnt: "blocks/tnt_side", bookshelf: "blocks/bookshelf", beacon: "blocks/beacon", obsidian: "blocks/obsidian", bedrock: "blocks/bedrock",
    dirt: "blocks/dirt", stone: "blocks/stone", sand: "blocks/sand", gravel: "blocks/gravel", glass: "blocks/glass", enchanting_table: "blocks/enchanting_table_top",
    anvil: "blocks/anvil_base", respawn_anchor: "blocks/respawn_anchor_side0", shulker_box: "blocks/shulker_top_undyed", hopper: "items/hopper", bed: "items/bed_red",
  };
  if (special[n]) return `textures/${special[n]}`;
  if (/_log$/.test(n)) return `textures/blocks/log_${n.replace(/_log$/, "")}`;
  if (/_planks$/.test(n)) return `textures/blocks/planks_${n.replace(/_planks$/, "")}`;
  if (/_wool$/.test(n)) return `textures/blocks/wool_colored_${n.replace(/_wool$/, "")}`;
  if (/_door$/.test(n)) return `textures/items/door_${n.replace(/_door$/, "")}`;
  return `textures/blocks/${n}`;
}

/**
 * Explode / break blocks for one exploding thing, in the world or a region.
 * @param {Player} player @param {string} key
 * @param {{title: string, get: (k: string) => {explode: boolean, breakBlocks: boolean, hurtMobs: boolean}, set: (k: string, field: "explode" | "breakBlocks" | "hurtMobs", v: boolean) => void, warn?: (k: string) => string, back: () => void, self: () => void}} scope
 */
function openExplosionSource(player, key, scope) {
  if (!isAdmin(player)) return openSettingsMenu(player);
  const [, name, mob] = /** @type {readonly [string, string, boolean, string]} */ (EXPLOSION_SOURCES.find((x) => x[0] === key));
  const r = scope.get(key);
  /** @param {"explode" | "breakBlocks" | "hurtMobs"} field @param {string} label */
  const flip = (field, label) => {
    if (!isAdmin(player)) return;
    const v = !scope.get(key)[field];
    scope.set(key, field, v);
    logAction(player.name, `${scope.title}: ${name} ${label} ${v ? "on" : "off"}`);
    scope.self();
  };
  const body = [
    `§f§l${name}§r §8(${mob ? "a hostile mob" : "not a mob: anyone can set it off"})`,
    `§7Explode §f${r.explode ? "§aon" : "§coff"}§7: off = nothing happens, ${mob ? "it disappears right before it would blow up" : "it just disappears"}.`,
    `§7Break blocks §f${r.breakBlocks ? "§aon" : "§coff"}§7: off = it still hurts and pushes players, but the ground stays.`,
    `§7Hurt mobs §f${r.hurtMobs ? "§aon" : "§coff"}§7: off = mobs aren't hurt by it (players still are). The Never hurt list is always safe.`,
    scope.warn?.(key) ?? "",
  ].join("\n");
  menu(player, `${name} · ${scope.title}`, body, [
    [`${r.explode ? "§aExplode: on" : "§cExplode: off"}\n§8Tap to turn ${r.explode ? "off" : "on"}`, "textures/blocks/tnt_side", () => flip("explode", "explode")],
    [`${r.breakBlocks ? "§aBreak blocks: on" : "§cBreak blocks: off"}\n§8Tap to turn ${r.breakBlocks ? "off" : "on"}`, "textures/blocks/stone", () => flip("breakBlocks", "break blocks")],
    [`${r.hurtMobs ? "§aHurt mobs: on" : "§cHurt mobs: off"}\n§8Tap to turn ${r.hurtMobs ? "off" : "on"}`, "textures/items/beef_raw", () => flip("hurtMobs", "hurt mobs")],
    [BACK, "textures/items/arrow", scope.back],
  ]);
}

/** @param {{explode: boolean, breakBlocks: boolean, hurtMobs: boolean}} r */
const ruleText = (r) => (!r.explode ? "§cdoesn't explode" : `${r.breakBlocks ? "§abreaks blocks" : "§eblocks safe"}§8 · ${r.hurtMobs ? "§ahurts mobs" : "§emobs safe"}`);

/** The world's Anti-Grief switches for the source pages */
const WORLD_SCOPE = (/** @type {Player} */ player) => ({
  title: "World",
  get: (/** @type {string} */ k) => ({ .../** @type {any} */ (ANTI_GRIEF.sources)[k] }),
  set: (/** @type {string} */ k, /** @type {"explode" | "breakBlocks" | "hurtMobs"} */ f, /** @type {boolean} */ v) => saveNerd({ [`antiGrief.${k}.${f}`]: v }),
  back: () => openAntiGrief(player),
  self: () => {},
});

/**
 * Anti-Grief [BETA]: what explosions may do in the world, block lists, fire,
 * and explosives for Admins only. Its own menu (Nerd Settings is big enough).
 * Admins and up. @param {Player} player
 */
function openAntiGrief(player) {
  if (!isAdmin(player)) return openSettingsMenu(player);
  const on = ANTI_GRIEF.enabled;
  /** @param {string} key @param {boolean} v @param {string} label */
  const flip = (key, v, label) => {
    if (!isAdmin(player)) return;
    saveNerd({ [`antiGrief.${key}`]: v });
    logAction(player.name, `Anti-Grief: ${label} ${v ? "on" : "off"}`);
    alertAdmins(`§e${player.name}§7 turned Anti-Grief${key === "enabled" ? "" : `: ${label}`} ${v ? "§aON" : "§cOFF"}`);
    openAntiGrief(player);
  };
  const dim = (/** @type {string} */ t) => (on ? t : `§8${t.replace(/§./g, "")}`);
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = [[on ? "§aAnti-Grief: ON\n§8Tap to turn off" : "§cAnti-Grief: OFF\n§8Tap to turn on", "textures/ui/rubedo_creeper", () => flip("enabled", !on, "Anti-Grief")]];
  for (const [k, name, , pic] of EXPLOSION_SOURCES) {
    const r = /** @type {any} */ (ANTI_GRIEF.sources)[k];
    const scope = { ...WORLD_SCOPE(player), self: () => openExplosionSource(player, k, scope) };
    buttons.push([dim(`${name}\n${ruleText(r)}`), pic, () => openExplosionSource(player, k, scope)]);
  }
  const never = blockList(ANTI_GRIEF.neverBreak), always = blockList(ANTI_GRIEF.alwaysBreak);
  buttons.push([dim(`Never destroyed (${never.size})\n§8Blocks explosions never break`), "textures/blocks/obsidian", () => openBlockList(player, "neverBreak")]);
  buttons.push([dim(`Can still be destroyed (${always.size})\n§8Even when breaking is off`), "textures/blocks/dirt", () => openBlockList(player, "alwaysBreak")]);
  buttons.push([dim(`Never hurt (${blockList(ANTI_GRIEF.neverHurt).size})\n§8Mobs explosions never hurt`), "textures/items/lead", () => openBlockList(player, "neverHurt")]);
  buttons.push([dim(`${ANTI_GRIEF.noFire ? "§a" : "§c"}Remove fire from explosions: ${ANTI_GRIEF.noFire ? "on" : "off"}\n§8Puts out what a blast sets on fire`), "textures/items/flint_and_steel", () => flip("noFire", !ANTI_GRIEF.noFire, "Remove fire from explosions")]);
  {
    const n = EXPLOSIVE_ITEMS.filter((id) => /** @type {any} */ (ANTI_GRIEF.explosiveItems)[id]).length;
    buttons.push([dim(`Explosive items: ${ANTI_GRIEF.adminExplosives ? `§a${n} Admins only` : "§coff"}\n§8Who can have TNT, end crystals…`), "textures/items/end_crystal", () => openExplosiveItems(player)]);
  }
  buttons.push([BACK, "textures/items/arrow", () => openSettingsMenu(player)]);
  const body = [
    `§7Anti-Grief §e[BETA]§7 is ${on ? "§aON" : "§cOFF"}§7${on ? "" : " (off by default: explosions are normal Minecraft until it's on)"}.`,
    "§7Tap an exploding thing to set what it may do in the world: §fExplode§7 (off: nothing happens, it just disappears) and §fBreak blocks§7 (off: it still hurts and pushes players, but the ground stays). Anyone can light TNT.",
    "§7Regions have their own switches (Regions → a region → Explosions). Inside a region its switches win, even over something blocked here.",
    "§fExplosive items:§7 pick which explosives only Admins and up can have. Only those are taken from Members and Staff; nothing else.",
  ].join("\n");
  menu(player, "Anti-Grief", body, buttons);
}

/** @param {Player} player @param {"neverBreak" | "alwaysBreak" | "neverHurt"} which */
function openBlockList(player, which) {
  const mobs = which === "neverHurt";
  if (!isAdmin(player)) return openSettingsMenu(player);
  const ids = [...blockList(ANTI_GRIEF[which])];
  const title = which === "neverBreak" ? "Never destroyed" : which === "neverHurt" ? "Never hurt" : "Can still be destroyed";
  /** @param {string[]} list */
  const save = (list) => saveNerd({ [`antiGrief.${which}`]: list.join(", ") });
  /** @param {string} raw */
  const add = (raw) => {
    const id = raw.trim().toLowerCase();
    if (!/^[a-z0-9_:.-]+$/.test(id)) {
      tell(player, `§c"${raw}" isn't a ${mobs ? "mob" : "block"} ID. Use letters, numbers and _ like §f${mobs ? "villager" : "chest"}`);
      return;
    }
    const full = id.includes(":") ? id : `minecraft:${id}`;
    if (!ids.includes(full)) save([...ids, full]);
    logAction(player.name, `Anti-Grief: added ${full} to ${title}`);
  };
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = [
    [`§2+ Add a ${mobs ? "mob" : "block"}\n§8Type its ID`, "textures/items/sign", () => {
      showForm(player, new ModalFormData().title(title).textField(mobs ? "Mob ID, like §fvillager§r, §fwolf§r or §fminecraft:horse" : "Block ID, like §fchest§r or §fminecraft:beacon", mobs ? "villager" : "chest"), (res) => {
        const t = String(res.formValues?.[0] ?? "").trim();
        if (t) add(t);
        openBlockList(player, which);
      });
    }],
    ...(mobs ? [] : [/** @type {[string, string | undefined, () => void]} */ (["§2+ Add the block in my hand", "textures/items/stick", () => {
      const held = player.getComponent("minecraft:inventory")?.container?.getItem(player.selectedSlotIndex);
      if (!held) tell(player, "§cYou're not holding anything");
      else add(held.typeId);
      openBlockList(player, which);
    }])]),
    ...ids.map((id) => /** @type {[string, string | undefined, () => void]} */ ([`${id.replace("minecraft:", "")}\n§8Tap to remove`, mobs ? "textures/items/spawn_egg" : blockIcon(id), () => {
      save(ids.filter((x) => x !== id));
      logAction(player.name, `Anti-Grief: removed ${id} from ${title}`);
      openBlockList(player, which);
    }])),
    [BACK, "textures/items/arrow", () => openAntiGrief(player)],
  ];
  const body = mobs
    ? "§7Explosions never hurt these mobs (in the world when Anti-Grief is on, and in regions). Good for villagers, pets, horses and iron golems. Players can't be added."
    : which === "neverBreak"
      ? "§7Explosions never break these blocks, even where breaking blocks is on (in the world and in regions)."
      : "§7Explosions can still break these blocks, even where breaking blocks is off (in the world and in regions). Blocks on the Never destroyed list stay safe.";
  menu(player, title, `${body}\n§7${ids.length} ${mobs ? "mob" : "block"}${ids.length === 1 ? "" : "s"}. Tap one to remove it.`, buttons);
}

const EXPLOSIVE_NAMES = /** @type {Record<string, string>} */ ({ "minecraft:tnt": "TNT", "minecraft:end_crystal": "End crystals", "minecraft:fire_charge": "Fire charges", "minecraft:respawn_anchor": "Respawn anchors", "minecraft:tnt_minecart": "TNT minecarts" });
const EXPLOSIVE_ICONS = /** @type {Record<string, string>} */ ({ "minecraft:tnt": "textures/blocks/tnt_side", "minecraft:end_crystal": "textures/items/end_crystal", "minecraft:fire_charge": "textures/items/fireball", "minecraft:respawn_anchor": "textures/blocks/respawn_anchor_side0", "minecraft:tnt_minecart": "textures/items/minecart_tnt" });

/**
 * The explosive items blacklist: which explosives only Admins and up can have.
 * Only these are ever taken from players. @param {Player} player
 */
function openExplosiveItems(player) {
  if (!isAdmin(player)) return openSettingsMenu(player);
  const on = ANTI_GRIEF.adminExplosives;
  /** @param {Record<string, any>} values @param {string} what */
  const save = (values, what) => {
    if (!isAdmin(player)) return;
    saveNerd(values);
    logAction(player.name, `Anti-Grief: ${what}`);
    openExplosiveItems(player);
  };
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = [[on ? "§aOnly Admins can have these: ON\n§8Tap to turn off" : "§cOnly Admins can have these: OFF\n§8Tap to turn on", "textures/items/end_crystal", () => save({ "antiGrief.adminExplosives": !on }, `Only Admins can have explosives ${!on ? "on" : "off"}`)]];
  for (const id of EXPLOSIVE_ITEMS) {
    const banned = !!(/** @type {any} */ (ANTI_GRIEF.explosiveItems)[id]);
    buttons.push([`${!on ? "§8" : banned ? "§c" : "§a"}${EXPLOSIVE_NAMES[id]}: ${banned ? "Admins only" : "everyone"}\n§8Tap to change`, EXPLOSIVE_ICONS[id], () => save({ [`antiGrief.item.${id}`]: !banned }, `${EXPLOSIVE_NAMES[id]} ${!banned ? "Admins only" : "for everyone"}`)]);
  }
  buttons.push([BACK, "textures/items/arrow", () => openAntiGrief(player)]);
  menu(player, "Explosive items", [
    `§7Explosives on this list are taken from Members and Staff, and they can't pick them up or place them. Admins and up keep theirs. ${ANTI_GRIEF.enabled ? "" : "§e(Anti-Grief is off, so nothing is taken yet.)"}`,
    "§7Only these explosives are ever taken: nothing else in their inventory.",
    "§7Regions follow this list (synced) and can allow some inside their border only: Regions → a region → Explosive items.",
  ].join("\n"), buttons);
}

/** A region's explosive items: synced with the world's list, some allowed there only @param {Player} player @param {string} key */
function openRegionExplosives(player, key) {
  if (!isAdmin(player)) return openSettingsMenu(player);
  const r = getRegion(key);
  if (!r) return openRegions(player);
  const ex = regionExplosives(r);
  /** @param {Parameters<typeof setRegionExplosives>[1]} change @param {string} what */
  const change = (change, what) => {
    const cur = getRegion(key);
    if (!cur || !isAdmin(player)) return openRegions(player);
    setRegionExplosives(cur, change);
    logAction(player.name, `region "${cur.name}": ${what}`);
    openRegionExplosives(player, key);
  };
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = [[`${ex.sync ? "§aSync with the world: on" : "§cSync with the world: off"}\n§8${ex.sync ? "The world's explosive list counts here" : "Everyone can have explosives here"}`, "textures/items/compass_item", () => change({ sync: !ex.sync }, `explosive items sync ${!ex.sync ? "on" : "off"}`)]];
  for (const id of EXPLOSIVE_ITEMS) {
    const worldBanned = ANTI_GRIEF.adminExplosives && !!(/** @type {any} */ (ANTI_GRIEF.explosiveItems)[id]);
    const allowedHere = ex.allowed.includes(id);
    const name = EXPLOSIVE_NAMES[id];
    if (!ex.sync) buttons.push([`§8${name}: everyone (sync off)`, EXPLOSIVE_ICONS[id], () => openRegionExplosives(player, key)]);
    else if (!worldBanned) buttons.push([`§a${name}: everyone\n§8Not on the world's list`, EXPLOSIVE_ICONS[id], () => openRegionExplosives(player, key)]);
    else buttons.push([allowedHere ? `§a${name}: allowed here\n§8Tap to make it Admins only again` : `§c${name}: Admins only (world)\n§8Tap to allow it here only`, EXPLOSIVE_ICONS[id], () => change(allowedHere ? { unallow: id } : { allow: id }, `${name} ${allowedHere ? "Admins only" : "allowed"} here`)]);
  }
  buttons.push([BACK, "textures/items/arrow", () => openRegion(player, key)]);
  menu(player, `Explosive items · ${r.name}`, [
    `§7Who can have explosives inside §f${r.name}§7. §fSync with the world§7 (on by default): the world's explosive list (Anti-Grief → Explosive items) counts here too.`,
    "§7Tap one to allow it for everyone inside this region only (a TNT arena). The world's list doesn't change.",
    "§7Leaving the region with it: only that explosive is taken, nothing else, and they aren't flagged.",
  ].join("\n"), buttons);
}

/** A region's own explosion switches (protected by default) @param {Player} player @param {string} key */
function openRegionExplosions(player, key) {
  if (!isAdmin(player)) return openSettingsMenu(player);
  const r = getRegion(key);
  if (!r) return openRegions(player);
  /** @param {string} k */
  const scopeFor = (k) => {
    const scope = {
      title: r.name,
      get: (/** @type {string} */ s) => {
        const cur = getRegion(key);
        return cur ? regionExplosionRule(cur, s) : { explode: false, breakBlocks: false, hurtMobs: false };
      },
      set: (/** @type {string} */ s, /** @type {"explode" | "breakBlocks" | "hurtMobs"} */ f, /** @type {boolean} */ v) => {
        const cur = getRegion(key);
        if (cur) setRegionExplosionRule(cur, s, f, v);
      },
      warn: (/** @type {string} */ s) => {
        const w = /** @type {any} */ (ANTI_GRIEF.sources)[s];
        const here = regionExplosionRule(getRegion(key) ?? r, s);
        if (!ANTI_GRIEF.enabled) return "";
        if (!w.explode && here.explode) return "§e⚠ Blocked in the world (Anti-Grief), but allowed in this region.";
        if (!w.breakBlocks && here.breakBlocks) return "§e⚠ Can't break blocks in the world (Anti-Grief), but can in this region.";
        return "";
      },
      back: () => openRegionExplosions(player, key),
      self: () => openExplosionSource(player, k, scopeFor(k)),
    };
    return scope;
  };
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = EXPLOSION_SOURCES.map(([k, name, , pic]) => {
    const rule = regionExplosionRule(r, k);
    const warn = scopeFor(k).warn(k) ? " §e⚠" : "";
    return /** @type {[string, string | undefined, () => void]} */ ([`${name}${warn}\n${ruleText(rule)}`, pic, () => openExplosionSource(player, k, scopeFor(k))]);
  });
  buttons.push([BACK, "textures/items/arrow", () => openRegion(player, key)]);
  menu(player, `Explosions · ${r.name}`, [
    `§7What each exploding thing may do inside §f${r.name}§7. Regions are protected by default: nothing explodes and no blocks break until you turn it on here.`,
    "§7These win over the world's Anti-Grief switches inside the border. §e⚠§7 = blocked in the world but allowed here.",
    "§7The lists (Never destroyed, Can still be destroyed, Never hurt) count here too.",
  ].join("\n"), buttons);
}

/** @param {Player} player @param {import("../moderation/ores.js").OreFind} f */
function openOreFind(player, f) {
  const online = world.getPlayers().find((p) => p.id === f.playerId);
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = [
    ["Teleport there\n§8Have a look yourself", "textures/items/ender_pearl", () => {
      try {
        noteTeleport(player);
        player.teleport({ x: f.x + 0.5, y: f.y + 1, z: f.z + 0.5 }, { dimension: world.getDimension(f.dim) });
      } catch {
        tell(player, "§cCouldn't teleport there");
      }
    }],
    ["Their history", headIcon(f.playerId), () => openHistoryOf(player, f.playerId, () => openOreFind(player, f))],
  ];
  if (online) buttons.push(["Their player page", "textures/ui/rubedo_earth", () => openPlayerPage(player, online.id)]);
  if (online && isAdmin(player) && !whitelistBlocked(player, online)) {
    buttons.push([online.hasTag(WL_ORES) ? "§aWhitelisted for mining alerts\n§8Tap to watch them again" : "Whitelist from mining alerts\n§8Legit miner? Stop their alerts", "textures/blocks/diamond_ore", () => {
      setOreWhitelist(online, !online.hasTag(WL_ORES), player.name);
      openOreFind(player, f);
    }]);
  }
  buttons.push([BACK, "textures/items/arrow", () => openOreAlerts(player)]);
  menu(player, `${f.player}: ${oreName(f.ore)}`, [
    `§7Player: §f${f.player} ${online ? "§a(online)" : "§8(offline)"}`,
    `§7Mined: §f${f.count} ${oreName(f.ore)}`,
    `§7Where: §f${f.x}, ${f.y}, ${f.z} §8(${f.dim.replace("minecraft:", "")})`,
    `§7When: §f${formatMs(Date.now() - f.at)} ago`,
    `§7${oreName(f.ore)} mined in the ${ORE_ALERTS.windowMinutes} minutes before: §f${f.recent}`,
    ...(f.watch ? [`§c§lKeep an eye on them!§r§c (${f.note ?? `over ${ORE_ALERTS.watchAmount}`})`] : f.mild ? [`§eMight want to check on them (${f.note})`] : []),
  ].join("\n"), buttons);
}

/** @param {Player} player */
function openOreList(player) {
  if (!isAdmin(player)) return openOreAlerts(player);
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = [["§2+ Add an ore\n§8Type it, like iron_ore", "textures/items/iron_pickaxe", () => {
    const form = new ModalFormData().title("Add an ore").textField("Block ID, like iron_ore or emerald_ore (not case sensitive). The deepslate version counts too.", "iron_ore");
    showForm(player, form, (res) => {
      const text = String(res.formValues?.[0] ?? "").trim();
      if (text) {
        const e = addOre(text);
        if (e) tell(player, `§c${e}`);
        else {
          logAction(player.name, `Ore Alerts: added ${oreName(text.toLowerCase())}`);
          alertAdmins(`§e${player.name}§7 added §f${oreName(text.toLowerCase())}§7 to Ore Alerts`);
        }
      }
      openOreList(player);
    });
  }]];
  for (const id of trackedOres()) {
    buttons.push([`${oreName(id)}\n§8Tap to remove`, oreIcon(id), () => {
      removeOre(id);
      logAction(player.name, `Ore Alerts: removed ${oreName(id)}`);
      alertAdmins(`§e${player.name}§7 removed §f${oreName(id)}§7 from Ore Alerts`);
      openOreList(player);
    }]);
  }
  buttons.push(["§6Reset to diamond + ancient debris", "textures/items/redstone_dust", () => { resetOres(); logAction(player.name, "Ore Alerts: reset ores"); openOreList(player); }]);
  buttons.push([BACK, "textures/items/arrow", () => openOreAlerts(player)]);
  menu(player, "Which ores", "§7Ores that trigger an alert. Tap one to remove it.", buttons);
}

/** "Spam mutes: 5 (next: 14m)" for a player page, or nothing. @param {string} id */
function spamLine(id) {
  const n = spamMutesOf(id);
  if (!n) return [];
  const next = spamMuteMinutes(n + 1);
  const keep = spamMutesSticky(id) ? " §c· stays until an Admin resets it" : "";
  return [`§7Spam mutes: §e${n}§7 (next: §f${next ? formatMs(next * 60000) : "forever"}§7)${keep}`];
}

/** Start a player at the first spam mute again (Admins and up), logged. @param {Player} player @param {string} id @param {() => void} back */
function doResetSpamMutes(player, id, back) {
  if (!isAdmin(player)) return back();
  const name = historyOf(id)?.name ?? "?";
  if (resetSpamMutes(id)) {
    logAction(player.name, "reset spam mutes", name);
    alertStaff(`§e${player.name}§7 reset §f${name}§7's spam mutes`);
    tell(player, `§aReset ${name}'s spam mutes: they start at the first one again`);
  }
  back();
}

/** Remove the X-RAY SUSPECT mark (Admins and up), logged. @param {Player} player @param {string} id @param {() => void} back */
function removeSuspect(player, id, back) {
  if (!isAdmin(player)) return back();
  const name = historyOf(id)?.name ?? "?";
  if (clearSuspect(id)) {
    logAction(player.name, "removed X-RAY SUSPECT mark", name);
    alertStaff(`§e${player.name}§7 removed the X-RAY SUSPECT mark from §f${name}`);
  }
  back();
}

// ── Regions (Admins and up) ──────────────────────────────────────────

/** The switches each region has, with a picture */
const REGION_SWITCHES = /** @type {[string, string, string, string][]} */ ([
  ["break", "Mining", "Breaking blocks", "textures/items/iron_pickaxe"],
  ["place", "Placing", "Placing blocks", "textures/blocks/brick"],
  ["doorsAndSwitches", "Doors & switches", "Doors, trapdoors, buttons, levers, gates", "textures/items/door_wood"],
  ["openContainers", "Containers", "Chests, barrels, furnaces, hoppers…", "textures/blocks/chest_front"],
  ["useBlocks", "Using blocks", "Crafting tables, anvils, beds, items on blocks…", "textures/blocks/crafting_table_front"],
  ["pvp", "PvP", "Players hurting players", "textures/items/diamond_sword"],
  ["enter", "Entering", "Coming in at all (off = pushed back out)", "textures/items/door_iron"],
]);

/**
 * Making a region: tap "+ Make a region", then crouch on one corner and crouch
 * on the opposite corner. player id -> {c1?, wasSneaking, until}
 * @type {Map<string, {c1?: {x: number, z: number, dim: string}, wasSneaking: boolean, until: number}>}
 */
const claiming = new Map();
const CLAIM_TICKS = 3 * 60 * 20; // gives up after 3 minutes

/** @param {Player} player */
function startClaim(player) {
  claiming.set(player.id, { wasSneaking: !!player.isSneaking, until: system.currentTick + CLAIM_TICKS });
  tell(player, "§a§lMaking a region: §r§fcrouch (sneak) on a block to set §ecorner 1§f, then crouch on the §eopposite corner§f. §8Open Regions to cancel.");
  try {
    player.onScreenDisplay.setActionBar("§eCrouch on a block to set corner 1");
  } catch {}
}

/** Both corners set: ask for a name and make it. @param {Player} player @param {{x: number, z: number, dim: string}} a @param {{x: number, z: number}} b */
function finishRegion(player, a, b) {
  const form = new ModalFormData().title("Name the region").textField(`From ${a.x}, ${a.z} to ${b.x}, ${b.z} (${Math.abs(b.x - a.x) + 1}×${Math.abs(b.z - a.z) + 1} blocks, full height)`, "Spawn", { defaultValue: "" });
  showForm(player, form, (res) => {
    if (!isAdmin(player)) return;
    const name = String(res.formValues?.[0] ?? "").replace(/§./g, "").trim().slice(0, 32) || `Region ${getAllRegions().length + 1}`;
    const r = createRegion({ x: a.x, z: a.z }, b, a.dim, name, player.name);
    logAction(player.name, `made region "${name}"`, "", `${regionSize(r)}`);
    alertAdmins(`§e${player.name}§7 made the region §f${name}§7 (${regionSize(r)})`);
    openRegion(player, r.key);
  });
}

// Watch for the crouch (the moment they start sneaking) while making a region
system.runInterval(() => {
  if (!claiming.size) return;
  for (const p of world.getPlayers()) {
    const c = claiming.get(p.id);
    if (!c) continue;
    if (system.currentTick > c.until || !isAdmin(p)) {
      claiming.delete(p.id);
      tell(p, "§7Making the region was cancelled (it took longer than 3 minutes).");
      continue;
    }
    const sneaking = !!p.isSneaking;
    const pressed = sneaking && !c.wasSneaking;
    c.wasSneaking = sneaking;
    if (!pressed) continue;
    const spot = { x: Math.floor(p.location.x), z: Math.floor(p.location.z) };
    if (!c.c1) {
      c.c1 = { ...spot, dim: p.dimension.id };
      tell(p, `§aCorner 1 set at §f${spot.x}, ${spot.z}§a. Now walk to the opposite corner and crouch there.`);
      try {
        p.onScreenDisplay.setActionBar(`§aCorner 1: ${spot.x}, ${spot.z} §7· §eCrouch on the opposite corner`);
        p.playSound("random.orb");
      } catch {}
      continue;
    }
    if (c.c1.dim !== p.dimension.id) {
      tell(p, "§cBoth corners must be in the same dimension. Crouch on a block in the same dimension as corner 1.");
      continue;
    }
    claiming.delete(p.id);
    try {
      p.onScreenDisplay.setActionBar(`§aCorner 2: ${spot.x}, ${spot.z} §7· §fname your region`);
      p.playSound("random.levelup");
    } catch {}
    finishRegion(p, c.c1, spot);
  }
}, 2);
world.afterEvents.playerLeave.subscribe(({ playerId }) => claiming.delete(playerId));

/** @param {import("../moderation/region.js").RegionData} r */
const regionSize = (r) => `${Math.abs(r.to.x - r.from.x) + 1}×${Math.abs(r.to.z - r.from.z) + 1}`;

/** @param {Player} player */
function openRegions(player) {
  if (!isAdmin(player)) return openSettingsMenu(player);
  const all = getAllRegions();
  const claim = claiming.get(player.id);
  const here = regionAt(player.location, player.dimension.id);
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = [];
  if (!claim) {
    buttons.push(["§2+ Make a region\n§8Then crouch on two corners", "textures/items/sign", () => {
      startClaim(player);
    }]);
  } else {
    buttons.push(["§cCancel making a region", "textures/blocks/barrier", () => {
      claiming.delete(player.id);
      tell(player, "§7Making the region was cancelled.");
      openRegions(player);
    }]);
  }
  if (here) buttons.push([`Region I'm standing in\n§8${here.name}`, "textures/items/map_filled", () => openRegion(player, here.key)]);
  for (const r of all) {
    const inside = playersIn(r).length;
    buttons.push([`${r.name}\n§8${regionSize(r)} · ${inside ? `§a${inside} inside§8` : "nobody inside"}${r.by ? ` · by ${r.by}` : ""}`, "textures/items/map_filled", () => openRegion(player, r.key)]);
  }
  buttons.push([BACK, "textures/items/arrow", () => openSettingsMenu(player)]);
  menu(
    player,
    "Regions",
    [
      "§7Protected areas (full height). Inside, members can only do what the region's switches allow. Staff and higher can always build.",
      claim ? `\n§eMaking a region: ${claim.c1 ? `corner 1 is at ${claim.c1.x}, ${claim.c1.z}. Crouch on the opposite corner.` : "crouch on a block to set corner 1."}` : "",
      all.length ? "" : "\n§8No regions yet.",
    ].join(""),
    buttons,
  );
}

/** @param {Player} player @param {string} key */
function openRegion(player, key) {
  if (!isAdmin(player)) return openSettingsMenu(player);
  const r = getRegion(key);
  if (!r) {
    tell(player, "§cThat region was deleted");
    return openRegions(player);
  }
  const closed = r.permissions.enter === false;
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = REGION_SWITCHES.map(([k, label, , pic]) => {
    const on = !!(/** @type {any} */ (r.permissions)[k]);
    if (closed && MEMBER_SWITCHES.includes(k)) {
      return /** @type {[string, string | undefined, () => void]} */ ([`§8${label}: blocked\n§8Because Entering is blocked`, pic, () => {
        tell(player, `§eEntering is blocked for ${r.name}, so members can't do anything there. Allow Entering first to change ${label}.`);
        openRegion(player, key);
      }]);
    }
    return /** @type {[string, string | undefined, () => void]} */ ([`${on ? "§a" : "§c"}${label}: ${on ? "allowed" : "blocked"}\n§8Tap to ${on ? "block" : "allow"}`, pic, () => {
      const cur = getRegion(key);
      if (!cur || !isAdmin(player)) return openRegions(player);
      setRegionPermission(cur, k, !on);
      logAction(player.name, `region "${cur.name}": ${label} ${!on ? "allowed" : "blocked"}`);
      openRegion(player, key);
    }]);
  });
  {
    const ex = regionExplosives(r);
    buttons.push([`Explosive items\n§8${ex.sync ? `Synced · ${ex.allowed.length} allowed here` : "Not synced: everyone"}`, "textures/items/end_crystal", () => openRegionExplosives(player, key)]);
  }
  buttons.push([`Explosions\n§8${EXPLOSION_SOURCES.filter(([k]) => regionExplosionRule(r, k).explode).length}/${EXPLOSION_SOURCES.length} can explode here`, "textures/blocks/tnt_side", () => openRegionExplosions(player, key)]);
  // PvP combat control for this region (a PvP arena can be Relaxed)
  const pvpNames = { normal: "§eNormal", relaxed: "§bRelaxed" };
  const nextPvp = /** @type {const} */ ({ none: "normal", normal: "relaxed", relaxed: undefined });
  buttons.push([`PvP combat control: ${r.pvpMode ? pvpNames[r.pvpMode] : "§7Nerd Settings"}\n§8Tap to change (Nerd Settings → Normal → Relaxed)`, "textures/items/iron_sword", () => {
    const cur = getRegion(key);
    if (!cur || !isAdmin(player)) return openRegions(player);
    const to = nextPvp[cur.pvpMode ?? "none"];
    setRegionPvpMode(cur, to);
    logAction(player.name, `region "${cur.name}": PvP combat control ${to ?? "uses Nerd Settings"}`);
    openRegion(player, key);
  }]);
  buttons.push(["Teleport there\n§8To the middle of the region", "textures/items/ender_pearl", () => {
    try {
      const mx = (r.from.x + r.to.x) / 2 + 0.5, mz = (r.from.z + r.to.z) / 2 + 0.5;
      const dim = world.getDimension(r.dimension);
      const top = dim.getTopmostBlock?.({ x: mx, z: mz });
      noteTeleport(player);
      player.teleport({ x: mx, y: (top?.location.y ?? 100) + 1, z: mz }, { dimension: dim });
    } catch {
      tell(player, "§cCouldn't teleport there (is that area loaded?)");
    }
  }]);
  buttons.push(["§4Delete this region", "textures/blocks/barrier", () => menu(player, "Delete region?", `§7Delete §f${r.name}§7? The area won't be protected anymore.`, [
    ["§c§lYes, delete it", "textures/blocks/barrier", () => {
      if (!isAdmin(player)) return;
      deleteRegion(key);
      logAction(player.name, `deleted region "${r.name}"`);
      alertAdmins(`§e${player.name}§7 deleted the region §f${r.name}`);
      openRegions(player);
    }],
    ["Cancel", "textures/items/arrow", () => openRegion(player, key)],
  ])]);
  buttons.push([BACK, "textures/items/arrow", () => openRegions(player)]);
  const body = [
    `§f§l${r.name}§r`,
    `§7From §f${r.from.x}, ${r.from.z}§7 to §f${r.to.x}, ${r.to.z}§7 (${regionSize(r)} blocks, full height) §8${r.dimension.replace("minecraft:", "")}`,
    `§7Made by: §f${r.by || "unknown (older region)"}${r.date ? ` §8(${formatMs(Date.now() - r.date)} ago)` : ""}`,
    `§7Inside now: ${((ps) => (ps.length ? `§a${ps.map((p) => p.name).join(", ")}` : "§8nobody"))(playersIn(r))}`,
    "§8These switches are for this region only. PvP combat control here overrides Nerd Settings (a PvP arena can be Relaxed).",
    "",
    "§7What members may do inside. Tap a switch to change it:",
    ...(closed ? ["§c§lEntering is blocked:§r§c members can't come in, so everything they'd do there is blocked too."] : []),
    ...REGION_SWITCHES.map(([k, label, desc]) => `${(k === "explosions" || k === "enter" ? (/** @type {any} */ (r.permissions))[k] : allowed(r, k)) ? "§a✔" : "§c✘"} §f${label}§8: ${desc}`),
  ].join("\n");
  menu(player, `Region: ${r.name}`, body, buttons);
}

// ── Operators (Admins and up) ────────────────────────────────────────

/** The crown, or a pig wearing it for Techno fans (Nerd Settings → General). */
const crownIcon = () => (LIVE.technoFan ? "textures/ui/rubedo_crown_pig" : "textures/ui/rubedo_crown");

/**
 * Who's an operator, and the two operator switches (also in Nerd Settings →
 * General). Staff can look; Admins and up can flip the switches.
 * @param {Player} player
 */
function openOperators(player) {
  if (!isStaff(player)) return openSettingsMenu(player);
  const canFlip = isAdmin(player);
  const ops = world.getPlayers().filter((p) => isOperator(p));
  const line = (/** @type {Player} */ p) => {
    const r = roleOf(p);
    return `§8• §f${p.name}§7 (${r.color}${r.name}§7)${permLevel(p) < 1 ? (LIVE.deopMembers ? " §c→ loses operator" : " §e(Member!)") : ""}`;
  };
  const body = [
    "§7Game operators can §f/give§7, §f/gamemode§7, §f/tp§7 and §f/kill§7, and the anti-cheat skips them, so only §fStaff and higher§7 should be operators.",
    "",
    `§7Operators online: ${ops.length ? "" : "§fnone"}`,
    ...ops.map(line),
    "",
    "§8Removals are saved in the Admin Log. The same switches are in Nerd Settings → General.",
    ...(canFlip ? [] : ["§8Only Admins and up can change these."]),
  ].join("\n");
  /** @param {string} key @param {string} what */
  const flip = (key, what) => {
    if (!isAdmin(player)) {
      tell(player, "§cOnly Admins and up can change this");
      return openOperators(player);
    }
    const on = !LIVE[/** @type {"deopMembers" | "checkOperators"} */ (key.split(".")[1])];
    saveNerd({ [key]: on });
    logAction(player.name, `Operators: ${what} ${on ? "on" : "off"}`);
    alertStaff(`§e${player.name}§7 turned ${on ? "§aon" : "§coff"}§7: ${what}`);
    openOperators(player);
  };
  menu(player, "Operators", body, [
    [`Take operator away from Members: ${LIVE.deopMembers ? "§aON" : "§cOFF"}\n§8Only Staff and higher may be operators`, crownIcon(), () => flip("general.deopMembers", "take operator away from Members")],
    [`Anti-cheat checks operators: ${LIVE.alertsToEveryone ? "§e⚠ ON (Beta testing)" : LIVE.checkOperators ? "§aON" : "§cOFF"}\n§8${LIVE.alertsToEveryone ? "Turn off Beta testing to change this" : "Operators with the Member role"}`, "textures/items/iron_sword", () => {
      if (LIVE.alertsToEveryone) {
        tell(player, "§e⚠ This is on while Beta testing is on: you can't turn it off unless you turn off Beta testing (Nerd Settings → General)");
        return openOperators(player);
      }
      flip("general.checkOperators", "anti-cheat checks operators");
    }],
    [BACK, "textures/items/arrow", () => openSettingsMenu(player)],
  ]);
}

// ── Self-check ───────────────────────────────────────────────────────

/** Rubedo checks itself (Staff and up). @param {Player} player */
function openSelfCheck(player) {
  if (!isStaff(player)) return openSettingsMenu(player);
  const checks = runChecks();
  menu(player, "Self-check", [`${summary(checks)}`, "", ...reportLines(checks)].join("\n"), [
    ["Run again", "textures/items/spyglass", () => openSelfCheck(player)],
    [BACK, "textures/items/arrow", () => openSettingsMenu(player)],
  ]);
}

// ── Admin Log ────────────────────────────────────────────────────────

/**
 * The Admin Log: everything staff did, newest first. With a name, only what
 * that person did. Staff and up can read it; only the Owner can clear it.
 * @param {Player} player @param {string} [only] @param {() => void} [back]
 */
function openAdminLog(player, only, back) {
  const goBack = back ?? (() => openSettingsMenu(player));
  const all = only ? actionsBy(only) : adminLog();
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = [];
  if (!only && permLevel(player) >= 4 && all.length) {
    buttons.push([`§cClear the Admin Log (${all.length})\n§8Owner only`, "textures/items/bucket_lava", () => menu(player, "Clear the Admin Log?", "§7Delete every entry? Staff won't be able to see what happened before now. This can't be undone.", [
      ["§c§lYes, clear it", "textures/items/bucket_lava", () => {
        if (permLevel(player) < 4) return;
        const n = clearAdminLog();
        logAction(player.name, "cleared the Admin Log", "", `${n} entries`);
        alertStaff(`§e${player.name}§7 cleared the Admin Log (${n} entries)`);
        openAdminLog(player);
      }],
      ["Cancel", "textures/items/arrow", () => openAdminLog(player)],
    ])]);
  }
  for (const e of all.slice(0, 100)) {
    buttons.push([`§e${e.by}§7 ${e.action}${e.target ? ` §f${e.target}` : ""}\n§8${formatMs(Date.now() - e.at)} ago${e.detail ? ` · ${e.detail}` : ""}`, undefined, () => openLogEntry(player, e, () => openAdminLog(player, only, back), only)]);
  }
  buttons.push([BACK, "textures/items/arrow", goBack]);
  const body = only
    ? `§7What §f${only}§7 did${(() => { const p = world.getPlayers().find((x) => x.name === only); return p ? ` as ${roleOf(p).color}${roleOf(p).name}§7` : ""; })()}, newest first (${all.length}).`
    : `§7Everything staff did, newest first: bans, kicks, mutes, freezes, sky jail, whitelists, survival flying, gamemode changes, ender chest wipes, roles, lockdown, Auto Mod and Nerd Settings.\n§7Keeps the newest ${MAX_LOG}. ${permLevel(player) >= 4 ? "§7Only you (the Owner) can clear it." : "§8Only the Owner can clear it."}${all.length ? "" : "\n\n§aNothing yet."}`;
  menu(player, only ? `Admin actions: ${only}` : "Admin Log", body, buttons);
}

/**
 * One Admin Log entry. "Everything X did" is only shown in the full log: when the
 * list is already X's actions, it would just be the same as « Back.
 * @param {Player} player @param {import("../core/adminlog.js").LogEntry} e @param {() => void} back @param {string} [only]
 */
function openLogEntry(player, e, back, only) {
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = [];
  if (!only || only.toLowerCase() !== e.by.toLowerCase()) buttons.push([`Everything ${e.by} did`, "textures/items/book_written", () => openAdminLog(player, e.by, () => openLogEntry(player, e, back, only))]);
  const target = e.target && world.getPlayers().find((p) => p.name === e.target);
  if (target) buttons.push([`${e.target}'s page`, headIcon(target.id), () => openPlayerPage(player, target.id)]);
  buttons.push([BACK, "textures/items/arrow", back]);
  menu(player, "Admin Log", [`§7Who: §e${e.by}`, `§7Did: §f${e.action}`, ...(e.target ? [`§7To: §f${e.target}`] : []), ...(e.detail ? [`§7Details: §f${e.detail}`] : []), `§7When: §f${formatMs(Date.now() - e.at)} ago`].join("\n"), buttons);
}

// ── Player History ───────────────────────────────────────────────────

/** "online now" / "2h ago" @param {import("../moderation/history.js").HistoryRecord} r */
function seen(r) {
  return world.getPlayers().some((p) => p.id === r.id) ? "§aonline now" : `${formatMs(Date.now() - r.last)} ago`;
}
/** @param {Record<string, number>} m */
const total = (m) => Object.values(m ?? {}).reduce((a, b) => a + b, 0);

/** @param {Player} player */
function openHistoryList(player) {
  const all = allHistory();
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = [];
  if (isAdmin(player) && all.length) {
    buttons.push([`§cClear all player history (${all.length})`, "textures/items/bucket_lava", () => menu(player, "Clear all player history?", "§7Forget the history of every player (joins, ores, flags, punishments)? Bans, roles and reports aren't touched. This can't be undone.", [
      ["§c§lYes, clear everything", "textures/items/bucket_lava", () => { if (!isAdmin(player)) return; const n = clearAllHistory(); logAction(player.name, "cleared ALL player history", "", `${n} players`); alertStaff(`§e${player.name}§7 cleared the history of ${n} players`); openHistoryList(player); }],
      ["Cancel", "textures/items/arrow", () => openHistoryList(player)],
    ])]);
  }
  for (const r of all.slice(0, 100)) {
    buttons.push([`${r.suspect ? "§4⚠ " : ""}${r.name}\n§8${seen(r)}§8 · ${total(r.ores)} ores · ${r.punishments.length} punishments`, headIcon(r.id), () => openHistoryOf(player, r.id, () => openHistoryList(player))]);
  }
  buttons.push([BACK, "textures/items/arrow", () => openSettingsMenu(player)]);
  menu(player, "Player History", `§7${all.length} player${all.length === 1 ? "" : "s"}, most recently seen first.${all.length > 100 ? " §8(showing the newest 100)" : ""}`, buttons);
}

/** @param {Player} player @param {string} id @param {() => void} back */
function openHistoryOf(player, id, back) {
  flushHistory();
  const r = historyOf(id);
  if (!r) {
    tell(player, "§7No history for that player yet");
    return back();
  }
  const online = world.getPlayers().find((p) => p.id === id);
  const role = online ? roleOf(online) : undefined;
  const ores = Object.entries(r.ores ?? {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} ${k}`);
  const flags = Object.entries(r.flags ?? {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`);
  const reports = reportsList().filter((x) => x.targetId === id).length;
  const body = [
    `§f§l${r.name}§r${role ? ` §8(${role.color}${role.name}§8)` : ""}`,
    online ? "§aOnline now" : `§7Last seen: §f${formatMs(Date.now() - r.last)} ago`,
    `§7First joined: §f${formatMs(Date.now() - r.first)} ago §8· §7Joins: §f${r.joins}`,
    `§7Ores mined: §f${ores.join(", ") || "none"}`,
    `§7Flags: ${flags.length ? `§c${flags.join(", ")}` : "§anone"}`,
    `§7Reports against them: §f${reports}`,
    ...spamLine(id),
    ...(r.suspect ? [`§4§l⚠ X-RAY SUSPECT§r§c: ${r.suspect.amount} ${r.suspect.ore} in ${r.suspect.minutes} min (${formatMs(Date.now() - r.suspect.at)} ago)`] : []),
    "",
    `§7Punishments${r.punishments.length ? ` (last ${r.punishments.length})` : ""}:`,
    ...(r.punishments.length ? r.punishments.map((p) => `§8• §f${p.type}§7 by ${p.by}${p.reason ? `: ${p.reason}` : ""} §8(${formatMs(Date.now() - p.at)} ago)`) : ["§anone"]),
  ].join("\n");
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = [];
  if (isAdmin(player)) {
    buttons.push(["§cClear this player's history", "textures/items/bucket_lava", () => menu(player, "Clear history?", `§7Forget ${r.name}'s history? Bans and roles aren't touched.`, [
      ["§c§lYes, clear it", "textures/items/bucket_lava", () => { if (!isAdmin(player)) return; clearHistoryOf(id); logAction(player.name, "cleared player history", r.name); alertStaff(`§e${player.name}§7 cleared §f${r.name}§7's history`); back(); }],
      ["Cancel", "textures/items/arrow", () => openHistoryOf(player, id, back)],
    ])]);
  }
  if (spamMutesOf(id) && isAdmin(player)) buttons.push(["§aReset spam mutes\n§8Next spam mute is short again", "textures/blocks/noteblock", () => doResetSpamMutes(player, id, () => openHistoryOf(player, id, back))]);
  if (r.suspect && isAdmin(player)) buttons.push(["§aRemove X-RAY SUSPECT mark\n§8After you've checked them", "textures/items/bucket_milk", () => removeSuspect(player, id, () => openHistoryOf(player, id, back))]);
  if (online) buttons.push(["Their player page", "textures/ui/rubedo_earth", () => openPlayerPage(player, id)]);
  const did = actionsBy(r.name).length;
  if (did) buttons.push([`Admin actions (${did})\n§8What ${r.name} did${online ? ` as ${roleOf(online).name}` : ""}`, "textures/items/book_written", () => openAdminLog(player, r.name, () => openHistoryOf(player, id, back))]);
  buttons.push([BACK, "textures/items/arrow", back]);
  menu(player, `History: ${r.name}`, body, buttons);
}

// ── Nerd Settings (Owner and Co-Owners) ──────────────────────────────

/** @param {Player} player */
const isNerd = (player) => permLevel(player) >= 3;

/** @param {Player} player */
function openNerd(player) {
  if (!isNerd(player)) return openSettingsMenu(player);
  /** @type {[string, string | undefined, () => void][]} */
  const buttons = NERD_PAGES.map(([id, title, desc]) => [`${title}\n§8${desc}`, undefined, () => openNerdPage(player, id)]);
  buttons.push(["§cReset ALL Nerd Settings", undefined, () => menu(player, "Reset everything?", "§cEvery Nerd Setting goes back to its default from config.js.§r\n§7(Auto Mod switches, roles and banned items aren't touched.)", [
    ["§c§lYes, reset everything", undefined, () => { if (!isNerd(player)) return; resetNerd(); logAction(player.name, "reset ALL Nerd Settings"); alertAdmins(`§e${player.name}§7 reset all Nerd Settings to defaults`); openNerd(player); }],
    ["Cancel", undefined, () => openNerd(player)],
  ])]);
  buttons.push([BACK, "textures/items/arrow", () => openSettingsMenu(player)]);
  menu(player, "Nerd Settings", "§7For the nerds: change every number and message.\n§7Each setting shows its default. Changes apply right away and are saved in the world.\n§8Only the Owner and Co-Owners can open this.", buttons);
}

/** @param {any} v */
const showVal = (v) => (typeof v === "boolean" ? (v ? "on" : "off") : String(v).replace(/§/g, "&"));

/** @param {Player} player @param {string} page */
function openNerdPage(player, page) {
  if (!isNerd(player)) return openSettingsMenu(player);
  const title = NERD_PAGES.find(([id]) => id === page)?.[1] ?? "Nerd Settings";
  const list = settingsOn(page);
  const form = new ModalFormData().title(title);
  for (const s of list) {
    const locked = s.lockedOn?.();
    const cur = locked ? true : currentValue(s);
    const note = locked ?? s.note?.() ?? "";
    const label = `${s.label}${note ? `\n${note}§r` : ""} §8(default ${showVal(defaultValue(s))})${s.hint ? `\n§7${s.hint}` : ""}`;
    if (s.kind === "bool") form.toggle(label, { defaultValue: !!cur });
    else if (s.kind === "choice") form.dropdown(label, s.choices ?? [], { defaultValueIndex: Math.max(0, (s.choices ?? []).indexOf(cur)) });
    else if (s.kind === "int" && (s.max ?? 0) - (s.min ?? 0) <= 300) form.slider(label, s.min ?? 0, s.max ?? 100, { valueStep: 1, defaultValue: Number(cur) });
    else form.textField(s.kind === "text" ? `${label}\n§7Colours: &c red, &e yellow, &a green, &l bold...` : label, showVal(defaultValue(s)), { defaultValue: showVal(cur) });
  }
  form.toggle("§6Reset this page to defaults", { defaultValue: false });
  showForm(player, form, (res) => {
    if (!isNerd(player)) return;
    const v = res.formValues ?? [];
    if (v[list.length] === true) {
      resetNerd(page);
      alertAdmins(`§e${player.name}§7 reset Nerd Settings → ${title} to defaults`);
      logAction(player.name, `reset Nerd Settings → ${title}`);
      return openNerd(player);
    }
    /** @type {Record<string, any>} */
    const values = {};
    const errors = [];
    list.forEach((s, i) => {
      if (s.lockedOn?.()) return; // shown as on, can't be changed right now
      const r = parseValue(s, v[i]);
      if (r.error) errors.push(r.error);
      else values[s.key] = r.value;
    });
    const changed = saveNerd(values);
    for (const e of errors) tell(player, `§c${e} §7(not changed)`);
    if (changed.length) {
      tell(player, `§aSaved: §f${changed.join("§7, §f")}`);
      alertAdmins(`§e${player.name}§7 changed Nerd Settings → ${title}: §f${changed.join("§7, §f")}`);
      logAction(player.name, `Nerd Settings → ${title}`, "", changed.join(", "));
      console.warn(`[Rubedo] ${player.name} changed Nerd Settings: ${changed.join(", ").replace(/§./g, "")}`);
    }
    openNerd(player);
  });
}

// ── Admin only ───────────────────────────────────────────────────────

/** @param {Player} player */
function openLockdown(player) {
  if (!isAdmin(player)) return openSettingsMenu(player);
  const state = lockdownState();
  const body = state.on
    ? `§c§lLOCKDOWN IS ON\n§r§7Turned on by §f${state.by ?? "?"}§7${state.since ? ` ${formatMs(Date.now() - state.since)} ago` : ""}.\n§7Only Rubedo admins and operators can join.`
    : "§7Lockdown (panic mode) kicks everyone except Rubedo admins and operators, and keeps them out until you turn it off.";
  menu(player, "Lockdown", body, [
    [
      state.on ? "§aTurn lockdown OFF" : "§cTurn lockdown ON\n§8Kicks everyone but admins",
      state.on ? undefined : "textures/blocks/tnt_side",
      () => {
        const kicked = setLockdown(!state.on, player.name);
        tell(player, state.on ? "§aLockdown off: players can join again" : `§cLockdown on: kicked ${kicked} player${kicked === 1 ? "" : "s"}`);
        openSettingsMenu(player);
      },
    ],
    [BACK, "textures/items/arrow", () => openSettingsMenu(player)],
  ]);
}

/** @param {Player} player */
function openAppeal(player) {
  if (!isAdmin(player)) return openSettingsMenu(player);
  const form = new ModalFormData().title("Appeal Link").textField("Where banned players can appeal (your Discord or website). Leave empty to use the one in config.js.", "https://discord.gg/...", { defaultValue: getAppealLink() });
  showForm(player, form, (res) => {
    const before = getAppealLink();
    const now = setAppealLink(String(res.formValues?.[0] ?? ""));
    if (now !== before) {
      tell(player, `§aAppeal link: §b${now}`);
      alertAdmins(`§e${player.name}§7 changed the appeal link to §b${now}`);
    }
    openSettingsMenu(player);
  });
}
