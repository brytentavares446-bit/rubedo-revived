import { world } from "@minecraft/server";
import { kick, moduleOn, moduleConfig, alertCheck } from "../core/utils.js";
import { ban } from "../moderation/ban.js";
import { toMs } from "../core/time.js";
import { LIVE } from "../config.js";

/**
 * Minecraft Bedrock Anti NameSpoof
 * @license MIT
 * @author Smell of curry (original), Rubedo Revived
 * --------------------------------------------------------------------------
 * Catches players whose gamertag is invalid by Xbox rules, uses the Toolbox
 * spoof name, or duplicates someone already online. The punishment is set
 * in Rubedo Settings → Auto Mod (default: kick). A duplicate name is only
 * ever kicked: banning it would also ban the real player with that name.
 * --------------------------------------------------------------------------
 */

// Original regex by Smell of curry (https://regexr.com/6msor), with the "-" in
// the character class escaped: unescaped, ")-_" was a range that let ';', '<',
// '=', '@', '[', '\\' and more through. Also allowed: names starting with a
// number, 2 letter names, and accents written as a separate mark (Hindi,
// Thai and other scripts), so real gamertags aren't kicked.
const VALID_GAMERTAG = /^[\p{L}\p{N}][\p{L}\p{M}\p{N}\s#'()\-_]{0,20}[\p{L}\p{M}\p{N})]$/u;
const TOOLBOX_NAME = "§c§k§m§A§r§cToolbox Gamer§k§mA§r";

world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (!initialSpawn || !moduleOn("nameSpoof")) return;
  const gamertag = player.name;
  /** @param {string} why @param {boolean} [kickOnly] */
  const fail = (why, kickOnly = false) => {
    const cfg = moduleConfig("nameSpoof");
    // Auto Mod punishments off: only an alert (a duplicate name is still kicked:
    // it protects the real player)
    const action = !LIVE.autoPunish && !kickOnly ? "none" : kickOnly && cfg.action === "ban" ? "kick" : cfg.action ?? "kick";
    console.warn(`[Rubedo] Name spoof: '${gamertag}' (${why}), action ${action}`);
    if (action === "ban") {
      ban(player, toMs(cfg.banMinutes, "minutes"), `Hacking: nameSpoof (${why})`);
      alertCheck(`§c${gamertag} was banned for nameSpoof §7(${why})`);
    } else if (action === "kick") {
      kick(player, ["§cYou have been kicked!", `§aReason: §f'${gamertag}' is Invalid`, "§fThis Server requires you to have a valid gamertag!"]);
      alertCheck(`§c${gamertag} was kicked for nameSpoof §7(${why})`);
    } else alertCheck(`§e${gamertag}§7 failed §cnameSpoof§7 (${why}) §8(${LIVE.autoPunish ? "no punishment set" : "Auto Mod punishments are off"})`);
  };
  if (gamertag === TOOLBOX_NAME) return fail("Toolbox spoof name");
  if (!VALID_GAMERTAG.test(gamertag)) return fail("invalid gamertag");
  if (world.getPlayers({ name: gamertag }).length > 1) return fail("name already online", true);
});
