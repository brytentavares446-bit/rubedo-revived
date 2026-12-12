import { world, system } from "@minecraft/server";
import { ActionFormData, ModalFormData, FormCancelationReason } from "@minecraft/server-ui";
import { PREFIX, VERSION, MODULES } from "../config.js";
import { isStaff, isAdmin, moduleOn, alertAdmins, moduleConfig, setModuleAction, PUNISHABLE, CHAT_MODULES } from "../core/utils.js";
import { db_settings } from "../core/db.js";
import { BETA } from "../core/beta.js";
import { formatMs } from "../core/time.js";
import { getSlowMode, setSlowMode, SLOWMODE_STEPS } from "../moderation/spam.js";
import { banItem, unbanItem, allBans, liftedBans, resetItemBans, normalizeId } from "../core/itembans.js";
import { openReports, getReport, dismissReport, clearReports } from "../moderation/report.js";
import { isLockdown, lockdownState, setLockdown } from "../moderation/lockdown.js";
import { getAppealLink, setAppealLink } from "../moderation/ban.js";
import { MODULE_INFO, openGui, openInventory } from "./chestgui.js";
import { allRoles, roleOf, whyNot, setRole, createRole, editRole, deleteRole, roleCounts, COLORS, LEVEL_NAMES } from "../moderation/roles.js";
import { permLevel, customRoles } from "../core/utils.js";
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
    [`Roles\n§8You: ${roleOf(player).name}`, "textures/items/name_tag", () => openRolesMenu(player)],
  ];
  if (admin) {
    buttons.push(
      [`${lock ? "§c" : ""}Lockdown\n§8${lock ? "ON: only admins can join" : "off"}`, "textures/blocks/tnt_side", () => openLockdown(player)],
      ["Appeal Link\n§8Shown on the ban screen", "textures/items/sign", () => openAppeal(player)],
    );
  }
  buttons.push(["Chest GUI\n§8Inventories, quick ban...", "textures/items/diamond", () => openGui(player)]);
  menu(
    player,
    TITLE,
    `§4§lRubedo §r§7v${VERSION}\n§7Hi §f${player.name}§7 (${roleOf(player).color}${roleOf(player).name}§7)\n§7The chest GUI also opens with the §bRubedo GUI§7 diamond (-gui get).`,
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
  /** @type {{name: string, kind: "on" | "punish"}[]} */
  const fields = [];
  for (const n of names) {
    const info = /** @type {any} */ (MODULE_INFO)[n];
    const needsBeta = CHAT_MODULES.includes(n) && !BETA.chat;
    form.toggle(`§l${info?.name ?? n}${needsBeta ? " §r§e(beta build)" : ""}`, { defaultValue: moduleOn(/** @type {any} */ (n)) });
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
  buttons.push([BACK, undefined, () => openSettingsMenu(player)]);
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
    return menu(player, "Give a role", "§7Nobody online is below your role.", [[BACK, undefined, () => openRolesMenu(player)]]);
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
  buttons.push([BACK, undefined, () => openRolesMenu(player)]);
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
