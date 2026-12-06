import { world } from "@minecraft/server";
import { kick, moduleOn } from "../core/utils.js";

/**
 * Minecraft Bedrock Anti NameSpoof
 * @license MIT
 * @author Smell of curry (original), Rubedo Revived
 * --------------------------------------------------------------------------
 * Kicks players whose gamertag is invalid by Xbox rules, uses the Toolbox
 * spoof name, or duplicates someone already online.
 * --------------------------------------------------------------------------
 */

// Original regex by Smell of curry (https://regexr.com/6msor), with the "-" in
// the character class escaped: unescaped, ")-_" was a range that let ';', '<',
// '=', '@', '[', '\\' and more through.
const VALID_GAMERTAG = /^([\p{L}])([\p{L}\d\s#'()\-_]{1,20})([\p{L}\d)])$/u;
const TOOLBOX_NAME = "§c§k§m§A§r§cToolbox Gamer§k§mA§r";

world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (!initialSpawn || !moduleOn("nameSpoof")) return;
  const gamertag = player.name;
  const fail = () => {
    console.warn(`[Rubedo] Kicking invalid gamertag '${gamertag}'`);
    kick(player, ["§cYou have been kicked!", `§aReason: §f'${gamertag}' is Invalid`, "§fThis Server requires you to have a valid gamertag!"]);
  };
  if (gamertag === TOOLBOX_NAME) return fail();
  if (!VALID_GAMERTAG.test(gamertag)) return fail();
  if (world.getPlayers({ name: gamertag }).length > 1) return fail();
});
