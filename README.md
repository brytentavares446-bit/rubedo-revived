# Rubedo Revived

**Rubedo**, the anti-cheat by **Smell of curry** (MIT, 2022), brought back for modern
Minecraft Bedrock, made to protect **Worlds, Realms and Servers**. The last release (v1.1.3-beta) targeted Minecraft 1.19.21 and the
long-removed `mojang-minecraft` beta API, so it no longer loads on current versions.

Rubedo Revived keeps Rubedo's modules, the chest GUI (player heads → inventories), `-` chat commands, mutes, ban
screen, regions and moderation tools, plus the Smelly API extras it shipped with
(`-ping`, `-database`, `-itemdb`, watchdog protection).

**Credits:** idea, design and testing by **Talking Ben3117**. Code made with help from
**Claude (AI)**. Based on **Rubedo** by **Smell of curry** (MIT).

## 🎬 Watch the video

What's new in v2.15.0: **https://youtu.be/qEVdtuGdrKQ**

[![Rubedo Revived v2.15.0](https://img.youtube.com/vi/qEVdtuGdrKQ/hqdefault.jpg)](https://youtu.be/qEVdtuGdrKQ)

The first showcase: **https://youtu.be/kO-U4VojqsQ**

## 💬 Discord: suggestions and bug reports

Join the Discord: **https://discord.gg/XXj2pdAUfh**

* Suggest new features and vote on what comes next (see [Suggestions](#-suggestions))
* Report bugs (see [Reporting a bug](#-reporting-a-bug))
* Get help setting up Rubedo on your World, Realm or Server
* 🧪 **Become a beta tester:** try new versions early, get the **Beta Tester** role and
  your name in the credits. Ask in the Discord!

### 💡 Suggestions

* Search the suggestions channel first: if someone already had the idea, react 👍 to it instead.
* One idea per post, so it's easy to talk about and vote on.
* Write **what** you want (a check, setting, menu, command…), **why** (what problem it
  solves on your server), **who** uses it (Members, Staff, Admins, Owner), **where** it
  should go (Rubedo Settings, Nerd Settings, a command…) and whether it should be **on or
  off by default**. Screenshots and examples help a lot.
* Example: *"Spam mutes should get longer each time (1m, 2m, 3m…) so repeat spammers
  learn. Admins should be able to reset it. Settings in Nerd Settings."* (now in v2.15.0)

### 🐞 Reporting a bug

**Before testing**

1. Use the **newest** Rubedo version, and only **one** Rubedo pack in the world (the self-check warns if there are two).
2. Use the **Beta** build with **Beta APIs** on, so every check works.
3. **No other** anti-cheat or movement add-ons in the world.
4. **On a server:** `correct-player-movement=false` (so the hack isn't hidden by Minecraft's own correction) and `content-log-console-output-enabled=true` (so Rubedo's lines are in the log) in `server.properties`. A single-player world doesn't need this.
5. Turn on **Beta testing** (Rubedo Settings → Nerd Settings → General): you see every alert with the exact place and time.
6. Test as a **Member**: run `/function rubedo/deop` and check with `/rubedo:role`. Staff and higher are never checked. If you're in creative or spectator, it puts you in survival first, so the gamemode check doesn't ban you.
7. Wait **30 seconds** after joining: new players aren't checked right away (join grace).

**What to send**

* What you did, and what happened: caught when it shouldn't be (a false positive), or a hack that wasn't caught.
* The alerts: a screenshot or the log lines, with the place and time.
* How often it happened, like *"caught 2 out of 9 times"*.
* Your device (Windows, Linux, phone, console), and the hack client and setting if a hack wasn't caught.
* Your Minecraft and Rubedo version (the self-check line shows both).

**When you're done:** turn **Beta testing** off and run `/function rubedo/op` again.

## 👥 Roles at a glance

From weakest to strongest. You can only punish or change players **below** you.

| Role | Who it's for | What they can do |
|---|---|---|
| **Member** | Everyone (the default) | Play, `-report` players, see roles. The anti-cheat checks them |
| **Staff** | Moderators | Kick, ban, mute, freeze and sky jail **Members**; view inventories; get alerts and the self-check; read Ore Alerts, Player History and the Admin Log. Can't give roles, change gamemodes, whitelist or change settings |
| **Admin** | Trusted helpers who run the server | Everything Staff can, plus: give the Staff role, gamemode, whitelist, survival flying, wipe ender chests, Regions, Lockdown, clear histories |
| **Co-Owner** | Your right hand | Everything an Admin can, plus: give the Admin role and use **Nerd Settings** |
| **Owner** | You. There's only one | Everything, and the only one who can clear the Admin Log or hand over ownership |

* **Game operators** (`/op`, or Aternos → Players → Operators) are **not** a Rubedo role.
  An operator can `/give`, `/gamemode` and `/kill`, and the anti-cheat skips operators,
  so **only Staff and higher may be operators**: once there's an Owner, Rubedo takes
  operator away from anyone whose role is **Member** (on by default). Give someone a
  role like Staff first if they should stay an operator. Both are switches in
  **Rubedo Settings → Operators** (Staff can look, Admins and up can switch; it also lists who's an operator)
  and in Nerd Settings → General: *"Take operator away from Members"* (on) and
  *"The anti-cheat checks game operators with the Member role"* (off). Every removal is
  saved in the **Admin Log** (as done by "Rubedo").
* **Custom roles** like `[VIP]` or `[Builder]` are chat ranks with Member, Staff or
  Admin access. A custom role with Member access only adds the tag in chat.
* The first player to run `/function rubedo/op` (Step 2) becomes the **Owner**.
  See [Roles](#roles) for the details.

## What's new

* **v2.16.0:** **Rubber-band [BETA]** (new check under Movement checks, on, **alert
  only**): on servers, Minecraft pulls a player back when their movement doesn't add up
  (its own movement correction), and movement hacks get pulled back over and over. Being
  pulled back 1.5+ blocks to a spot they just left **10 times in 30 seconds** is an alert
  (*"failed rubberBand [BETA] (pulled back 10 times in 30s (movement hack?))"*). Lag can do
  it too, so it doesn't kick by default (Rubedo Settings → Auto Mod can change that). Ender
  pearls, teleports, knockback, slime, water, respawning and riding don't count. The
  distance, count and seconds are in Nerd Settings → Check sensitivity.
  **B-hop and V-hop [BETA]** (new part of Speed, on): in the air Minecraft always slows
  you down a little each tick and only lets you steer a bit, and a jump always slows down
  going up and speeds up gradually coming down. **B-hop** keeps full speed in the air (or
  hops in circles with no slowdown): 3 jumps like that in 5 seconds is flagged
  (*"bhop: no air slowdown in 3 jumps in 5s"*). **V-hop** goes up and then straight back
  down: 3 in 5 seconds is flagged. Both set you back like Speed. Real bunny hopping, hits,
  explosions, slime, Speed potions, water, ladders, elytras, riding, hitting your head on a
  ceiling and lag are fine. Turn it off in Nerd Settings → General; the numbers are in
  Check sensitivity.
  **Punishments switch** (top of Rubedo Settings → **Auto Mod**, the chest GUI's
  **Anti-Cheat Settings** page under Utility tools, and Nerd Settings → General, on by default): turn it off and the anti-cheat **only alerts**: nobody is
  kicked, banned or muted automatically. Flags, setbacks and blocked hacks still happen,
  and staff can still punish by hand. Handy while testing or setting up.
  **Out of beta:** tested in game and fixed up, these lost their **[BETA]** label:
  **Phase**, **Jesus**, **Vehicle**, **Fast Break**, **GhostHand** and **Velocity**
  (Combat), **through walls** (Nuker) and **ElytraFly** (Fly). Still **[BETA]** until
  they're tested more: **Chest Stealer**, **Rubber-band**, **B-hop and V-hop** (Speed), **scaffold** (Placing), **long
  teleports** and **NoFall** (Fly), **enchanted food** (Illegal Items) and **Anti-Grief**.
  **Bug fixes in v2.16.0:**
  * **NoFall** false flags (it also gives back the damage, so some could kill you):
    * killed in mid-air, or teleported, set back or sent through a portal while falling:
      the fall counted from where it started, so respawning or arriving was a huge fall
    * `/gamerule falldamage false`: no fall hurts, so every big fall was flagged
    * a **mace** smash attack (the hit takes the fall damage away)
    * knocked back on the way down (a hit, an explosion)
    * falling through **cobwebs**, berry bushes or powder snow (the fall starts over there)
    * landing on a **waterlogged** block, or riding down on a **happy ghast's** back
    * and one the other way: landing on **bedrock** counted as a soft landing (like a
      bed), so NoFall hacks got away with it there
  * **Lag in mid-air:** a game that froze for half a second in the middle of a jump (like
    a phone loading chunks) was *"hovering"*. Not moving at all now has to go on for 3
    seconds; hovering while moving is still caught after 12 ticks. Same for elytras.
  * **ElytraFly:** a shulker's levitation, a TNT launcher or a hit while gliding was
    flagged.
  * **Happy ghasts:** standing on one's back was *ground spoof* (and going up with it
    *"rose"*), and flying one was *EntityFly*. Mounts from add-ons that fly aren't checked
    for flying either.
  * **Vehicle:** passengers were checked as if they were steering (only the rider in
    front is now), horses and pigs on **ice** were *too fast*, and pigs, striders and camels
    had limits that were too low.
  * **Velocity:** lag (not moving, then everything arriving at once) counted as no
    knockback. A hit they didn't move after now waits a second for that catch-up.
    Hits that can't hurt them (Resistance V or more, like a safe spawn or shop, or 0
    damage) don't knock back either, so they don't count any more. And Velocity has its own
    **on/off switch** now (Nerd Settings → General); the rest of Combat stays on.
  * **GhostHand:** a mob pushed half into a wall couldn't be hit.
  * **Scaffold:** towering up with **scaffolding** (it goes on top wherever you look) was
    flagged, and so could fast real turns while bridging: only the tick right before and
    right after a placement counts now.
  * **Chest Stealer:** crafting next to an open chest, and one stack landing in two
    inventory slots, counted as taking stacks. Only what the chest really lost counts now
    (a whole chest taken at once is still caught).
  * **Phase** and **Speed:** being pulled back by the server counted as walking through a
    wall or as speed.
  * Joining a world whose Rubedo data was new (nobody is Owner yet) with your old **Owner**
    tag said *"Ownership was handed over while you were away"* and made you Co-Owner.
    That only happens now when someone else really is Owner.
  * **Lunge spears**: every jab with a Lunge spear throws the player forward, which was
    flagged as *speed*. It's skipped like a wind charge now (for 1.5 seconds after the jab).
    Spears without Lunge don't count.
  * **Server freezes** (a clear-lag command, the server "running slowly"): everyone's movement
    arrived in one tick after the freeze, which was flagged as *blink* and *speed* for several
    players at once. The tick after a freeze is skipped now.
  * **Command block jails** that teleport a player to the same spot **every tick** held
    them still in the air, which was flagged as *"hovering without moving"*. Add
    `tag @p add rubedo:tp` before the `tp` (same as for long teleports): while it's held
    there, it isn't hovering. The tag comes off once they're back on the ground.
  * **Refilling mines** (a command block putting the stone back): the stone came back right
    where a player was mining and standing, which was flagged as *Phase* (walked through
    stone) over and over. Stone that comes back where a block was mined in the last 5
    minutes doesn't count now; walking through stone nobody mined still does.
  * **Teleported into a wall** (a command block jail inside stone): the teleport in counted
    as *Phase* (walked through stone), Rubedo pulled them out, the command block put them
    back, and it flagged again and again. Ending up inside a block isn't walking through it
    now: only coming out the other side is (walking around inside it is still noclip).
  * **Fast mining on a generator** (a netherite pickaxe with a Haste event, the block coming
    straight back): a block every tick is about 50 ms apart, which *Nuker* flagged as
    under 70 ms, and 20 blocks a second went over its limit of 10. Nuker now only flags
    blocks broken in the **same tick** (that's what a nuker does), and the blocks-a-second
    limit goes up with how fast the block can be mined.
  * **False-flag check of every module.** Things real players do that were flagged:
    * **Speed:** sprint-jumping in a **2-high tunnel** (you jump again sooner, so it's
      faster than open ground), **Soul Speed** boots on soul sand or soul soil, the speed you
      carry out of the water (**Dolphin's Grace**) or off an **elytra**, and standing on top
      of a **moving boat, minecart or mob** without riding it.
    * **Fly:** **Jump Boost V and higher** (the jumps are higher than the old limit), popping
      out of the top of a **bubble column**, a **mace with Wind Burst** throwing you up after
      a smash, getting knocked up by a **snowball or egg**, and **end gateways**.
    * **NoFall:** eating a **chorus fruit** on the way down, sliding down a **honey block**,
      and fall damage that **another add-on cancels** (spawn protection).
    * **B-hop [BETA]:** bumping into a player or mob in the air pushes you, which looked like
      a hop with no slowdown.
    * **Velocity:** a phone that switched to another app (the game stops sending, so the
      player doesn't move or turn for 2 seconds) and a player held by a command block
      (`rubedo:tp`) can't take knockback: they're skipped now.
    * **Killaura (multi-target):** hitting 3 mobs bunched up in front of you (a mob farm, a
      crowd) counted as 3 targets at once. The targets now have to be spread around you.
    * **GhostHand:** hitting the edge of a mob that sticks out past a wall, or a player who
      stepped behind a wall a moment ago (lag), counted as hitting through the wall.
    * **Reach:** **spears** reach 1.5 blocks further, a player is measured from where they
      were a moment ago too (lag), the camel husk, creaking, slimes and magma cubes got their
      real (bigger) size, and **paintings, item frames and leash knots** aren't checked.
    * **Fast Break / Nuker:** blocks mined during a **server freeze** arrive all at once
      (skipped now), and **pickaxes from add-ons** (their speed isn't known) aren't judged.
    * **Scaffold [BETA]:** towering with **Jump Boost** (more blocks a jump) or **Levitation**.
    * **Vehicle:** a ride's movement arriving all at once after a **server freeze**, and a
      **nautilus** dashing underwater.
    * **Illegal items:** colour codes in a server's own item names (a crate key) counted
      toward the 32-letter name limit (now only the letters you see count), and an item with
      **only a curse** (Curse of Vanishing) counted as a hacked enchant.
    * **Name Spoof:** real gamertags were kicked: **2-letter** names, names **starting with a
      number**, and names in **Hindi, Thai** and other scripts that write accents as a
      separate mark.
* **v2.15.0:** **Ore Alerts** (Rubedo Settings, off by default): staff get a message
  when someone mines a vein of a tracked ore (*"Steve mined 4 Diamond Ore at 120, -58,
  340"*), one alert per vein, a mild *"might want to check on them"* at 30–49 of one ore
  within an hour, *"keep an eye on them!"* at 50 or more, and a lasting **⚠ X-RAY SUSPECT**
  mark at 2 stacks (128) of one ore in 1½ hours. **Off by default**: an Admin turns it on
  in Rubedo Settings → Ore Alerts. Pick the ores yourself (type them, like `iron_ore`; deepslate
  counts too). A history of the newest 100 finds, with the clear button at the top and
  a teleport button for each find. **Player History**: everyone who has joined, with
  last seen, joins, ores mined, flags, punishments and reports. Both are in the UI;
  staff can look, Admins and up can change and clear. See [Ore Alerts and Player History](#ore-alerts-and-player-history).
  Legit miners (like strip-mining at y -58) can be **whitelisted from mining alerts**;
  their status then says **WHITELISTED FOR MINING ALERTS!**. Every player gets one of
  **8 different heads** in the menus, picked at random on their first join and kept.
  Inventory and ender chest pages opened from Rubedo Settings → Players have
  **« Back to Rubedo Settings**, so you don't end up in the chest GUI's menus.
  **Watching for admin abuse:** whitelisting
  (anti-cheat, mining alerts, survival flying), role changes, custom roles, gamemode
  changes and ender chest wipes now alert **Staff and every higher role**, not just admins.
  **Admin Log** (Rubedo Settings): everything staff did is **saved**, so staff who were
  offline can see it later (see [Admin Log](#admin-log)).
  **Anti-gamemode:** a member who **joins** in creative or spectator is simply put in
  survival (no punishment, the world or server may have done it). Getting creative or
  spectator **after** joining is cancelled and **bans** them (1 hour by default). To give
  someone creative, use Rubedo Settings → Players → Gamemode: it whitelists them.
  **Don't use `/gamemode creative` on members:** Rubedo can't tell who ran it and bans
  them (see [Giving someone creative](#%EF%B8%8F-giving-someone-creative-use-the-menu-not-gamemode)).
  **Spam mutes get longer each time:** 1 min, 2, 3, 5, 8, 14, 30 min, 1 hour, then
  **forever** (until an Admin unmutes them). Leaving and rejoining doesn't help. If they
  go **24 hours** without a spam mute they start at 1 minute again, but once they've
  reached the **8-minute** mute the count stays until an Admin taps **Reset spam mutes**
  on their page (logged). Their page and Player History show *"Spam mutes: 5 (next: 14m)"*.
  Owners and Co-Owners can change all of it in Nerd Settings → Anti-spam, including
  taking out the permanent mute. When a mute runs out (or someone unmutes them), the
  player is told right away: *"your chat has been given back"*.
  **Members can't be game operators:** an operator can `/give`, `/gamemode` and `/kill`,
  and the anti-cheat skips them, so a hacker made operator was unstoppable. Once there's
  an Owner, Rubedo now **takes operator away from Members** (on by default; Staff and
  higher keep it). It's checked the moment they spawn, so there's no time to run
  `/function rubedo/op` first. The world host and a Realm owner can't lose operator:
  they and staff are told once, and Rubedo stops trying. And a new switch (off by default) makes **the anti-cheat check
  operators** whose role is Member. Both are on the new **Operators** page in Rubedo
  Settings (Staff can look, Admins and up can switch) and in Nerd Settings → General, and every removal is saved
  in the Admin Log.
  **Beta testing** (to catch bugs; Nerd Settings → General, off by default): everyone
  sees the anti-cheat alerts, Members too, and **game operators** with the Member role
  are checked too. So you can `/function rubedo/deop` yourself (you stay an operator)
  and test your own anti-cheat. Turning it off undoes both. While it's on, the
  self-check warns *"Beta testing is ON"* (Staff see it when they join), everyone is
  reminded every 10 minutes, and Staff are reminded each time they close Rubedo Settings:
  *"Beta testing is ON! To turn it off: Rubedo Settings → Nerd Settings → General"*. So
  nobody forgets. Staff and higher are still never checked. Each alert also says **exactly
  where and when**: *"at 120.4, -58.0, 340.7 (overworld) · 16:38:09 UTC · tick 123456"*,
  in chat and in the server log, so a bug can be found again.
  While Beta testing is on, Rubedo also tells you **why it isn't checking you** (at most
  once a minute), e.g. *"Rubedo isn't checking you for reach, combat: you're Owner. To test,
  run /function rubedo/deop"*, or *"you're in creative"*, or *"you're whitelisted"*.
  **Scaffold detection** (in the **Placing** check): placing blocks under your feet
  while looking more than 70° away from them (3 in a row; touch players are skipped),
  bridging more than 10 blocks a second, or towering straight up more than 4 blocks a
  second, or a head that **snaps** to the block only for the moment it's placed (scaffold
  hacks secretly turn your head). The block is removed and the player is flagged; Placing now **kicks at 20**
  (it used to only remove banned blocks). The numbers are in Nerd Settings → Check sensitivity.
  **Fast Break** (new module, under Block checks, kicks at 20): instant-break hacks, clicking or holding. Rubedo notes when you
  start hitting a block and works out how long it should take (the block, your tool,
  Efficiency, Haste, Mining Fatigue). Broken in less than **half** that time: the break
  is cancelled, and 2 in a row are flagged (*"failed fastBreak [BETA] (stone in 0.10s, needs 1.15s)"*).
  The player is told *"That block broke too fast (instant break), so it was put back."*
  Real instant mining (like Efficiency V + Haste II on stone) is legit and never flagged.
  Change it in Nerd Settings → Check sensitivity.
  **Phase** (new module, in the chest GUI and in Rubedo Settings, on by default): catches
  noclip and phase hacks. Moving inside full solid blocks (stone, dirt, ores, logs,
  planks…) for 3 ticks in a row, or walking straight through one in a single tick (too
  fast for the 3 ticks), sets you back to the last safe spot; kicked at 20. Only
  real full blocks count (never slabs, stairs, fences, doors, trapdoors, glass, plants),
  only the middle of your body is checked (so walls and crawling are fine), and being
  pushed out of a block you got stuck in never counts (nor for 1 second after a block is
  placed or a piston moves right next to you). Change it in Nerd Settings →
  Check sensitivity.
  **NoFall** (new part of Fly): landing from a fall of 8+ blocks without Minecraft hurting
  you is flagged, and you get the damage you skipped. Water, slime, hay, beds, honey, powder
  snow, cobwebs, scaffolding, ladders, vines, Slow Falling, elytra and ender pearls are fine;
  Feather Falling, Protection, Resistance and Jump Boost are counted. The height is in Nerd
  Settings → Check sensitivity.
  **Nuker through walls** (new part of Nuker): breaking a block you can't see, hidden
  behind full solid blocks (Fucker and bed breakers), is cancelled; 2 in a row are flagged.
  **Kick messages for the world host**: the host can't be kicked, so instead of *"was
  kicked"* on every flag, Rubedo now says *"couldn't be kicked (world host)"* once a minute,
  and doesn't add the kick to their history.
  **Jesus** (new module, under Movement checks, on by default, kicks at 20): standing or
  walking on top of water or lava for half a second sets you back. Swimming, lily pads,
  Frost Walker ice, boats and riding striders are fine. The tick count is in Nerd
  Settings → Check sensitivity.
  **GhostHand** (new part of Combat): hitting a player or mob through a full solid block
  (stone, logs, dirt…) is blocked; 2 in a row are flagged. Glass, fences, doors, slabs and
  other blocks you can see or hit through don't count, and a target you can see any part of
  (its head over a 1-block wall) is fine.
  **Anti-Grief [BETA]** (new, **off by default**, Rubedo Settings → **Anti-Grief**, Admins
  and up). Every exploding thing — **Creepers, Ghast fireballs, Withers** (mobs) and **TNT,
  TNT minecarts, End crystals, Beds and respawn anchors** (anyone can light them) — has its
  own button (with its picture) and three switches: **Explode** (off: nothing happens, it just
  disappears), **Break blocks** (off: it still hurts and pushes players, but the ground
  stays) and **Hurt mobs** (off: animals, villagers and other mobs take no blast damage;
  players still do). They all start on (normal Minecraft), so you blacklist only what you don't want.
  Two **block lists** with block pictures: **Never destroyed** (safe even where breaking is
  on: chests, beacons…) and **Can still be destroyed** (break even where it's off: dirt,
  grass…). A **Never hurt** mob list (villagers, pets…) keeps those mobs safe from every
  blast. **Remove fire from explosions** puts out what a blast sets on fire. **Explosive
  items** (a blacklist): pick which of TNT, end crystals, fire charges, respawn anchors and
  TNT minecarts only Admins and up can have. Only those are taken from Members and Staff
  (nothing else, ever), and they can't pick them up (beta build) or place them.
  Fire charges from dispensers count as Ghast fireballs (Minecraft can't tell them apart).
  **Regions: explosions** — every region now has an **Explosions** page with the same
  switches for its own area. Regions are **protected by default** (nothing explodes, no
  blocks break, no mobs hurt inside), and a region's switches win over the world's inside its border, so
  a TNT arena can allow TNT even when the world blocks it (marked ⚠). Older regions with the
  Explosions switch on keep exploding and breaking blocks.
  **Regions: explosive items** — each region also has an **Explosive items** page, synced
  with the world's list by default. Tap one to allow it for everyone inside that region
  only (the world's list doesn't change). Leaving with it takes only that explosive. Sync
  off: everyone can have explosives there.
  **Region commands are Admins and up** (`-region add`, `-region remove`,
  `-region permission set`), like Rubedo Settings → Regions. Staff can still list regions.
  **PvP combat control** (new Nerd Settings page): **Normal** (default) or **Relaxed**.
  Relaxed only catches obvious hackers: hit reach 5.5 blocks against players (4.5 on
  Normal), KillAura angle 140° and 4 targets (100° and 3), 25 clicks a second (20),
  GhostHand after 4 hits (2), and Velocity off. Each **region** can have its own (Regions
  → a region → PvP combat control), so a PvP arena can be Relaxed while the rest stays Normal.
  **Knockback isn't flying**: after a hit, TNT, an end crystal, anyone's wind charge or a
  fishing rod pull, the movement checks wait until you land (a melee hit: 3 seconds at
  most), and blink allows twice the distance right after.
  **Chat filter** (now **on by default**): about 1,000 words in English, Spanish, French,
  Portuguese, Italian, German, Dutch, Polish, Russian, Turkish, Filipino, Arabic, Hindi,
  Chinese, Korean, Vietnamese, Indonesian and Japanese, plus new slang (kys, stfu…). Words
  spelled around it are caught too: **f\*ck, sh1t, $h!t, fuuuck, motherfucking**. The player
  is told *"Hey! Sorry, but "word" is offensive here!"*. New **Nerd Settings → Chat
  filter** page: add your own words, let words through (like "damn"), change the message,
  or turn off the spelled-around catching. Harmless words that used to be blocked (condom,
  crap, holocaust…) are out of the list. Beta build only (Stable can't read chat).
  **ElytraFly** (new part of Fly): with an elytra, climbing for 2 seconds without slowing
  down, hovering in place, or going over 3.5 blocks a tick without a firework is flagged and
  set back. Pulling up out of a dive (you slow down), fireworks, tridents and wind charges
  are fine. Both numbers are in Nerd Settings → Check sensitivity.
  **Vehicle** (new module, under Movement checks, on by default, kicks at 20): hacks that
  move the boat, horse, pig, strider, camel or minecart you ride — **EntityFly** (the ride
  floats or rises in the air for a second; horse jumps are fine), **EntitySpeed** (faster
  than that ride can go; ice boats are fine) and **EntityJesus** (a horse or pig walking
  on water; boats and striders are fine). The ride is put back. The numbers are in Nerd
  Settings → Check sensitivity.
  **Velocity** (new part of Combat): anti-knockback hacks don't move at all when hit. Not
  moving even a tiny bit after 3 hits in a row is flagged. Netherite (less knockback),
  being pushed into a wall, cobwebs and riding are fine.
  **Chest Stealer** (new module, on by default, kicks at 10): **chest aura** — opening a
  chest, barrel, shulker box and so on while looking more than 75° away from it (phone and
  tablet players are skipped), or more than 3 containers in 1 second; the open is
  cancelled. **Chest stealer** — more than 15 item stacks taken from a container in 1
  second (a fast person shift-clicks about 8–10; picking items up off the ground doesn't
  count). It's under Block checks; the numbers are in Nerd Settings → Check sensitivity.
  **Checks in categories**: the chest GUI's Anti-Cheat Settings now shows 5 categories
  (Movement, Combat, Block, Item and player, Chat checks); click one to see its checks and
  switches. So there's room for more checks. Rubedo Settings → Auto Mod has the same
  category headings.
  **Click TP** (in the **Fly** check): teleports over 64 blocks used to be allowed, so
  **Click TP** hacks got through. **Blink** (4–64 blocks in one tick) is always flagged and
  pulled back. Jumps over 64 blocks are flagged as a **long teleport [BETA]** only if you turn
  on **Nerd Settings → General → Fly: catch long teleports** (**off by default**, so command
  blocks never trip it). Either way it isn't flagged when Rubedo
  knows it's legit: its own teleport buttons, freeze, sky jail, chorus fruit, respawning,
  portals, **ender pearls** (Rubedo follows your pearl until it lands, however long it
  takes in water, and you must land where it did) and **staff or operators teleporting a
  Member to themselves** (`/tp <player> @s`: landing right next to them).
  > **Using command blocks?** Put `tag @p add rubedo:tp` right before the `tp` (a chain
  > command block works). Rubedo then lets that teleport through, at any distance, however
  > long a laggy server takes. The tag is removed when they arrive. Players can't add tags
  > without cheats, so hackers can't use it. The tip is also in the Fly check's description.
  **[BETA] labels**: new checks that may still have bugs say **[BETA]** in the chest GUI,
  in Rubedo Settings → Auto Mod and in their alerts (*"failed phase [BETA] (…)"*). In
  v2.15.0 that's **Phase**, **Jesus**, **Vehicle**, **Chest Stealer**, **Fast Break**, and the new parts **scaffold**
  (Placing), **GhostHand** and **Velocity** (Combat), **through walls** (Nuker), **long teleports**, **NoFall** and **ElytraFly** (Fly) and **enchanted food** (Illegal Items). Got a false flag from one? Please
  report it on Discord. The label comes off once a check has proven itself.
  **Nuker** now flags more than **10** blocks a second (was 15; blocks you can legitimately
  mine instantly, like stone with Efficiency V + Haste II, don't count) and breaking blocks
  you **aren't looking at** (3 in a row; phone and tablet players are skipped).
  **Illegal Items (CBE)** **[BETA] part**: removes items with enchantments they could never
  get, like Sharpness on steak or Protection on wheat (enchanted books are fine).
  **Utility tools** (new, chest GUI → Anti-Cheat Settings): a button under the check
  categories with switches for **X-ray detection (Ore Alerts)**, **Anti-Bot** and **Anti-Grief [BETA]**, the same
  switches as in Rubedo Settings. Admins can switch them; staff can look.
  **Anti-Bot** (new, Nerd Settings → General or chest GUI → Utility tools, **off by default**): stops ad bots that
  connect to your world without ever spawning in (they aren't in the player list) and spam
  chat. Anyone who connects but doesn't spawn in within **90 seconds** is kicked. New
  players get a **CAPTCHA**: a 4-digit code to type in a box (or in chat on the beta build)
  before they can move, break, place or chat; 3 wrong codes or 2 minutes and they're
  kicked. Staff skip it, and each player only does it once. On the beta build, chatting
  without ever spawning in is a **ban forever**.
  **Bug fixes in v2.15.0:**
  * **Bunny-hopping up leaves** (or a staircase of blocks) could be flagged as fly
    (*"rose 1.42 blocks"*) when the game skipped the tick you landed. Going down and then
    up again with a block just under your feet now counts as landing on it.
  * **After a teleport** (ender pearl, Rubedo's own teleport), standing still for a moment
    and then Click TP-ing could slip through: the teleport was counted as their speed for
    the lag allowance. It isn't any more.
  * **The world host over the kick limit** got *"was kicked"* in chat on every flag (the
    host can't be kicked). It now says *"couldn't be kicked (world host)"* once a minute.
  * **Under the map**, a hacker could claim to be standing on the ground in the void
    and fly around forever. Below the bottom of the world now counts as air, so it's caught.
  * **Jump-towering** (placing blocks under yourself while jumping) could be flagged as
    fly (*"rose 1.75 blocks"*). A block placed under your own feet now counts as new ground.
  * **PvP false flags** (two players fighting, one with slow wifi, both got flagged):
    * respawning after dying was flagged as *blink* (moved 20–30 blocks); movement isn't
      checked now until you've respawned
    * hopping up a hill could be *"rose 2 blocks"* when the game missed the tick you
      landed; a solid block right under your feet now counts as ground
    * landing on another player's head was *ground spoof*; players count as something
      to stand on now
    * **lag**: a player whose movement froze for a moment and then arrived all at once
      was flagged for *blink* and *speed*; they may catch up now (only if they were moving
      before it froze, so standing still and teleporting is still caught)
    * hitting a moving, laggy player was blocked as *reach*; the player hit limit is
      **4.5** blocks now (was 4.0; reach hacks are usually 5–7)
    * swinging through grass and flowers broke two in a few milliseconds: *nuker*;
      blocks that break instantly don't count for that now
  * A red `InvalidEntityError` (`hasTag` … `gamemode.js`) showed in the server log every
    time someone joined a **server** (Aternos, BDS, Realms). Players still loading in are
    now skipped and checked a moment later.
  * A game operator with the **Member** role saw the self-check when joining. Now only
    Staff and up do (operators too while nobody is Owner yet, since they're setting it up).
  * A member who joined in creative was **banned** once their join grace ended. Now they're
    just put in survival.
  * Using an item could cause a script error when the game didn't say which item it was.
  **Step 1 / Step 2:** like the original Rubedo, **nothing works until an operator runs
  `/function rubedo/start`** (Step 1): not the anti-cheat, Rubedo Settings, the GUI or the
  commands. It **enables** Rubedo and runs a real **self-check** (scripts, commands,
  saving, pack items, anti-cheat checks, a second pack, an Owner); then
  **`/function rubedo/op`** (Step 2) makes you the Owner and puts the **GUI diamond in the
  middle of your hotbar**. Until it's enabled, operators are told *"Rubedo is NOT enabled yet!"* when they
  join (once they've finished loading) and **every 10 minutes**. Existing worlds with
  staff stay enabled. Afterwards, Staff and up see the self-check when they join, and in
  **Rubedo Settings → Self-check**. See [Step 1 and the self-check](#step-1-and-the-self-check).
  **Regions in the menu** (Rubedo Settings → Regions, Admins and up): make a region by
  crouching on two corners (no typing coordinates), see who made it and who's inside,
  and flip a switch (with a picture) for each thing members may do inside: **mining,
  placing, doors & switches, containers, using blocks, PvP, explosions (TNT), entering**. Every
  region has its own switches. See [Regions](#regions).
* **v2.14.0:** **Players** in Rubedo Settings (`-gui`): everyone online with their
  status (role, gamemode, flags, muted, frozen, whitelisted). Tap a player to view their
  inventory or ender chest, kick, ban, mute, freeze, clear flags, change their
  **gamemode**, **whitelist** them, or **wipe their ender chest** (asks first). The
  chest GUI's ender chest page also has a **Wipe** button (asks first). New
  **anti-cheat whitelist** (`-whitelist` / `-exempt`): *auto* skips only the fly and
  gamemode checks, *full* skips every check. Putting someone in creative from the
  menu whitelists them automatically until they're back in survival. See
  [Whitelist safety](#%EF%B8%8F-whitelist-safety).
  **Join grace:** while a player is still loading in (phones can take a few seconds
  and may float meanwhile), every check except nuker and crasher ignores them. It
  ends 10 seconds after joining once they've touched the ground (30 seconds at most).
  Change it with `JOIN_GRACE` in `config.js`.
  **Sky jail:** send a player to **0, 1000, 0** with a reason (Players menu or
  `-skyjail <player> <reason>`). They can't move, get slow falling and resistance so
  they can't die, and stay there after rejoining. Their screen shows **"You have been
  flagged!"** / *"If this was a mistake, contact the Admins immediately!"*, and the
  action bar shows the reason the whole time. **Bring back** (or `-unskyjail`)
  returns them exactly where they were.
  **Survival flying** (Players menu, admins and up): fly without creative; needs
  Education Edition turned on in the world. Every button on a player's page has a picture.
  **Nerd Settings** (Owner and Co-Owners only): change almost everything from
  `config.js` in game: join grace, violations before punishment, mute and ban lengths,
  speed/reach/CPS limits, anti-spam, the sky jail title and other screens, roles in
  chat, the chat prefix. See [Nerd Settings](#nerd-settings).
* **v2.13.1:** the beta build works on **Minecraft 1.26.70** (it now uses the
  1.26.70 Beta APIs: `@minecraft/server 2.13.0-beta`, `server-ui 2.5.0-beta`). The
  normal build didn't need changes. The chest GUI's item icons are updated for 1.26.70
  (spears, bundles, wind charges, apples and more showed the wrong picture). Beta players
  on 1.26.60–1.26.66: stay on v2.13.0, or update the game. The greeting in the settings
  menu and chest GUI now shows your real role (it said "admin" for the Owner).
* **v2.13.0:** Anti-Cheat Settings: a **glowing icon** means a check is ON, and the
  pane under it is **coloured by punishment**: white none, yellow mute, red kick,
  black ban, with a colour key. New **anti-spam** (a 4th message within 1 second, or
  the same message 4 times in a row: blocked, then muted for 5 minutes), the **chat filter** now mutes
  after 3 blocked messages, and **slow mode** (`-slowmode <seconds>`, or the clock
  in the settings page; off by default, so there's no timer unless you want one).
  Chat features need the beta build. New **Banned Players** page in the GUI: who's
  banned, why, by whom and for how long; click one to unban. **Player names fill
  themselves in** in chat commands: `-kick Talk` finds `Talking Ben3117`.
  **Rubedo Settings**: `-gui` (or `-settings`) now opens the settings menu from the
  original Rubedo, a list of buttons: Auto Mod, Banned Items, Chat, Reports, and for
  admins Lockdown and an **in-game Appeal Link**. The chest GUI is still there: the
  diamond (`-gui get`) or `-gui chest`. **`-report <player> <reason>`**: members can
  report players; staff get an alert and see them in `-reports` or the menu.
  **Nuker now bans** (forever) instead of kicking: it's too dangerous for a kick.
  **Pick each check's punishment in game** (Rubedo Settings → Auto Mod); the chest
  GUI's settings page shows it as the pane colour.
  **Roles:** Member, Staff, Admin, Co-Owner and Owner, plus **custom roles** (a chat
  rank like `[VIP]` with Member, Staff or Admin access). Give them with
  `-role <player> <role>`, the **Roles** name tag in the chest GUI, or Rubedo
  Settings → Roles. Roles show in chat (`[Owner] <Steve> hi`, beta build).
* **v2.12.0:** **`/function rubedo/start`**: first-time setup. Like installing an
  antivirus, it "unpacks" Rubedo with a progress bar, checks each part, then shows
  a welcome message with what Rubedo does and what to do next. Operators are
  reminded to run it until it's done. The pack description in Minecraft now says
  it protects Worlds, Realms and Servers.
* **v2.11.2:** the GUI won't give illegal items (like a Knockback 1000 stick) to
  normal players, where the anti-cheat would destroy them. You keep the item.
* **v2.11.1:** **Ender chest viewer**, like the old Rubedo: open a player's ender
  chest from their inventory page, take items and put items back. Unlike the
  original, legit items keep their enchants and names; hacked items are
  destroyed, and ender chests are now scanned by the anti-cheat. Admins' items
  are view only, even for other admins. Only while the player is online.
* **v2.10.0:** **Lockdown** (panic mode), **Quick Ban**, a GUI **Kick** button and
  **banned items you can edit in game** (`-banitem`, `-unbanitem`, or the GUI).
  See [Lockdown, Quick Ban and banned items](#lockdown-quick-ban-and-banned-items).
* **v2.9.0:** ban, kick and mute examples (`-examples` / `/rubedo:examples`, also in
  `-help <command>` and when a command is typed wrong), and a new `-kick` command.
  See [Ban, kick and mute examples](#ban-kick-and-mute-examples).
* **v2.8.0:** the normal (stable) build now blocks reach/killaura hits, region PvP
  damage and banned item pickups, with no experiments needed (Minecraft 1.26.60+).

## Two builds

| | **Beta build** (default) | **Stable build** |
|---|---|---|
| File | `RubedoRevived-v2.16.0-beta.mcaddon` | `RubedoRevived-v2.16.0-stable.mcaddon` |
| Needs | **Beta APIs** experiment ON, Minecraft **1.26.70** | Nothing, Minecraft **1.26.60+** |
| Chat commands (`-ban`, `-help`…) | ✅ | ❌ use `/rubedo:ban` |
| Mutes | ✅ | ❌ |
| Profanity chat filter (optional) | ✅ | ❌ |
| Reach / killaura hits | **cancelled** before they land | **cancelled** (damage blocked) |
| Banned / out-of-reach block placing | **cancelled** | removed after |
| Region PvP | damage **cancelled** | damage **cancelled** |
| Banned item pickup | **blocked** | **blocked** |
| Watchdog protection (original Smelly API) | ✅ | ❌ |
| Chest GUI, `-op` system, regions, bans | ✅ | ✅ (`/rubedo:op`, `/function rubedo/op`) |
| Breaks on game updates | **Yes**: bump the version (see below) | No |

Both builds use the same code. Each beta feature checks that its API exists first,
so if an update removes one, only that feature falls back to stable behaviour.
`-version` shows which beta features are active. Slash commands (`/rubedo:ban`)
work in both builds.

Neither build overrides `player.json`. The original replaced the vanilla player
entity, which broke vanilla features as well as Rubedo on every update.

## What changed from the original

| Original Rubedo (2022) | Rubedo Revived |
|---|---|
| Scoreboard "database" | World dynamic properties |
| `player.json` + animation-controller tags (`on_ground`, `gliding`…) | Read directly from the Script API |
| Nuker: block breaks, then gets restored (plus chest contents) | Break is **cancelled before it happens**, so no dupes |
| Freeze: teleport back every second | Movement input disabled + teleport fallback |
| Anti-gamemode: scan every second | Gamemode change **cancelled** before it happens |
| Anti-CBE: only checked the held item | Whole inventory + armor, instantly when items change |
| Anti-fly: horizontal velocity only | Fly, hover, high jump, ground-spoof/NoFall, blink, **speed** |
| Reach: 7 blocks from feet | Blocks: 7 from eyes. Hits: 4 from eyes to hitbox |
| Crasher: banned past 100k blocks (caught explorers) | Configurable, default 1,000,000 |
| Name-spoof regex had a bug (`)-_` range let `;<=>@[\]` through) | Fixed |
| Banned item list included legit items (fish/axolotl buckets, bee nests…) | Trimmed |
| Regions: interactions only | Also break/place, explosions and PvP |
| `beforeChat` commands with `-` prefix | Same `-` commands (beta) **and** `/rubedo:` slash commands |
| Chest GUI (`-inv`) | Never worked: it needed a `binocraft:gui` item the pack didn't include. Replaced with a form |
| Profanity list shipped but unused | Optional `chatFilter` module (beta) |
| — | **New:** killaura, autoclicker, staff alerts, violation levels, auto kick/ban |

## Modules

| Module | Detects | Default action |
|---|---|---|
| `cbe` | Banned items, 32k enchants, oversized stacks, crash names, command block minecarts | remove item, kick at VL 5 |
| `crasher` | Teleporting to absurd coordinates | permanent ban |
| `fly` | Survival flight, hovering, high jumps, ground spoof, blink, Click TP (blink 4–64 blocks in a tick, long teleports **[BETA]** over 64; `tag @p add rubedo:tp` before a command block `tp`), NoFall **[BETA]** (big falls that don't hurt: flagged and the damage applied), ElytraFly (climbing, hovering or racing with an elytra and no firework) | setback, kick at VL 30 |
| `speed` | Speed/bhop, B-hop and V-hop **[BETA]** (no air slowdown, hopping in circles, up and straight back down) | setback, kick at VL 40 |
| `phase` | Noclip / phase: moving through full solid blocks (walking into them from open air, from one into another, or straight through one in a tick; being pushed out of a block you got stuck in doesn't count) | set back, kick at VL 20 |
| Anti-Grief **[BETA]** (Rubedo Settings → Anti-Grief, off by default) | Explode / break blocks / hurt mobs switches for each exploding thing (and per region), Never destroyed / Can still be destroyed block lists, Never hurt mob list, fire from explosions put out, explosives for Admins only | explosion stopped or blocks kept, items removed |
| `vehicle` | EntityFly, EntitySpeed and EntityJesus: a boat, horse, pig, strider, camel, llama or minecart flying, too fast or walking on water (only the rider steering is checked; happy ghasts may fly) | put back, kick at VL 20 |
| `jesus` | Jesus: standing or walking on top of water or lava (swimming, lily pads, Frost Walker ice and boats are fine) | set back, kick at VL 20 |
| `rubberBand` **[BETA]** | Rubber-band: Minecraft keeps pulling them back (its own movement correction on servers), 10 times in 30 seconds. Pearls, teleports, knockback, slime and water don't count | **alert only** (lag can do it too) |
| `gamemode` | Non-staff in creative/spectator | **joining** in creative/spectator: quietly set to survival, no punishment. **After joining:** change cancelled and a 1h ban |
| `nameSpoof` | Invalid gamertags, Toolbox spoof, duplicate names | kick on join (duplicates are only ever kicked) |
| `nuker` | Breaking lots of blocks: faster than 70 ms or more than 10 a second (blocks you can legitimately mine instantly don't count), blocks you aren't looking at (3 in a row), blocks hidden behind walls (Fucker / bed breakers), breaking bedrock etc. | cancel break, **ban** at VL 20 (forever) |
| `fastBreak` | Fast break: one block mined in less than half the time it should take (clicking or holding). The break is cancelled | kick at VL 20 |
| `place` | Placing banned blocks, and scaffold **[BETA]** (placing under your feet without looking, bridging or towering too fast) | remove block, kick at 20 |
| `reach` | Block use/break/place beyond 7, hits beyond 4 | cancel, kick at VL 20 |
| `combat` | Killaura (hits behind you, multi-target), >20 CPS, GhostHand (hits through solid blocks), Velocity (no knockback at all) | cancel hit (beta), kick at VL 20 |
| `chestSteal` **[BETA]** | Chest aura (opening a container while looking far away from it, or more than 3 in 1 second: cancelled) and chest stealer (more than 15 item stacks taken in 1 second). | kick at VL 10 |
| `chatFilter` | About 1,000 bad words and slurs in English and 15+ other languages, also spelled around the filter (f\*ck, sh1t, fuuuck, motherfucking). Your own blocked and allowed words in Nerd Settings → Chat filter (beta build) | block message, mute 5 min after 3. **On by default** |
| `spam` | A 4th message within 1 second, or the same message 4 times in a row (beta) | block message; after 3, a mute that gets **longer each time**: 1m, 2m, 3m, 5m, 8m, 14m, 30m, 1h, then forever |

Thresholds and actions (`none` / `kick` / `ban`) are in `scripts/config.js`.
Toggle modules live with `/rubedo:module <name> <true|false>`.

## Install on BDS (Linux)

```bash
# stop the server first if you use --enable-beta-apis
./install.sh /opt/bedrock-server --enable-beta-apis           # beta build + turn on Beta APIs
./install.sh /opt/bedrock-server "My World" --enable-beta-apis
./install.sh /opt/bedrock-server --stable                     # stable build, no experiments
```

The script copies the pack and registers it in the world. It removes the old
broken Rubedo v1 and the other Rubedo build if either is registered.

**Beta APIs on BDS:** there's no `server.properties` option for experiments.
They're stored in the world's `level.dat`. `--enable-beta-apis` runs
`tools/enable-beta-apis.py`, which edits it for you:

```bash
tools/enable-beta-apis.py "/opt/bedrock-server/worlds/Bedrock level" --check   # show current state
tools/enable-beta-apis.py "/opt/bedrock-server/worlds/Bedrock level"           # turn on
tools/enable-beta-apis.py "/opt/bedrock-server/worlds/Bedrock level" --disable # turn off
```

It keeps the original as `level.dat.bak` and refuses to write unless it can read
and rewrite the file byte for byte. **Stop the server first**, because BDS rewrites
`level.dat` on shutdown. Alternatively, create the world in the game with "Beta APIs"
toggled on under Experiments, then copy it to the server.

Then start BDS and look for:
```
[Rubedo] Rubedo Revived v2.16.0 loaded (beta features: chat, hurt, place, attack, pickup, watchdog)
```

For Realms or single player, open the `.mcaddon` (it imports both packs), add the
behavior **and** resource pack to the world, and (for the beta build) enable
**Beta APIs** under Experiments. Then, as the world owner:

1. **`/function rubedo/start`**: **enables** Rubedo and runs the self-check
2. **`/function rubedo/op`**: makes you the Owner and puts the **GUI diamond in the middle
   of your hotbar**

**Always do Step 1 first:** like the original Rubedo, nothing works until then, the
anti-cheat included (see [Step 1 and the self-check](#step-1-and-the-self-check)).

Also recommended in `server.properties`:
```properties
online-mode=true
server-authoritative-movement=server-auth-with-rewind
correct-player-movement=true
server-authoritative-block-breaking=true
```

## Staff and `-op`

Nobody is staff by default, and being a game operator isn't enough. There are
two levels, both plain tags:

| Level | Tag | How you get it | Can do |
|---|---|---|---|
| **Admin** | `Op` | `/function rubedo/op` (makes *you* an admin; the first one is the Owner, see [Roles](#roles)) | everything, incl. `-op`/`-deop` others and punishing staff |
| **Staff** | `Staff` | an admin runs `-op <player>` | moderation commands, `-gui`, alerts. Can't op anyone |

Removing:

```
-deop <name>                 # admins; works offline too
/function rubedo/deop        # remove yourself
/tag "Name" remove Op        # remove an admin
/tag "Name" remove Staff     # remove staff
```

`-ops` lists staff and admins. Staff can't ban/mute/freeze other staff,
admins or operators; only admins and the console can. The console can also run
`rubedo:op "Name"`.

### Roles

| Role | Tags | Can do | Can give |
|---|---|---|---|
| **Member** | none | play, `-report`, `-role`, `-roles` | nothing |
| **Staff** | `Staff` | moderation, `-gui`, alerts | nothing |
| **Admin** | `Op` | everything | Staff (and Member-access custom roles) |
| **Co-Owner** | `Op` + `CoOwner` | everything | Admin and below |
| **Owner** | `Op` + `Owner` | everything. Only one | Co-Owner and below, and can hand over ownership |

* The **first** player to run `/function rubedo/op` becomes the **Owner**; later
  ones become Admin. If the Owner is deopped, the next one to run it is Owner.
* You can only change the role of players **below** you, and only give roles
  below yours. So an Admin can't ban, deop or change another Admin, a Co-Owner
  or the Owner. The console can do anything.
* The Owner hands over ownership with `-role <player> Owner` and becomes Co-Owner.
* **Custom roles** are chat ranks like `[VIP]` or `[Builder]`, with a colour and
  an access level: **Member** (rank only), **Staff** or **Admin**. You can only
  make roles with less access than yours. A player has one role at a time;
  deleting a role makes its players members.

```
-role                          # your role
-role Steve Admin              # give a role
-roles                         # every role and who's online with it
-rolecreate VIP member gold    # a gold [VIP] rank
-rolecreate Helper staff aqua  # [Helper] with staff access
-roledelete VIP
```

In the chest GUI, the **Roles** name tag (bottom row, middle) opens the roles:
your role on the left, then Member, Staff, Admin, Co-Owner and Owner. Click a
role, then a player, to give it. Custom roles are made and given in
**Rubedo Settings → Roles** (`-gui`).

**If the Owner loses their role by accident**

| What happened | How to get it back |
|---|---|
| `-deop` themselves or `/function rubedo/deop` | Run `/function rubedo/op` again: the Owner spot is free, so they're Owner again. **Do it quickly:** until then, any other operator who runs it first becomes Owner |
| `/tag @s remove Owner` | `/tag @s add Owner` (Rubedo still remembers them as the Owner) |
| Anything else | The console can always fix it: `rubedo:role "Name" Owner` |

Nobody can change their own role with `-role` or the GUI, so that can't happen
by mistake.

**Important:** `/function` and `/tag` work for anyone who can run commands, so
the real gate is the world's permissions. Set the world's default permission
to **Member** (Settings → Multiplayer → Permission Level, or
`default-player-permission-level=member` in `server.properties`) and only give
Operator to people you trust. Operators also skip the anti-cheat checks (they
could `/gamemode` or `/give` anyway), so once there's an Owner, Rubedo takes
operator away from anyone whose role is Member (Nerd Settings → General). Set
`OPERATORS_ARE_STAFF = true` in `config.js` to make every operator staff
automatically instead.

## Rubedo Settings and reports

`-gui` (or `-settings`, or `/rubedo:gui`) opens **Rubedo Settings**, the
button menu from the original Rubedo. Staff only.

| Button | What it does |
| --- | --- |
| **Auto Mod** | Every check with an on/off switch, and right under it a **Punishment** dropdown: No punishment, Mute (chat checks), Kick, Ban 1 day, Ban 7 days or Ban forever. Last switch: reset everything to defaults |
| **Banned Items** | Type an item to ban it, ban the one in your hand, or tap one to unban it |
| **Chat** | Slow mode (beta build) |
| **Reports** | Player reports, newest first. Open one to see who, why and when, view their inventory, or dismiss it |
| **Roles** | Your role, give roles, make/edit/delete custom roles (see [Roles](#roles)) |
| **Ore Alerts** | On/off (off by default), which ores, the history of finds (see [Ore Alerts](#ore-alerts-and-player-history)) |
| **Player History** | Everyone who has joined: last seen, ores mined, flags, punishments |
| **Nerd Settings** | **Owner and Co-Owners only.** Change almost every setting from `config.js` in game (see [Nerd Settings](#nerd-settings)) |
| **Players** | Everyone online with their status. Tap one: view inventory / ender chest, kick, ban, mute, freeze, clear flags, and for **Admins and up**: gamemode, whitelist, wipe ender chest (see [Players](#players-and-the-anti-cheat-whitelist)) |
| **Lockdown** | Admins only. Same as `-lockdown` |
| **Appeal Link** | Admins only. The link on the ban screen (your Discord or website). Empty = the one in `config.js` |
| **Chest GUI** | Opens the chest GUI below |

**Reports:** anyone, members too, can run `-report <player> <reason>`
(`/rubedo:report` on the normal build). Online staff get an alert straight away,
and reports are saved, so staff who join later see them with `-reports` or in
the menu. Members wait 60 seconds between reports and can't report the same
player twice. `-reports clear` dismisses them all.

## Nerd Settings

**Rubedo Settings → Nerd Settings** is for the **Owner and Co-Owners** only. It lets
you change almost everything from `config.js` in game. Every setting shows its
default, changes apply straight away, and they're saved in the world (they survive
restarts and pack updates). Admins are told about every change.

| Page | What you can change |
|---|---|
| **Join grace** | Minimum and maximum seconds new players are ignored while loading in |
| **Check limits** | For each check: violations before punishment (0 = never), mute length, ban length (`3d`, `12h`, `30m`, `forever`) |
| **Check sensitivity** | Speed limit, highest jump, hovering, hit and block reach, max clicks per second, killaura targets and angle, nuker break time, blocks per second and look angle, crasher coordinate limit, blink distance, long teleport distance, ender pearl landing distance, staff teleport distance, Anti-Bot times and tries, phase ticks, Jesus ticks, rubber-band distance, count and seconds, B-hop jumps and air speed allowed, V-hop hops, NoFall height, ElytraFly climb time and top speed, Vehicle air time and speed, Velocity hits, chest stealer look angle, containers and stacks per second, fast break % and buffer, scaffold look angle, look buffer, bridging and towering blocks per second, how fast violations are forgiven |
| **Anti-spam** | Messages allowed per window, the window, repeats before blocking, the repeat window, the **spam mute lengths** (type your own list, like `1m 5m 1h forever`; leave out `forever` for no permanent mute), after how many hours the count starts over (24), and from which length the count **never** starts over by itself (8 minutes; 0 = it always can) |
| **Messages and titles** | Sky jail title, subtitle, action bar and how long the title stays; anti-cheat kick screen; ban screen title; lockdown screen. Fill-ins: `{reason}`, `{by}`, `{check}`, `{player}`. Colours: type `&c`, `&e`, `&l`… |
| **General** | Show roles in chat, chat command prefix (not `/`), whether game operators count as Staff, **take operator away from Members** (on), **the anti-cheat checks operators with the Member role** (off), **Auto Mod punishments** on/off (on), **Velocity** on/off (on), **beta testing** (off; to catch bugs: everyone sees the anti-cheat alerts and operators with the Member role are checked too), who can move items in the chest GUI |

Each page has **Reset this page to defaults**, and there's **Reset ALL Nerd Settings**
(asks first). Careful: very loose numbers let cheaters through, and very strict ones
catch normal players. The permission tag names (`Op`, `Staff`…) can only be changed in
`config.js`, because changing them in game would strip everyone's roles.

## Ore Alerts and Player History

**Why not anti-x-ray?** Real anti-x-ray hides ores from a player's screen, and
add-ons can't do that: Minecraft decides what the client sees. The add-on tricks
(swapping ores for fake blocks) change your world and cause lag and bugs. So Rubedo
tells staff who finds a lot of ores instead, and changes nothing in the world.

**Ore Alerts** (Rubedo Settings → Ore Alerts, **off by default**):

* **Ore alerts: ON / OFF** is the first button (Admins and up).
* **Which ores**: diamond and ancient debris by default. **+ Add an ore** by typing its
  ID, like `iron_ore` (not case sensitive; the deepslate version counts too). Tap an ore
  to remove it.
* Staff get *"Steve mined 4 Diamond Ore at 120, -58, 340"*. A whole vein is **one
  alert**. Mining **30–49 of one ore within an hour** adds a mild *"(32 in the last hour,
  might want to check on them)"* (marked **(?)** in the history). **50 or more** adds
  *"(50 in the last hour, keep an eye on them!)"* (marked **(!)**). Once someone
  goes over, **every** alert for that ore keeps the warning until they leave (e.g.
  *"(51 since joining, keep an eye on them!)"*). Under the limit, the alert is just
  *"Steve mined 4 Diamond Ore at …"* with no warning.
  Staff's own mining isn't tracked; members never see alerts.
* **History**: the newest 100 finds, newest first, each with the ore's picture. When a new
  find comes in, the oldest is removed. **Clear history** is at the top (asks first).
  Tap a find to **teleport there**, see the player's history or open their player page.
* **X-RAY SUSPECT** (part of Ore Alerts, so it's **off by default** too: nothing is
  tracked or marked until an Admin turns Ore Alerts on): mining **2 stacks (128) of one
  ore within 1½ hours**, counted
  **across leaving and rejoining**, is almost impossible without x-ray. Staff get a big
  alert, and the player is marked **⚠ X-RAY SUSPECT** on their status (Players and Player
  History). The mark **stays** (also after rejoining or a restart) until an Admin or higher
  removes it after checking them; removing it goes in the Admin Log.
* The numbers (when a vein ends, the 30, the 50, the hour, and the 128 in 1½ hours) are in
  **Nerd Settings → Ore Alerts**.
* **Legit miners** (like strip-mining at y -58, where lots of diamonds are normal) can be
  **whitelisted from mining alerts**: Players → tap them → *Whitelist from mining alerts*,
  or from one of their finds in the history (Admins and up). Their status then says
  **WHITELISTED FOR MINING ALERTS!**, and their mining isn't alerted or saved. Tap it
  again to watch them again. It only affects Ore Alerts, not the anti-cheat.

**Player History** (Rubedo Settings → Player History, and a **History** button on each
player's page in Players): everyone who has joined, most recently seen first. Each player
gets one of **8 different heads**, picked at random on their first join and kept, so it's
easier to tell players apart (real skins can't be shown: Minecraft doesn't give add-ons
access to them). Tap one to see
online now / last seen, first joined, number of joins, ores mined, how often each check
flagged them, reports against them, and their last 10 punishments (bans, kicks, mutes,
freezes, sky jail, and who gave them). **Clear all** is at the top of the list and **Clear
this player's history** at the top of a player's page (both ask first, Admins and up;
bans and roles aren't touched). It keeps the last 300 players and saves about once a
minute, so it doesn't cause lag.

## Regions

Protected areas (full height) where members can only do what you allow. **Staff and
higher can always build inside.** Manage them in **Rubedo Settings → Regions** (Admins
and up), or with the `-region` commands.

* **Make one without typing coordinates:** tap **+ Make a region**, then **crouch (sneak)
  on a block** for corner 1, walk to the opposite corner and **crouch again**. A box asks
  for its name, and that's it: no going back to the menu in between. The action bar shows
  each step. Open Regions to cancel; it also gives up by itself after 3 minutes.
* The list shows each region's size, **how many players are inside** and **who made it**.
  **Region I'm standing in** jumps straight to the one you're in.
* Each region has **its own switches** (changing one region never changes another):

| Switch | Picture | Default | What it allows members to do |
|---|---|---|---|
| Mining | pickaxe | blocked | break blocks |
| Placing | bricks | blocked | place blocks |
| Doors & switches | door | allowed | doors, trapdoors, buttons, levers, gates |
| Containers | chest | allowed | chests, barrels, furnaces, hoppers… |
| Using blocks | crafting table | blocked | crafting tables, anvils, beds, using items on blocks… |
| PvP | sword | blocked | players hurting players |
| Explosions | TNT | blocked | TNT and creepers destroying blocks inside |
| Entering | iron door | allowed | coming in at all. Blocked: members who walk, fly, ride or teleport in are pushed back to where they were (*"You can't enter Base"*); anyone already inside is moved to the nearest edge |

* **When Entering is blocked, everything else is blocked for members too** (mining,
  placing, doors, containers, using blocks, PvP), even from just outside the edge. Those
  switches show as greyed out *"Because Entering is blocked"*; their settings are kept
  and work again as soon as you allow Entering.
* **Teleport there**, and **Delete** (asks first). Making, changing and deleting regions
  goes in the **Admin Log**.
* Regions made before v2.15.0 get the new switches with their defaults.
* **Performance:** regions are kept in memory (no reading from storage every tick), and
  the Entering check does nothing at all unless a region has Entering blocked. With it
  on, it's a quick position check for each member 4 times a second, which is very light,
  even with many players and regions.

## Step 1 and the self-check

**Step 1: `/function rubedo/start`** (an operator runs it once per world)

* Like the original Rubedo, **nothing works until it's run**: the anti-cheat checks,
  Rubedo Settings, the GUI, the `-`/`/rubedo:` commands and `/function rubedo/op` all say
  *"Rubedo isn't enabled yet: run /function rubedo/start first"*. That makes starting
  it a habit, and its self-check shows everything works on your end. The server console
  can still run commands.
* Every operator/admin is told **"Rubedo is NOT enabled yet! Step 1: /function
  rubedo/start"** in chat (just chat, no title or action bar) when they join (**once
  they've finished loading**, so slow devices or slow internet don't miss it), and again
  **every 10 minutes** until it's done.
* Until then, **`-` chat commands don't exist at all**: `-help` is just a normal chat
  message. `/rubedo:` slash commands answer that Rubedo isn't enabled yet.
* It **enables** Rubedo, then runs the **self-check** with a progress bar where every
  step is a real check (so it shows ✔, not "not enabled"), and shows the welcome with
  **Step 2: `/function rubedo/op`**.
* **Step 2** makes you the Owner and puts the **Rubedo GUI diamond in the middle of your
  hotbar** (whatever was there moves to a free slot). If you're already the Owner or an
  Admin when you run Step 1, you get the diamond straight away.
* **Updating?** Worlds that already have an Owner or staff count as enabled, so a
  running server never switches itself off.

**The self-check** (Rubedo checks itself):

* After it's enabled, **Staff and every higher role** see one line when they join
  (after loading), like *"✔ Self-check: all checks passed (8/8)"*, or the problems with
  how to fix them, like *"⚠ Two Rubedo packs are running → remove one"*. Members never see it,
  even if they're game operators (operators only see it while nobody is Owner yet).
* **Rubedo Settings → Self-check** (Staff and up) shows every check, with **Run again**.
  `/function rubedo/start` can be run again any time to check.
* The result is also in the server log.

| Check | What it looks at |
|---|---|
| Scripts | Rubedo is running, and which version |
| Enabled | `/function rubedo/start` has been run |
| Build | Normal or Beta build, and which beta features work |
| Commands | All `/rubedo:` commands loaded (lists any another add-on blocked) |
| Saving | Bans, roles and settings can really be saved |
| Pack items | The Rubedo GUI diamond exists (the behavior pack is complete) |
| Anti-cheat | How many checks are on; warns if nuker, illegal items, crasher, fly or speed is off |
| One pack | Only one Rubedo pack is on |
| Owner | Someone is Owner (otherwise: run `/function rubedo/op`) |
| Resource pack | **Can't be checked**: Minecraft doesn't tell add-ons which resource packs are on. Open the chest GUI: if it looks like a chest, it works |
| Lockdown, Ore Alerts | Shown for your information |

## Admin Log

Alerts only reach staff who are online. The **Admin Log** saves every powerful action,
so nothing done while others were offline goes unnoticed (for example an admin
whitelisting a friend at 3 a.m.).

* **Rubedo Settings → Admin Log** (Staff and up): newest first, *who* did *what* to
  *whom*, when, and the reason. Tap an entry for details, everything that person did,
  or the player's page.
* **What's saved:** bans, unbans, kicks, mutes, unmutes, freezes, sky jail and bringing
  back, anti-cheat whitelists, mining alerts whitelists, survival flying, gamemode
  changes, ender chest wipes, roles (given, made, changed, deleted), lockdown, Auto Mod
  and Nerd Settings changes, Ore Alerts on/off and ore list changes, and clearing the
  ore history or player history. Things the anti-cheat does by itself aren't in it (they're
  in each player's history).
* **Per person:** Staff and higher have an **Admin actions** button on their page in
  Players (and in Player History), showing only what they did.
* It keeps the **newest 200** entries (the oldest drop off by themselves).
* **Only the Owner can clear it**, so nobody can delete what they did. Clearing it is
  itself logged.

## Players and the anti-cheat whitelist

**Rubedo Settings → Players** lists everyone online with their status:

```
Steve
Member · survival · 2 flags · muted · whitelisted (fly + gamemode)
```

Tap a player for their options. You only see the ones you're allowed to use on them:

| Option | Who | Notes |
|---|---|---|
| View inventory / View ender chest | Staff and up | Opens them in the chest GUI |
| Kick, Ban, Mute, Freeze | Staff and up, on players below them | Same rules as the commands. Mute needs the beta build |
| **Sky jail** / Bring back | Staff and up, on players below them | Sends them to 0, 1000, 0 with a reason, far from your builds. They can't move or die up there, and stay after rejoining. Bring back returns them where they were |
| Clear flags | Staff and up | Resets their violation levels |
| **Survival flying** | Admins and up | Lets them fly in survival (double-tap jump) without creative, and the fly check skips them. Minecraft only allows this with `/ability`, which needs **Education Edition** turned on in the world's settings; without it, Rubedo tells you so and nothing changes |
| **Gamemode** | Admins and up | Survival, Creative, Adventure, Spectator. Creative/spectator **whitelist them automatically** (fly + gamemode) until they're set back to survival or adventure |
| **Whitelist** | Admins and up | Auto, Full (asks first) or Off |
| **Wipe ender chest** | Admins and up | Asks first. Also on the chest GUI's ender chest page |

### ⚠️ Giving someone creative: use the menu, not `/gamemode`

Members aren't allowed in creative or spectator unless they're whitelisted:

* **Joining** in creative or spectator: Rubedo quietly puts them in **survival**. No punishment.
* Getting creative or spectator **after joining**: it's cancelled and they're **banned** (1 hour by default).

Minecraft doesn't tell add-ons **who** ran a command, so if an operator types the normal
**`/gamemode creative SomeMember`**, Rubedo can't tell it apart from a hack and **that member
gets banned**. To give a member creative, use **Rubedo Settings → Players → their name →
Gamemode**. It whitelists them for the **fly and gamemode checks only** (every other check
still works), so they can stay in creative, even after rejoining, until you set them back
to survival or adventure. Someone who already had creative before Rubedo was set up is put
in survival on their next join; give it back once from the menu. Staff, Admins and the
Owner aren't affected. To turn the rule off completely: Anti-Cheat Settings → **gamemode**.

### ⚠️ Whitelist safety

| Kind | Skips | How |
|---|---|---|
| **Auto** | only the **fly** and **gamemode** checks. Every other check (hacked items, nuker, reach, killaura, speed, spam) still works | `-whitelist <player> auto`, or automatically when you put someone in creative/spectator from the Players menu |
| **Full** | **every** check | `-whitelist <player> full`, or Players → Whitelist → Full (asks first) |

* A **fully** whitelisted player could use **hacked items, nuker or killaura** and
  Rubedo would do nothing. Only give it to people you completely trust, like builders.
* Only **Admins and up** can whitelist, and only players below them. **Staff and every
  higher role are alerted** every time someone is whitelisted or removed, so nobody can
  quietly whitelist a friend.
* A whitelist **never gives staff powers**: whitelisted players still can't use staff
  commands or the GUI.
* It stays on (also after leaving or a restart) until you turn it off:
  `-whitelist <player> off`. See everyone who has it with `-whitelist`.
* The automatic one (from creative) ends when they're back in survival or adventure,
  however that happens.
* **Wiping an ender chest can't be undone.** It asks first; view their ender chest
  and take anything you want to keep before wiping.

## Chest GUI

The chest GUI from the later Rubedo: player heads in a double chest, click one
to see that player's inventory.

1. Staff run `-gui get` (or `/rubedo:gui get`) to get the **Rubedo GUI** item, a
   glowing diamond that says "Right Click Me". It's also in the creative
   menu, but non-staff lose it automatically.
2. Hold it and right-click (on mobile, tap). The **main menu** opens:
   * **Inventory Viewer**: the player heads (below)
   * **Anti-Cheat Settings**: the checks in categories (movement, combat, blocks, items and players, chat), each with an ON/OFF switch (see below)
   * **Chat**: switch your chat channel (see [Chat channels](#chat-channels-beta-build))
   * **Quick Ban**, **Banned Items** and **Lockdown** (see [below](#lockdown-quick-ban-and-banned-items))
   * **Roles** (name tag, bottom middle): give roles (see [Roles](#roles))
   * **Rubedo Settings** (bottom row, right of Roles): opens the [button menu](#rubedo-settings-and-reports)
3. **Inventory Viewer** shows **a head for every online player**, with their
   gamemode, position and flags.
4. Click a head to see **that player's inventory in the chest**: main inventory,
   hotbar, armor and offhand, with enchants, durability and stack sizes. Use the
   arrow to go back, the clock to refresh and the barrier (or Esc) to close.
5. **Click an item to take it** into your own inventory (the same stack, with
   its enchants, name and durability). Armor and offhand can be taken too.
6. **Put items back in any slot you choose**, two ways:
   * click an **empty slot** in their inventory, then one of **your** items: it
     goes into that slot;
   * or click the **chest button**, then one of your items, then the **slot**
     in their inventory. Picking a slot with the same item adds to that stack.

   Only the main inventory and hotbar can be filled this way, not armor or
   offhand.
7. **Ender chest:** the ender chest button (bottom row) opens their 27 ender
   chest slots. Click an item to take it, or an empty slot and then one of your
   items to put it there. Items move exactly as they are, so a player's enchanted
   gear isn't ruined (the original Rubedo lost enchants and names); hacked items
   are destroyed instead. The anti-cheat also scans ender chests now. It only
   works while the player is online, because the game only loads ender chests
   for online players.

Inventory view layout. Empty slots are coloured glass **panes**, so each section
is easy to see. Row 5 also has a coloured glass **block** for each section:
hover it for a mini map of where that section is. The book in the bottom row
explains it all in-game.

| Row | What | Empty slots |
|---|---|---|
| 1-3 | Main inventory (the 27 inside slots) | magenta glass |
| 4 | Hotbar | white glass |
| 5 | Helmet, chestplate, leggings, boots · offhand | light blue · yellow |
| 6 | Back · help · give items · refresh · player · close | |

Who can move items is set by `GUI_MOVE_ITEMS` in `config.js`: `"staff"`
(default; moving the items of other staff or operators needs an admin),
`"admin"`, or `"off"` (view only). **Admins' items are always view only**, even for
other admins. Every move is logged to the console. If the slot changed since the
chest was drawn, nothing moves and it refreshes. Clicking a **hacked or banned
item** (32k enchants, illegal stacks, banned items) **destroys** it instead of
giving it to you.
`GUI_LEGEND = false` makes empty slots plain light gray; the colours are in
`GUI_LEGEND_COLORS`.

**Anti-Cheat Settings** shows the checks **grouped into categories**, each with how many
of its checks are on (it glows when all of them are):

| Category | Checks |
|---|---|
| **Movement checks** | Fly (with NoFall **[BETA]**, ElytraFly, ground spoof, blink and long teleports **[BETA]**), Speed (with B-hop and V-hop **[BETA]**), Phase, Jesus, Vehicle, Rubber-band **[BETA]** |
| **Combat checks** | Reach, Combat (killaura, autoclicker, GhostHand, Velocity) |
| **Block checks** | Nuker, Fast Break, Placing (with scaffold **[BETA]**), Chest Stealer **[BETA]** |
| **Item and player checks** | Illegal Items (CBE), Crasher, Gamemode, Name Spoof |
| **Chat checks** | Chat Filter, Anti-Spam |

Click a category to open its page (**« Back to categories** takes you back). There, each
check has an icon and a glass pane under it:

* **Glowing (enchanted) icon** = the check is **ON**. No glow = **OFF**. The name
  also says `[ON]` or `[OFF]`.
* **The pane's colour** = what happens to cheaters:

  | Pane | Punishment | Checks (default) |
  |---|---|---|
  | ⬜ white | none: the cheat is just blocked or removed | |
  | 🟨 yellow | mute: the message is blocked, then a mute | chat filter, anti-spam |
  | 🟥 red | kick (they can rejoin) | fly, speed, phase, Jesus, reach, combat, placing, chest stealer, illegal items, name spoof |
  | ⬛ black | ban | crasher, gamemode, nuker |

  The colours follow each check's punishment (set in Rubedo Settings → Auto Mod,
  or `action` in `config.js`), and the bottom row
  has a colour key. Set `GUI_SETTINGS_PANES = "onoff"` for the old green/red
  switches; the colours are in `GUI_ACTION_COLORS`.

The **clock** in the bottom row is **slow mode**: click it to step through off,
3, 5, 10, 30 and 60 seconds between messages (beta build; staff aren't limited).
Spam is caught even with slow mode off. Limits are in `SPAM` in `config.js`.

Hover for what it catches and what happens to cheaters (e.g. "kick at 30
violations"); click the icon or the pane to turn it on or off. **Reset to defaults** undoes all in-game changes. It's the
same setting as `-module <name> <true|false>`; admins are told about every
change and it's logged to the console.

`-gui chest` opens it without the item (it appears once you close chat).

The chest is a form drawn to look like a chest
([Chest-UI](https://github.com/Herobrine643928/Chest-UI)), not a real
container: there are no entities or real items, nobody else can see or use
someone's open GUI, and the only way items move is the take/give clicks above,
done by the script after checking permissions.

Non-staff lose every copy of the GUI item (any slot, offhand or cursor) within
2 ticks, and can't open it.

It needs the resource pack (it draws the chest). The `.mcaddon` contains both
packs. **Only add ONE Rubedo behavior pack** (beta *or* stable) to a world;
Rubedo warns staff in chat if it detects a second copy.

Chest-UI draws items by numeric IDs, which Mojang shifts when items are added.
They're set for **1.26.70**. If icons look wrong (wrong colour or wrong item)
after a Minecraft update, regenerate them from Mojang's data for your version:

```bash
git clone --depth 1 --branch v1.26.70.X --filter=blob:none --sparse \
    https://github.com/Mojang/bedrock-samples.git bs   # tag = your version
(cd bs && git sparse-checkout set metadata/vanilladata_modules)
tools/update-item-ids.py bs/metadata/vanilladata_modules/mojang-items.json v1.26.70.X
./build.sh
```

## Ban, kick and mute examples

Type `-examples` (beta) or `/rubedo:examples` (normal build) in game. Typing a
command wrong also shows an example under the usage line.

| Beta build (chat) | Normal build (slash) |
|---|---|
| `-ban Steve 7 days Using fly hacks` | `/rubedo:ban Steve 7 days "Using fly hacks"` |
| `-ban "Smell of curry" 30 minutes Spamming` | `/rubedo:ban "Smell of curry" 30 minutes Spamming` |
| `-ban Steve` (forever) | `/rubedo:ban Steve` |
| `-kick Steve Please stop griefing` | `/rubedo:kick Steve "Please stop griefing"` |
| `-mute Steve 10 minutes Spamming chat` | (mute needs the beta build) |
| `-unban Steve` / `-unmute Steve` | `/rubedo:unban Steve` |

Time units: seconds, minutes, hours, days, weeks, years. No time means forever.

## Lockdown, Quick Ban and banned items

The GUI's main menu has four more buttons:

* **Quick Ban:** pick a player, a reason (Hacking, Griefing, Spamming, Toxic
  behaviour, Exploiting) and how long (1 hour, 1 day, 7 days, 30 days, forever).
  The inventory page of a player also has **Ban** and **Kick** buttons. Staff can't
  ban or kick other staff; admins can.
* **Banned Players:** everyone who's banned, with the reason, who banned them,
  when, and the time left (a glowing head means forever). Click one, then **YES**
  to unban. Same as `-bans` / `-unban <name>`.
* **Banned Items:** every banned item. Click one to unban it, **Ban an item** to
  pick one from your inventory, or **Reset to defaults**. Red items were banned in
  game, grey ones come from `BANNED_ITEMS` in `config.js`. Changes are saved in the
  world. Staff and creative players are never checked.
* **Lockdown (panic mode), admins only:** asks first, then kicks everyone except
  admins (`Op` tag) and game operators. Anyone else who joins is kicked until an
  admin turns it off (click again, or `-lockdown off`). It stays on after a restart.

## Chat channels (beta build)

Staff can switch where their chat messages go:

| Command | Who sees your messages | Who can use it |
|---|---|---|
| `-chat normal` | everyone | anyone |
| `-chat staff` | staff + admins, as **[Staff] Name: …** | staff, admins |
| `-chat admin` | admins only, as **[Admin] Name: …** | admins |
| `-chat` | toggles between your private channel and normal | staff, admins |

The **Chat** button in the GUI main menu does the same. Your channel is
remembered; if you lose staff/admin you're put back in normal chat. Channel
messages are also logged to the console.

Anti-cheat setting changes (GUI or `-module`) are announced to **admins only**.

## Commands

Every command works three ways:

* **Chat** (beta build), like the original: `-ban "Smell of curry" 20 mins Hes too good`
* **Slash**, with autocomplete: `/rubedo:ban "Smell of curry" 20 minutes "Hes too good"`
* **BDS console**: `rubedo:ban Steve`

**Player names in chat commands fill themselves in** (beta build): type the whole
name (spaces are fine, no quotes needed), just the **start** of it, or 3+ letters
from the middle. For a player called `Talking Ben3117`:

```
-kick Talking Ben3117 griefing     full name, the reason is "griefing"
-kick Talk griefing                 the start of the name
-mute ben31 10 minutes spam         part of the name
```

If what you typed fits more than one player (`Talk` with `Talking Ben3117` and
`Talkative` online), nothing happens: it lists the matches and asks you to type
more. A full name always wins. Offline names (`-unban`, `-deop`) and slash
commands still need the full name; slash commands with spaces need quotes. In
chat, the last text argument (a reason) can be unquoted and takes the rest of
the line. Time units accept `seconds/minutes/hours/
days/weeks/years` and the original short forms (`secs`, `mins`, `hrs`, `d`, `w`…).

**Everyone:**

| Command | Description |
|---|---|
| `-help [page\|command]` (`-?`, `-h`) | Paged command list, or usage for one command |
| `-examples [command]` (`-ex`) | Examples of how to ban, kick and mute (new) |
| `-version` (`-v`) | Version + which beta features are active |
| `-ping` | Server TPS |
| `-test` | Check Rubedo is running |

**Staff only** (non-staff get "Unknown command", like the original):

| Command | Description |
|---|---|
| `-ban <player> [length] [unit] [reason]` | Ban (no length = forever) |
| `-unban <name>` | Unban by name (works offline) |
| `-bans` | List active bans |
| `-kick <player> [reason]` | Kick a player. They can rejoin right away (no timer: for that, use a timed ban like `-ban Steve 10 minutes`) |
| `-lockdown [on\|off\|status]` (`-panic`) | Kick everyone except admins/operators, block joins (admins only) |
| `-banitem [item]` | Ban an item (no item = the one you're holding) |
| `-unbanitem <item>` | Unban an item, also default ones (`minecraft:*_spawn_egg` works) |
| `-slowmode [seconds]` | Seconds everyone must wait between chat messages, `0` = off (beta) |
| `-banneditems` | List banned items |
| `-mute <player> [length] [unit] [reason]` | Mute (beta) |
| `-unmute <name>` / `-mutes` | Unmute / list mutes |
| `-freeze <player> [reason]` / `-unfreeze <player>` | Lock movement |
| `-gui [open\|get\|chest]` (`-settings`) | Open Rubedo Settings (`get`: the chest GUI diamond, `chest`: open the chest GUI) |
| `-report <player> <reason>` | Report a player to staff. **Anyone can use it** |
| `-reports [list\|clear]` | See player reports, or dismiss them all |
| `-role [player] [role]` | See your role or someone's, or give a role. **Anyone can look** |
| `-roles` | Every role and who's online with it |
| `-skyjail [player] [reason]` | Send a player to the sky jail (0, 1000, 0). No player = list who's up there |
| `-unskyjail <player>` | Bring them back to where they were |
| `-whitelist [player] [auto\|full\|off]` (`-exempt`) | Anti-cheat whitelist (admins and up). No player = list. See [Whitelist safety](#%EF%B8%8F-whitelist-safety) |
| `-rolecreate <name> [member\|staff\|admin] [colour]` | Make a custom role (admins and above) |
| `-roledelete <name>` | Delete a custom role |
| `-chat [normal\|staff\|admin]` | Switch your chat channel (see [Chat channels](#chat-channels-beta-build)) |
| `-spectate` | Toggle spectator, restoring your previous gamemode |
| `-inv <player>` | View inventory, armor and enchants |
| `-region add <from_x> <from_z> <to_x> <to_z> [name]` | Protect an area (full height) |
| `-region remove` | Remove the region you're standing in |
| `-region list` | List regions and their permissions |
| `-region permission set <break\|place\|doorsAndSwitches\|openContainers\|useBlocks\|pvp\|explosions> <true\|false>` | Set a switch for the region you're in (easier: Rubedo Settings → Regions) |
| `-flags [player]` | Violation levels + the last 10 flags |
| `-clearflags [player]` | Reset violation levels |
| `-module <name> [true\|false]` | Show or toggle a module |
| `-database <get\|set\|delete\|clear\|list> <table> [key] [value]` (`-db`) | Inspect or edit Rubedo's data (bans, mutes, freezes, regions, settings, items) |
| `-itemdb <savehand\|get\|list\|delete> [id]` | Save the held item (name, lore, enchants, durability) and give copies back later |

Region commands also have flat names (`-regionadd`, `-regionremove`, `-regionlist`,
`-regionperm`), which are the only form for slash commands (`/rubedo:regionadd`).
Commands still work while you're muted, as in the original. Staff command use
is logged to the server console.

Every flag is logged as `[Rubedo] ...` in the server output:
```bash
journalctl -u bedrock -f | grep Rubedo
```

## ⚠️ Warning: illegal items get destroyed

Rubedo **permanently deletes** illegal items. There is no undo. An item is illegal if
it has enchants above the normal max (like a **Knockback 1000 stick** or a 32k
sword), a stack bigger than allowed, a huge name or lore, or is on the banned
items list.

Admins and staff are never checked, so **your own** custom items are safe in
**your** inventory and ender chest. They get destroyed when:

* you **give one to a normal player** (dropping it or through a chest): the
  anti-cheat removes it from their inventory or ender chest. **The GUI won't let
  you:** illegal items are marked "⚠ Illegal item" on the give pages and can't be
  clicked, and it's checked again when you click, so you keep the item;
* you **lose staff/admin** (`-deop`, or the `Op`/`Staff` tag removed): from then
  on your own inventory and ender chest are checked too;
* you **click one in someone's inventory or ender chest in the GUI**: it's
  destroyed instead of given to you.

Creative players aren't checked either, so items are only removed once someone in
survival or adventure has them. To keep a custom item before you deop yourself,
put it in a normal chest: chests placed in the world aren't scanned. (`-itemdb`
can't save it: Minecraft won't restore enchants above the max level, so a
Knockback 1000 stick would come back as a plain stick.)

## Limitations

* **Old ban data isn't migrated.** Rubedo v1 stored bans in scoreboards keyed by
  an internal ID that can't be mapped to players today. Re-ban anyone who needs it.
  Its leftover `deny` blocks at Y -64 under old regions are harmless.
* **Stable build:** no chat commands, mutes, chat channels or chat filter: Minecraft
  only lets add-ons read chat with the Beta APIs. Use the `/rubedo:` slash commands.
  Reach/killaura hits are stopped by cancelling the damage, so the knockback
  still happens.
* **Watchdog cancelling** (beta, on by default like the original) keeps heavy servers'
  scripts alive, but a real infinite loop would then freeze the server instead of
  being stopped. Set `CANCEL_WATCHDOG = false` in `config.js` while you're editing code.
* Script-based anti-cheats can't reliably catch timer, subtle reach, aim assist,
  X-ray or ESP. Pair this with server-authoritative movement.
* **The chest GUI** needs the resource pack. Without it, `-inv <player>` is a
  plain-form fallback.
* Thresholds are tuned to avoid false positives. Watch `/rubedo:flags` for a few
  days and adjust `config.js` for your players.

## Updating for a new Minecraft version (beta build)

Beta APIs only load on the game version they were released for. After a Minecraft
update the beta build stops loading: the content log says the `@minecraft/server`
version isn't found. The fix is usually just version numbers:

1. Find the beta API versions for your game version (e.g. 1.27.0):
   ```bash
   npm view @minecraft/server versions --json | grep 'beta.1.27.0-stable'
   npm view @minecraft/server-ui versions --json | grep 'beta.1.27.0-stable'
   ```
   You get something like `2.14.0-beta.1.27.0-stable`.
2. In `manifest.json`, set the dependencies to the short form: `"2.14.0-beta"` for
   `@minecraft/server`, and the matching `server-ui` beta. Update `min_engine_version`.
3. In `package.json`, set `devDependencies` to the full versions
   (`2.14.0-beta.1.27.0-stable`), then:
   ```bash
   npm install
   npm run check      # typecheck against Mojang's new types + run the test suite
   ./build.sh         # builds dist/*.mcaddon and *.mcpack
   ```
4. `npm run check` points at anything Mojang renamed or removed. Beta features
   that disappear switch to stable fallbacks automatically. `-version` lists any
   that are unavailable.

The stable build doesn't need any of this.

## Development

```
scripts/
  main.js            entry point
  config.js          all settings
  commands.js        command definitions (shared by slash + chat)
  chat.js            "-" commands, mutes, chat filter (beta)
  core/              storage, violations, beta detection, attack hook, item db
  modules/           anti-cheat checks
  moderation/        bans, mutes, freezes, regions, spectate, inventory viewer
  lang/profanity.js  original Rubedo word list
tools/enable-beta-apis.py   turn Beta APIs on/off in level.dat
tests/                      mock Script API + ~180 scenarios, run for both builds (npm test)
build.sh / install.sh
```

## Credits

* Original Rubedo and Smelly API: **Smell of curry**, with contributions from
  **moisesgamingtv9** (anti-fly) and **Visual1mpact** (anti-reach).
  https://github.com/smell-of-curry/rubedo
* Licensed MIT (see `LICENSE`), except the Chest-UI files below.
* Chest GUI form: [Chest-UI](https://github.com/Herobrine643928/Chest-UI) by LeGend077 & Herobrine64
  (pattern function by Aex66), CC BY 4.0. Modified: only the 54-slot layout, no
  furnace or inventory section. See `scripts/gui/chestui/NOTICE.md`.
