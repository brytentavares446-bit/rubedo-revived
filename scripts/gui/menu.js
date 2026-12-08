import { world, system } from "@minecraft/server";
import { ActionFormData, ModalFormData, FormCancelationReason } from "@minecraft/server-ui";
import { PREFIX, VERSION, MODULES } from "../config.js";
import { isStaff, isAdmin, moduleOn, alertAdmins } from "../core/utils.js";
import { db_settings } from "../core/db.js";
import { BETA } from "../core/beta.js";
import { formatMs } from "../core/time.js";
import { getSlowMode, setSlowMode, SLOWMODE_STEPS } from "../moderation/spam.js";
import { banItem, unbanItem, allBans, liftedBans, resetItemBans, normalizeId } from "../core/itembans.js";
import { openReports, getReport, dismissReport, clearReports } from "../moderation/report.js";
import { isLockdown, lockdownState, setLockdown } from "../moderation/lockdown.js";
import { getAppealLink, setAppealLink } from "../moderation/ban.js";
import { MODULE_INFO, actionLevel, openGui, openInventory } from "./chestgui.js";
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
        }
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
  ];
  if (admin) {
    buttons.push(
      [`${lock ? "§c" : ""}Lockdown\n§8${lock ? "ON: only admins can join" : "off"}`, "textures/blocks/tnt_side", () => openLockdown(player)],
      ["Appeal Link\n§8Shown on the ban screen", "textures/items/name_tag", () => openAppeal(player)],
    );
  }
  buttons.push(["Chest GUI\n§8Inventories, quick ban...", "textures/items/diamond", () => openGui(player)]);
  menu(
    player,
    TITLE,
    `§4§lRubedo §r§7v${VERSION}\n§7Hi §f${player.name}§7 (${admin ? "§cadmin" : "§bstaff"}§7)\n§7The chest GUI also opens with the §bRubedo GUI§7 diamond (-gui get).`,
    buttons,
  );
}

// ── Auto Mod: turn checks on and off ─────────────────────────────────

const PUNISH = { none: "§7no punishment", chat: "§emute", kick: "§ckick", ban: "§4ban" };

/** @param {Player} player */
function openAutoMod(player) {
  const names = Object.keys(MODULES);
  const form = new ModalFormData().title("Auto Mod");
  for (const n of names) {
    const info = /** @type {any} */ (MODULE_INFO)[n];
    const needsBeta = (n === "chatFilter" || n === "spam") && !BETA.chat;
    form.toggle(`${info?.name ?? n} §8(${PUNISH[actionLevel(n)]}§8)${needsBeta ? " §e(beta build)" : ""}`, { defaultValue: moduleOn(/** @type {any} */ (n)) });
  }
  form.toggle("§6Reset every check to its default", { defaultValue: false });
  showForm(player, form, (res) => {
    const values = res.formValues ?? [];
    if (values[names.length] === true) {
      for (const n of names) db_settings.delete(`module.${n}`);
      alertAdmins(`§e${player.name}§7 reset all anti-cheat checks to their defaults`);
      console.warn(`[Rubedo] ${player.name} reset all modules to defaults`);
      return openSettingsMenu(player);
    }
    const changed = [];
    names.forEach((n, i) => {
      const want = values[i];
      if (typeof want !== "boolean" || want === moduleOn(/** @type {any} */ (n))) return;
      db_settings.set(`module.${n}`, want);
      changed.push(`${/** @type {any} */ (MODULE_INFO)[n]?.name ?? n} ${want ? "§aON" : "§cOFF"}`);
    });
    if (changed.length) {
      alertAdmins(`§e${player.name}§7 turned ${changed.join("§7, ")}`);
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
  buttons.push([BACK, undefined, () => openSettingsMenu(player)]);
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
    [BACK, undefined, () => openItemBans(player)],
  ]);
}

// ── Chat: slow mode ──────────────────────────────────────────────────

/** @param {Player} player */
function openChat(player) {
  if (!BETA.chat) {
    return menu(player, "Chat", "§eSlow mode needs the beta build (Beta APIs): the normal build can't see chat messages.", [[BACK, undefined, () => openSettingsMenu(player)]]);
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
  buttons.push([BACK, undefined, () => openSettingsMenu(player)]);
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
  if (online) buttons.push([`View ${r.target}'s inventory`, "textures/blocks/chest_front", () => openInventory(player, online.id)]);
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
    [BACK, undefined, () => openReportList(player)],
  );
  menu(
    player,
    `Report: ${r.target}`,
    [`§7Player: §f${r.target} ${online ? "§a(online)" : "§8(offline)"}`, `§7Reported by: §f${r.by}`, `§7When: §f${formatMs(Date.now() - r.at)} ago`, "", `§7Reason: §f${r.reason}`].join("\n"),
    buttons,
  );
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
    [BACK, undefined, () => openSettingsMenu(player)],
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
