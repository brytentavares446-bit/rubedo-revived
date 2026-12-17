/*
|--------------------------------------------------------------------------
| Rubedo Revived
|--------------------------------------------------------------------------
| Original Rubedo anti-cheat (c) 2022 Smell of curry, MIT License.
| Revived for modern Minecraft Bedrock. Uses beta APIs when they're
| available (chat commands, mutes, cancellable hits/damage/placing...),
| and falls back to stable behaviour for any that aren't.
*/
import { VERSION } from "./config.js";
import { betaSummary } from "./core/beta.js";

// Moderation (ban must load first: it registers the automatic punishment handler)
import "./moderation/ban.js";
import "./moderation/mute.js";
import "./moderation/freeze.js";
import "./moderation/region.js";
import "./moderation/staff.js";
import "./moderation/lockdown.js";
import "./moderation/skyjail.js";
import "./moderation/history.js";
import "./moderation/ores.js";
import "./moderation/opguard.js";
import "./moderation/antibot.js";
import "./core/setup.js";

// Anti-cheat modules (original Rubedo autoload list + new ones)
import "./modules/cbe.js";
import "./modules/crasher.js";
import "./modules/movement.js";
import "./modules/gamemode.js";
import "./modules/nameSpoof.js";
import "./modules/nuker.js";
import "./modules/place.js";
import "./modules/cheststeal.js";
import "./modules/reach.js";
import "./modules/combat.js";
import "./modules/vehicle.js";
import "./moderation/antigrief.js";

// Detect a second Rubedo pack in the same world
import "./core/instance.js";

// Chest GUI (player heads -> inventories)
import "./gui/chestgui.js";

// Commands: /rubedo:* slash commands + "-" chat commands
import "./commands.js";
import "./chat.js";

console.warn(`[Rubedo] Rubedo Revived v${VERSION} loaded (${betaSummary()})`);
