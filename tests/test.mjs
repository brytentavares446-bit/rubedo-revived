import { system, world, makePlayer, leave, commands, kickFails, setBlock, setReadOnly, mockFlags } from "@minecraft/server";
import { shown, responses } from "@minecraft/server-ui";
import { STAFF_TAG, VERSION } from "../scripts/config.js";
import { ItemStack } from "@minecraft/server";
const W=console.warn; const logs=[]; console.warn=(m)=>logs.push(String(m));
const reg={cmds:{},enums:{}}; const BETA_MODE=!!process.env.MOCK_BETA; W(BETA_MODE?"=== BETA MODE ===":"=== STABLE MODE ===");
await import("../scripts/main.js");
system.beforeEvents.startup.fire({customCommandRegistry:{registerEnum(n,v){reg.enums[n]=v},registerCommand(c,cb){reg.cmds[c.name]={c,cb}}}});
let ok=true; const expect=(c,m)=>{W((c?"PASS ":"FAIL ")+m); if(!c) ok=false};
const run=(n,f)=>{for(let i=0;i<n;i++){f?.(i);system.step()}};
const { endJoinGrace, isJoining, exempt: exemptFn, getViolations: getV, permLevel: permLevelFn } = await import("../scripts/core/utils.js");
// most tests use players who have finished loading in; joinFresh keeps the join grace
const joinFresh=(p)=>{world.afterEvents.playerSpawn.fire({player:p,initialSpawn:true})};
const join=(p)=>{joinFresh(p); endJoinGrace(p)};
// Command callbacks run read-only: enforce that in the mock to catch illegal writes
const cmd=(name,src,...args)=>{setReadOnly(true); try{ return reg.cmds["rubedo:"+name].cb(src?{sourceType:"Entity",sourceEntity:src,initiator:src}:{sourceType:"Server"},...args) } finally{ setReadOnly(false) } };
const kicked=(n)=>commands.some(c=>c.startsWith(`kick "${n}"`));
// a player whose game is running: turning their head a little every tick (Velocity skips a game that sends nothing)
const turning=(p)=>{ let r=0; p.getRotation=()=>({x:0,y:(r+=1)%360}); return p; };

W(`loaded: ${logs.find(l=>l.includes("loaded"))}`);
expect(Object.keys(reg.cmds).length===44 && Object.keys(reg.enums).length===12 && reg.enums["rubedo:module"].includes("nuker"), `registered ${Object.keys(reg.cmds).length} slash commands + ${Object.keys(reg.enums).length} enums`);
expect(Object.values(reg.cmds).every(({c})=>c.cheatsRequired===false && c.name.startsWith("rubedo:")), "commands namespaced and work without cheats");

const staff=makePlayer("Mod"); staff.addTag(STAFF_TAG);
const op=makePlayer("Owner",{playerPermissionLevel:2});
const bob=makePlayer("Bob"); const eve=makePlayer("Eve"); join(staff); join(op); join(bob); join(eve); run(45);

// ── permissions + op system
expect(cmd("ban",bob,[eve]).status===1, "non-staff can't use /rubedo:ban");
expect(cmd("ban",op,[eve]).status===1, "game operator isn't staff until opped (OPERATORS_ARE_STAFF=false)");
expect(cmd("op",bob,[bob]).status===1 && !bob.hasTag(STAFF_TAG), "normal player can't -op themselves");
const cust=makePlayer("Cust",{playerPermissionLevel:3}); join(cust);
expect(cmd("op",cust,[cust]).status===1, "Custom permission level (3) is NOT treated as operator");
expect(cmd("op",staff,[bob]).status===1, "staff can't op others (STAFF_CAN_OP=false)");
expect(cmd("op",op,[op]).status===1, "a game operator can't -op (needs /function rubedo/op first)");
system.afterEvents.scriptEventReceive.fire({id:"rubedo:op",sourceEntity:op});
expect(op.hasTag("Op") && cmd("bans",op).status===0, "/function rubedo/op makes you an admin (tag Op) with staff commands");
let r0=cmd("op",op,[bob]); run(1);
expect(r0.status===0 && bob.hasTag(STAFF_TAG) && !bob.hasTag("Op"), "admin can -op others (tag Staff, not Op)");
expect(cmd("op",bob,[eve]).status===1, "staff opped with -op can't op others");
expect(cmd("ops",op).message.includes("Owner") && cmd("ops",op).message.includes("Mod") && cmd("ops",op).message.includes("[admin]"), "-ops lists staff and admins");
cmd("deop",op,"Bob"); run(1); expect(!bob.hasTag(STAFF_TAG), "-deop removes staff");
bob.addTag(STAFF_TAG); bob.removeTag(STAFF_TAG); run(200);
expect(!cmd("ops",op).message.includes("Bob"), "/tag remove keeps the staff list in sync");
expect(cmd("op",null,[cust]).status===0, "console can op"); run(1);
expect(cust.hasTag(STAFF_TAG), "console op applied");
cmd("deop",op,"Cust"); run(1);
const op2=makePlayer("OpTwo",{playerPermissionLevel:2}); join(op2);
system.afterEvents.scriptEventReceive.fire({id:"rubedo:op",sourceEntity:op2});
expect(op2.hasTag("Op"), "/function rubedo/op works for anyone allowed to run it");
system.afterEvents.scriptEventReceive.fire({id:"rubedo:deop",sourceEntity:op2});
expect(!op2.hasTag("Op") && !op2.hasTag(STAFF_TAG), "/function rubedo/deop removes it");
{ const cr=makePlayer("CreativeTester",{playerPermissionLevel:2}); join(cr); system.afterEvents.scriptEventReceive.fire({id:"rubedo:op",sourceEntity:cr}); cr.gm="Creative"; run(2);
  system.afterEvents.scriptEventReceive.fire({id:"rubedo:deop",sourceEntity:cr}); run(30);
  expect(cr.gm==="Survival" && cr.msgs.some(m=>m.includes("Switched you to survival")) && !logs.some(l=>l.includes("CreativeTester failed gamemode")) && !cr.hasTag("Op"), "/function rubedo/deop in creative puts you in survival first (no gamemode ban)");
  leave(cr); }
cmd("op",op,[op2]); run(1);
leave(op2); cmd("deop",op,"optwo"); run(1);
const op2b=makePlayer("OpTwo",{playerPermissionLevel:2}); op2b.addTag(STAFF_TAG); join(op2b);
expect(!op2b.hasTag(STAFF_TAG), "-deop works on offline players (removed on join)");
leave(op2b); leave(cust);
// staff can't punish admins / other staff
commands.length=0; let rp=cmd("ban",staff,[op]); run(2);
expect(!kicked("Owner") && rp.message.includes("only Rubedo admins"), "staff can't ban an admin");
// ── ban
let r=cmd("ban",staff,[eve],30,"minutes","x-ray"); run(2);
expect(r.status===0 && kicked("Eve"), "staff ban kicks player: "+r.message);
expect(commands.find(c=>c.startsWith('kick "Eve"')).includes("x-ray"), "kick screen shows reason");
commands.length=0; leave(eve); const eve2=makePlayer("Eve"); join(eve2); run(2);
expect(kicked("Eve"), "banned player kicked again on rejoin");
expect(cmd("bans",op).message.includes("Eve"), "/rubedo:bans lists ban");
cmd("unban",null,"eve"); run(1); commands.length=0; run(101);
expect(!kicked("Eve"), "console /rubedo:unban (case-insensitive) lifts ban");
// expiry
cmd("ban",op,[eve2],1,"seconds"); run(3); commands.length=0;
const realNow=Date.now; Date.now=()=>realNow()+5000; run(101); Date.now=realNow;
expect(!kicked("Eve"), "temp ban expires");
// host can't be kicked -> ban lifted
const host=makePlayer("Host"); kickFails.add("Host"); join(host); cmd("ban",staff,[host]); run(2);
expect(!world.getDynamicPropertyIds().some(k=>k.startsWith("rubedo:bans:") && k.includes("id-Host")), "ban removed when kick fails (world host)");

// ── freeze
cmd("freeze",staff,[bob],"suspicious"); run(1);
expect(bob.inputPermissions.isPermissionCategoryEnabled(2)===false, "freeze disables movement input");
bob.location={x:10.5,y:64,z:10.5}; run(20);
expect(Math.abs(bob.location.x-0.5)<0.01, "frozen player teleported back");
cmd("unfreeze",staff,[bob]); run(1);
expect(bob.inputPermissions.isPermissionCategoryEnabled(2)===true, "unfreeze restores movement");

// ── regions
expect(cmd("regionadd",staff,-10,-10,10,10,"Nope").status===1, "Staff can't make regions with the command (Admins and up, like the menu)");
cmd("regionadd",op,-10,-10,10,10,"Spawn"); run(1);
expect(cmd("regionlist",staff).message.includes("Spawn") && !cmd("regionlist",staff).message.includes("Nope"), "region created + listed");
let e=world.beforeEvents.playerBreakBlock.fire({player:bob,block:{typeId:"minecraft:stone",location:{x:2,y:63,z:2},getTags:()=>[]},dimension:{id:"minecraft:overworld"},cancel:false});
expect(e.cancel, "non-staff can't break blocks in region");
bob.location={x:14.5,y:64,z:0.5}; e=world.beforeEvents.playerBreakBlock.fire({player:bob,block:{typeId:"minecraft:stone",location:{x:15,y:63,z:1},getTags:()=>[]},dimension:{id:"minecraft:overworld"},cancel:false});
expect(!e.cancel, "breaking outside region allowed"); bob.location={x:0.5,y:64,z:0.5};
const ib=(id,x=1)=>world.beforeEvents.playerInteractWithBlock.fire({player:bob,block:{typeId:id,location:{x,y:64,z:1},dimension:{id:"minecraft:overworld"}},isFirstEvent:true,cancel:false}).cancel;
expect(!ib("minecraft:oak_door") && !ib("minecraft:chest") && ib("minecraft:stone"), "doors/chests usable, placing blocked in region");
bob.location={x:1.5,y:64,z:1.5};
cmd("regionperm",op,"openContainers",false); run(1);
{ const ol=op.location; op.location={x:1.5,y:64,z:1.5}; cmd("regionperm",op,"openContainers",false); run(1); op.location=ol; }
expect(ib("minecraft:chest"), "regionperm openContainers=false blocks chests");
const blocksX=[{location:{x:1,y:64,z:1}},{location:{x:40,y:64,z:40}}]; let kept;
world.beforeEvents.explosion.fire({dimension:{id:"minecraft:overworld"},getImpactedBlocks:()=>blocksX,setImpactedBlocks(b){kept=b}});
expect(kept?.length===1 && kept[0].location.x===40, "explosions don't break region blocks");
if(!BETA_MODE){ bob.location={x:1.5,y:64,z:1.5}; const hb=world.beforeEvents.entityHurt.fire({hurtEntity:bob,damageSource:{damagingEntity:eve2,cause:"entityAttack"},damage:6,cancel:false});
expect(hb.cancel, "stable 2.10: PvP damage cancelled in no-pvp region"); }
staff.location={x:0.5,y:64,z:0.5}; bob.location={x:0.5,y:64,z:0.5};

// ── examples + kick (both builds)
{
  const P=BETA_MODE?"-":"/rubedo:";
  const ex=cmd("examples",staff).message;
  expect(ex.includes(`${P}ban Steve 7 days `) && ex.includes(`${P}kick Steve `) && ex.includes(`${P}mute Steve 10 minutes `), "examples show ban, kick and mute with the right prefix");
  expect(ex.includes(BETA_MODE?'-ban "Smell of curry" 30 minutes Spamming':'/rubedo:ban "Smell of curry" 30 minutes Spamming'), "examples quote names with spaces");
  if(!BETA_MODE) expect(ex.includes('/rubedo:kick Steve "Please stop griefing"') && ex.includes("needs the beta build"), "stable: slash examples quote the reason, mute marked beta");
  else expect(ex.includes("-kick Steve Please stop griefing"), "beta: chat examples don't need quotes for the reason");
  expect(cmd("examples",staff,"kick").message.includes("Usage:"), "examples <command> shows usage + examples");
  const kv=makePlayer("Kicky"); join(kv); run(1); commands.length=0;
  const kr=cmd("kick",staff,[kv],"Griefing"); run(2);
  expect(kr.status===0 && commands.some(c=>c.startsWith('kick "Kicky"') && c.includes("Griefing")), "staff can kick a player with a reason");
  const ks=makePlayer("KickStaff"); ks.addTag(STAFF_TAG); join(ks); run(1); commands.length=0;
  cmd("kick",staff,[ks]); run(2);
  expect(!commands.some(c=>c.startsWith('kick "KickStaff"')), "staff can't kick other staff");
}

// ── gamemode
{
  const gc=makePlayer("GmCheat"); join(gc); run(2);
  e=world.beforeEvents.playerGameModeChange.fire({player:gc,toGameMode:"Creative",fromGameMode:"Survival",cancel:false}); run(5);
  expect(e.cancel && kicked("GmCheat"), "a member who gets creative after joining: cancelled and banned");
  // joining in creative: quietly put in survival, no punishment
  const jc=makePlayer("JoinCreative"); jc.gm="Creative";
  e=world.beforeEvents.playerGameModeChange.fire({player:jc,toGameMode:"Creative",fromGameMode:"Survival",cancel:false});
  expect(!e.cancel, "while loading in, Minecraft may set their gamemode");
  run(25);
  expect(jc.gm==="Survival" && !kicked("JoinCreative") && !getV(jc).gamemode, "a member who joins in creative is set to survival, not punished");
  joinFresh(jc); jc.gm="Spectator"; run(25);
  expect(jc.gm==="Survival" && !kicked("JoinCreative") && jc.msgs.some(m=>m.includes("You joined in")), "still in join grace: set to survival again with a message, no punishment");
  endJoinGrace(jc); run(2); jc.gm="Creative"; run(25);
  expect(jc.gm==="Survival" && kicked("JoinCreative"), "creative again after joining: banned");
  // a player that isn't readable yet (still loading) doesn't throw
  const ghost=makePlayer("Ghost"); ghost.isValid=false; ghost.hasTag=()=>{throw new Error("InvalidEntityError")};
  let threw=false; try{ exemptFn(ghost,"gamemode"); permLevelFn(ghost); }catch{ threw=true; }
  expect(!threw && exemptFn(ghost,"gamemode") && permLevelFn(ghost)===0, "a player still loading in: no error, checked again later");
  world.beforeEvents.playerGameModeChange.fire({player:ghost,toGameMode:"Creative",fromGameMode:"Survival",cancel:false});
  for (const p of [gc,jc,ghost]) leave(p);
}
e=world.beforeEvents.playerGameModeChange.fire({player:staff,toGameMode:"Creative",fromGameMode:"Survival",cancel:false});
expect(!e.cancel, "staff may switch to creative");
cmd("spectate",staff); run(1); const was=staff.gm; cmd("spectate",staff); run(1);
expect(was==="Spectator" && staff.gm==="Survival", "/rubedo:spectate toggles and restores gamemode");

// ── nameSpoof
for(const n of ["Bad;Name","x","§c§k§m§A§r§cToolbox Gamer§k§mA§r","Cool Name1234","Steve","Jo","2Fast4U","राहुल","สมชาย"]){ const p=makePlayer(n); join(p); }
run(1);
expect(kicked("Bad;Name") && kicked("x") && !kicked("Cool Name1234") && !kicked("Steve"), "nameSpoof: invalid names kicked, valid kept");
expect(!kicked("Jo") && !kicked("2Fast4U") && !kicked("राहुल") && !kicked("สมชาย"), "nameSpoof: real gamertags aren't kicked: 2 letters, starting with a number, Hindi and Thai (accent marks)");
for(const n of ["Jo","2Fast4U","राहुल","สมชาย"]) leave(world.getPlayers({name:n})[0]);
expect(commands.some(c=>c.includes("Toolbox")), "Toolbox spoof name kicked");

// ── nuker
const miner=makePlayer("Miner"); miner.location={x:100.5,y:64,z:100.5}; let cancelled=0; for(let i=0;i<10;i++){ const ev2=world.beforeEvents.playerBreakBlock.fire({player:miner,block:{typeId:"minecraft:dirt",location:{x:100+(i%3),y:63,z:100},getTags:()=>[]},dimension:{id:"minecraft:overworld"},cancel:false}); if(ev2.cancel) cancelled++; }
expect(cancelled===9, `nuker: ${cancelled}/10 instant breaks cancelled before breaking`);
e=world.beforeEvents.playerBreakBlock.fire({player:bob,block:{typeId:"minecraft:bedrock",location:{x:100,y:0,z:100},getTags:()=>[]},dimension:{id:"minecraft:overworld"},cancel:false});
expect(e.cancel, "breaking bedrock cancelled");
{ const { MODULES } = await import("../scripts/config.js");
  expect(MODULES.nuker.action==="ban" && !MODULES.nuker.banMinutes, "nuker bans (forever) by default, it's too dangerous for a kick"); }

// ── locked until /function rubedo/start (Step 1), then /function rubedo/op (Step 2)
{
  const { isSetUp } = await import("../scripts/core/setup.js");
  const { db_settings } = await import("../scripts/core/db.js");
  const tick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
  expect(isSetUp() && logs.some(l=>l.includes("Existing setup found")), "a world that already has staff counts as unlocked (updating never locks a running server)");
  // a brand-new world: not enabled
  (await import("../scripts/core/unlock.js")).relock();
  let r=cmd("ban",op,[bob],1,"minutes","x");
  expect(r.status===1 && r.message.includes("/function rubedo/start") && r.message.includes("isn't enabled") && !kicked("Bob"), "not enabled: /rubedo: commands say to run /function rubedo/start first");
  if (BETA_MODE) { const ce=world.beforeEvents.chatSend.fire({sender:op,message:"-help",cancel:false}); run(2);
    expect(!ce.cancel && !op.msgs.some(m=>m.includes("Rubedo Revived Commands")), "not enabled: '-help' isn't a command at all, it's just normal chat"); }
  expect(cmd("bans",null).status===0, "the server console isn't locked");
  const rg=cmd("gui",op);
  const m0=op.msgs.length; world.afterEvents.itemUse.fire({source:op,itemStack:new ItemStack("rubedo:gui")}); run(2); await tick(3);
  expect(rg.status===1 && rg.message.includes("isn't enabled") && op.msgs.slice(m0).some(m=>m.includes("isn't enabled")), "not enabled: -gui and the GUI diamond say so");
  const nop=makePlayer("NewOp",{playerPermissionLevel:2}); nop.isOnGround=false; joinFresh(nop); run(100);
  system.afterEvents.scriptEventReceive.fire({id:"rubedo:op",sourceEntity:nop}); run(2);
  expect(!nop.hasTag("Op") && nop.msgs.some(m=>m.includes("isn't enabled")), "not enabled: /function rubedo/op waits until Step 1 is done");
  // like the original Rubedo: the anti-cheat is off too until Step 1
  const bad=makePlayer("LockedHacker"); bad.location={x:5000,y:64,z:5000}; join(bad); run(2);
  const ev=world.beforeEvents.playerBreakBlock.fire({player:bad,block:{typeId:"minecraft:bedrock",location:{x:5000,y:0,z:5000},getTags:()=>[]},dimension:{id:"minecraft:overworld"},cancel:false});
  expect(!ev.cancel, "not enabled: the anti-cheat is off too, like the original Rubedo");
  // the reminder waits until they've loaded in (slow device / slow internet)
  expect(!nop.msgs.some(m=>m.includes("Step 1")), "no reminder while they're still loading (floating, under 30 s)");
  nop.isOnGround=true; run(500);
  expect(nop.msgs.some(m=>m.includes("NOT enabled") && m.includes("Step 1") && m.includes("/function rubedo/start")) && !nop.titles.some(t=>t.subtitle?.includes("Step 1")) && !nop.actionbars.some(a=>a.includes("Step 1")), "once loaded: 'Rubedo is NOT enabled yet! Step 1' in chat only (no title or action bar)");
  expect(!bob.msgs.some(m=>m.includes("Step 1")) && !bad.msgs.some(m=>m.includes("Step 1")), "members don't get it");
  const n1=nop.msgs.filter(m=>m.includes("Step 1")).length; leave(nop); const nop2=makePlayer("NewOp",{playerPermissionLevel:2}); join(nop2); run(300);
  expect(nop2.msgs.some(m=>m.includes("Step 1")), "it repeats every join until it's done");
  const r10=nop2.msgs.filter(m=>m.includes("NOT enabled")).length; run(12000);
  expect(nop2.msgs.filter(m=>m.includes("NOT enabled")).length===r10+1, "…and every 10 minutes while they're on");
  expect(!bob.msgs.some(m=>m.includes("NOT enabled")), "members don't get the 10-minute reminder");
  // Step 1
  const before=op.msgs.length;
  system.afterEvents.scriptEventReceive.fire({id:"rubedo:start",sourceEntity:op});
  run(15*6);
  const mid=op.msgs.slice(before);
  expect(mid.some(m=>m.includes("✔") && m.includes("Commands")) && mid.some(m=>m.includes("Saving")) && mid.some(m=>m.includes("✔") && m.includes("Enabled") && m.includes("/function rubedo/start is currently running")) && !mid.some(m=>m.includes("isn't enabled")) && !mid.some(m=>m.includes("0/12")), "/function rubedo/start enables Rubedo first, then the self-check shows ✔ (no false 'not enabled' or '0 checks on')");
  run(15*14);
  const out=op.msgs.slice(before).join("\n");
  expect(isSetUp() && out.includes("Worlds") && out.includes("Step 2") && out.includes("/function rubedo/op") && op.titles.some(t=>t.title.includes("enabled")), "…then Rubedo is enabled, with the welcome and Step 2: /function rubedo/op");
  expect(op.inv[4]?.typeId==="rubedo:gui" && out.includes("middle of your hotbar"), "an Owner/Admin running Step 1 gets the GUI diamond in the middle of their hotbar right away");
  expect(out.includes("all checks passed"), "right after Step 1: all checks passed");
  { const ev2=world.beforeEvents.playerBreakBlock.fire({player:bad,block:{typeId:"minecraft:bedrock",location:{x:5000,y:0,z:5000},getTags:()=>[]},dimension:{id:"minecraft:overworld"},cancel:false});
    expect(ev2.cancel, "now the anti-cheat is on (breaking bedrock is cancelled)"); }
  expect(out.includes("Resource pack") && out.includes("chest GUI"), "the resource pack can't be checked, so it explains how to check it yourself");
  run(2); const n=op.msgs.length; run(60);
  expect(op.msgs.length===n, "it stops after one run (no repeating messages)");
  expect(cmd("bans",op).status===0, "unlocked: commands work");
  // an operator who isn't staff yet: Step 1 tells them Step 2; /function rubedo/op gives the diamond
  // (this world already has an Owner, so turn off "take operator away from Members" for this part)
  const LIVEc=(await import("../scripts/config.js")).LIVE; LIVEc.deopMembers=false; nop2.playerPermissionLevel=2;
  const s1=nop2.msgs.length; system.afterEvents.scriptEventReceive.fire({id:"rubedo:start",sourceEntity:nop2}); run(15*16);
  expect(!nop2.inv[4] && nop2.msgs.slice(s1).some(m=>m.includes("Next") && m.includes("/function rubedo/op") && m.includes("GUI diamond")), "not Owner/Admin yet: Step 1 says 'Next: /function rubedo/op to get the GUI diamond'");
  const held=new ItemStack("rubedo:gui"); nop2.inv[6]=held; run(4);
  const m2=nop2.msgs.length; world.afterEvents.itemUse.fire({source:nop2,itemStack:held}); run(2); await tick(3);
  expect(nop2.inv[6]===held && nop2.msgs.slice(m2).some(m=>m.includes("Step 2") && m.includes("/function rubedo/op")), "an operator holding the diamond before Step 2 keeps it; using it says run /function rubedo/op");
  nop2.inv[6]=undefined; nop2.inv[4]=new ItemStack("minecraft:stone");
  system.afterEvents.scriptEventReceive.fire({id:"rubedo:op",sourceEntity:nop2}); run(2);
  expect(nop2.hasTag("Op") && nop2.inv[4]?.typeId==="rubedo:gui" && nop2.inv.some((x,i)=>i!==4 && x?.typeId==="minecraft:stone"), "Step 2: /function rubedo/op puts the GUI diamond in the middle of the hotbar (what was there moves)");
  system.afterEvents.scriptEventReceive.fire({id:"rubedo:deop",sourceEntity:nop2}); run(1);
  LIVEc.deopMembers=true;
  // after unlocking, the self-check shows by itself when an admin joins (after loading)
  const lateAdmin=makePlayer("LateAdmin"); lateAdmin.addTag("Op"); join(lateAdmin); run(300);
  expect(lateAdmin.msgs.some(m=>m.includes("Self-check")), "after unlocking, Owners/Admins see the self-check when they join");
  system.afterEvents.scriptEventReceive.fire({id:"rubedo:start"});
  expect(logs.some(l=>l.includes("set up from the console")) && logs.some(l=>l.includes("Self-check")), "console: can run Step 1 too, and the self-check is in the server log");
  const { runChecks, summary } = await import("../scripts/core/selfcheck.js");
  db_settings.set("module.nuker", false);
  const c=runChecks();
  expect(summary(c).includes("1 problem") && c.some(x=>x.status==="warn" && x.name==="Anti-cheat" && x.fix.includes("Auto Mod")), "nuker off → ⚠ 1 problem, with how to fix it");
  db_settings.delete("module.nuker");
  expect(c.some(x=>x.name==="Pack items" && x.status==="ok") && c.some(x=>x.name==="Saving" && x.status==="ok") && c.some(x=>x.name==="Enabled" && x.status==="ok"), "it really checks saving, the pack's items and that Rubedo is enabled");
  leave(nop2); leave(bad); leave(lateAdmin);
}

// ── cbe
const mk=(typeId,extra={})=>({typeId,amount:1,maxAmount:64,getLore:()=>[],getComponent:()=>undefined,...extra});
bob.inv[1]=mk("minecraft:creeper_spawn_egg"); bob.inv[2]=mk("minecraft:axolotl_bucket",{maxAmount:1}); bob.inv[3]=mk("minecraft:diamond_sword",{maxAmount:1,getComponent:()=>({getEnchantments:()=>[{type:{id:"sharpness",maxLevel:5},level:255}]})});
bob.inv[4]=mk("minecraft:dirt",{nameTag:"A".repeat(200)});
world.afterEvents.playerInventoryItemChange.fire({player:bob});
expect(!bob.inv[1] && bob.inv[2] && !bob.inv[3] && !bob.inv[4], "cbe: spawn egg, 32k sword, crash name removed; axolotl bucket kept");
// banned items, editable in game
{
  const scan=()=>world.afterEvents.playerInventoryItemChange.fire({player:bob});
  expect(cmd("banitem",bob,"tnt").status===1, "players can't ban items");
  cmd("banitem",staff,"tnt"); run(1);
  bob.inv[5]=mk("minecraft:tnt"); scan();
  expect(!bob.inv[5] && staff.msgs.at(-1).includes("Banned item §fminecraft:tnt"), "-banitem tnt: TNT is removed from players");
  cmd("banitem",staff,"tnt"); run(1);
  expect(staff.msgs.at(-1).includes("already banned"), "banning twice says it's already banned");
  cmd("unbanitem",staff,"minecraft:tnt"); run(1);
  bob.inv[5]=mk("minecraft:tnt"); scan();
  expect(bob.inv[5], "-unbanitem tnt: TNT allowed again");
  cmd("unbanitem",staff,"barrier"); run(1);
  bob.inv[6]=mk("minecraft:barrier"); scan();
  expect(bob.inv[6], "default bans can be lifted (barrier)");
  cmd("unbanitem",staff,"minecraft:*_spawn_egg"); run(1);
  bob.inv[7]=mk("minecraft:pig_spawn_egg"); scan();
  expect(bob.inv[7], "wildcard unban: spawn eggs allowed");
  cmd("banitem",staff,"pig_spawn_egg"); run(1); bob.inv[8]=mk("minecraft:cow_spawn_egg"); scan();
  expect(!bob.inv[7] && bob.inv[8], "one item can be banned again inside a lifted wildcard");
  const list=cmd("banneditems",staff).message;
  expect(list.includes("pig_spawn_egg") && list.includes("Unbanned defaults: §fbarrier, *_spawn_egg"), "-banneditems lists in-game bans and lifted defaults");
  staff.inv[0]=mk("minecraft:elytra",{maxAmount:1}); staff.selectedSlotIndex=0; cmd("banitem",staff); run(1);
  bob.inv[9]=mk("minecraft:elytra",{maxAmount:1}); scan();
  expect(!bob.inv[9] && staff.inv[0], "-banitem with no item bans the held item (staff keep theirs)");
  const { resetItemBans } = await import("../scripts/core/itembans.js"); resetItemBans();
  bob.inv[6]=mk("minecraft:barrier"); bob.inv[8]=mk("minecraft:cow_spawn_egg"); bob.inv[9]=mk("minecraft:elytra",{maxAmount:1}); scan();
  expect(!bob.inv[6] && !bob.inv[8] && bob.inv[9], "reset: back to the config.js list");
  staff.inv[0]=undefined; for(const i of [5,6,7,8,9]) bob.inv[i]=undefined;
}
let removed=false; world.afterEvents.entitySpawn.fire({entity:{typeId:"minecraft:command_block_minecart",remove(){removed=true}}});
expect(removed, "command block minecart removed on spawn");

// ── crasher
const cr=makePlayer("Crashy"); join(cr); run(45); cr.location={x:30000000,y:64,z:0.5}; run(3);
expect(world.getDynamicPropertyIds().some(k=>k==="rubedo:bans:id-Crashy"), "crasher: player at 30M coords banned");

// ── movement + module toggle
const sp=makePlayer("Speedy"); join(sp); run(45);
run(60,()=>{sp.location={...sp.location,z:sp.location.z+0.9}});
expect(logs.some(l=>l.includes("Speedy failed speed")) && sp.tp>0, "speed flagged + set back");
const fl=makePlayer("Flyer"); join(fl); run(45); fl.isOnGround=false; run(15,()=>{fl.location={...fl.location,y:fl.location.y+0.3}});
expect(logs.some(l=>l.includes("Flyer failed fly")), "fly flagged");
cmd("module",staff,"speed",false); run(1);
const sp2=makePlayer("Speedy2"); join(sp2); run(45); run(60,()=>{sp2.location={...sp2.location,z:sp2.location.z+0.9}});
expect(!logs.some(l=>l.includes("Speedy2 failed speed")), "/rubedo:module speed false disables check");
expect(cmd("module",staff,"speed").message.includes("off"), "module status shows off");

// ── auto punishment (speed VL 40 -> kick) & alerts
cmd("module",staff,"speed",true); run(1); commands.length=0;
run(600,()=>{sp.location={...sp.location,z:sp.location.z+0.9}});
expect(kicked("Speedy"), "persistent speeder auto-kicked at VL threshold");
expect(staff.msgs.some(m=>m.includes("failed")) && op.msgs.some(m=>m.includes("failed")), "staff tag + operators get alerts");
expect(!bob.msgs.some(m=>m.includes("failed")), "regular players don't get alerts");

// ── inv / flags
cmd("inv",staff,[bob]); run(1);
expect(shown.some(s=>s.title.includes("Bob") && s.body.includes("axolotl")), "/rubedo:inv opens inventory form");
expect(cmd("inv",null,[bob]).message.includes("axolotl"), "/rubedo:inv works from console");
expect(cmd("flags",staff).message.includes("Recent flags"), "/rubedo:flags shows log");
if(!BETA_MODE) expect(cmd("mute",staff,[bob]).status===1, "stable: mute explains it needs beta chat API");
// ── chat spam + slow mode
if (BETA_MODE) {
  const say=(p,message)=>{setReadOnly(true); try{ return world.beforeEvents.chatSend.fire({sender:p,message,cancel:false}) } finally{ setReadOnly(false) }};
  const { getMute } = await import("../scripts/moderation/mute.js");
  const sp=makePlayer("Spammer"); join(sp); run(1);
  const res=[]; for(let i=0;i<3;i++) res.push(say(sp,`hello number ${i}`).cancel);
  expect(res.every(c=>!c), "normal chatting isn't blocked (no timer by default)");
  let c=say(sp,"one more"); run(1);
  expect(c.cancel && sp.msgs.at(-1).includes("too fast"), "a 4th message within 1 second: blocked as spam");
  say(sp,"again"); say(sp,"and again"); run(2);
  expect(getMute(sp) && sp.msgs.some(m=>m.includes("You have been muted for 1m") && m.includes("#1") && m.includes("Next time: 2m")), "after 3 spam warnings: muted for 1 minute (spam mute #1, next 2m)");
  expect(staff.msgs.some(m=>m.includes("Spammer§c was muted") && m.includes("spam #1")), "staff are told about the auto mute");
  c=say(sp,"hi"); run(1);
  expect(c.cancel && sp.msgs.at(-1).includes("muted"), "muted players can't chat");
  {
    // spam mutes get longer each time: 1m 2m 3m 5m 8m 14m 30m 1h forever
    const H=await import("../scripts/moderation/history.js");
    const { spamMuteMinutes, spamStepsText } = await import("../scripts/moderation/spam.js");
    const { parseMuteSteps } = await import("../scripts/core/nerd.js");
    const { unmute } = await import("../scripts/moderation/mute.js");
    expect([1,2,3,4,5,6,7,8,9,10].map(spamMuteMinutes).join()==="1,2,3,5,8,14,30,60,0,0" && spamStepsText().endsWith("forever"), "spam mute steps: 1, 2, 3, 5, 8, 14, 30 min, 1 hour, then forever");
    expect(JSON.stringify(parseMuteSteps("1m, 5m 1h forever"))==="[1,5,60,0]" && !parseMuteSteps("banana") && !parseMuteSteps(""), "Nerd Settings: typed mute steps are checked");
    const spamOnce=(p)=>{ unmute(p.name); for(let i=0;i<6;i++) say(p,`burst ${i} ${Math.random()}`); run(2); };
    spamOnce(sp);
    expect(getMute(sp)?.length===120_000 && sp.msgs.some(m=>m.includes("muted for 2m") && m.includes("#2")), "2nd spam mute: 2 minutes");
    expect(H.spamMutesOf(sp.id)===2 && !H.spamMutesSticky(sp.id), "under 8 minutes: the count can still reset");
    // 24 hours later with no spam mute: back to the start
    const realNow=Date.now; Date.now=()=>realNow()+25*3600_000;
    expect(H.spamMutesOf(sp.id)===0, "a day with no spam mute (never reached 8 minutes): back to 1 minute");
    Date.now=realNow;
    spamOnce(sp); spamOnce(sp); spamOnce(sp);
    expect(H.spamMutesOf(sp.id)===5 && getMute(sp)?.length===8*60_000 && H.spamMutesSticky(sp.id), "the 5th spam mute is 8 minutes: from now on the count stays");
    Date.now=()=>realNow()+48*3600_000;
    expect(H.spamMutesOf(sp.id)===5, "reached 8 minutes: a day later it still hasn't reset");
    Date.now=realNow;
    for(let i=0;i<4;i++) spamOnce(sp);
    expect(H.spamMutesOf(sp.id)===9 && getMute(sp) && getMute(sp).expire===null && sp.msgs.some(m=>m.includes("muted forever")), "after 1 hour comes a permanent mute");
    expect(H.resetSpamMutes(sp.id) && H.spamMutesOf(sp.id)===0, "Reset spam mutes: they start at 1 minute again");
    let k=sp.msgs.length; unmute(sp.name); run(2);
    expect(sp.msgs.slice(k).some(m=>m.includes("your chat has been given back")), "unmuted: they're told their chat has been given back");
    spamOnce(sp); k=sp.msgs.length;
    const realNow2=Date.now; Date.now=()=>realNow2()+2*3600_000; run(25); Date.now=realNow2;
    expect(sp.msgs.slice(k).some(m=>m.includes("Your mute is over: your chat has been given back")) && !getMute(sp), "a mute running out: they're told right away");
    run(25); expect(sp.msgs.slice(k).filter(m=>m.includes("given back")).length===1, "told only once");
  }
  const rp=makePlayer("Repeater"); join(rp); run(1);
  const { checkSpam } = await import("../scripts/moderation/spam.js");
  const t0=Date.now()+60_000; const msgsAt=["buy my stuff","BUY MY STUFF!!","buy my stuff","Buy my stuff"].map((m,i)=>checkSpam(rp,m,t0+i*2000));
  expect(!msgsAt[0] && !msgsAt[1] && !msgsAt[2] && msgsAt[3]?.includes("same message"), "the same message 4 times in a row (2s apart) is blocked; 3 is fine");
  const rq=makePlayer("Patient"); join(rq); run(1);
  const slowRepeats=[0,15,30,45].map((sec)=>checkSpam(rq,"good morning",t0+sec*1000));
  expect(slowRepeats.every(r=>!r), "repeating a message with 10+ seconds between is fine");
  const fastOk=[0,400,800].map((ms)=>checkSpam(rq,`msg ${ms}`,t0+100_000+ms));
  expect(fastOk.every(r=>!r), "3 quick messages in a second are fine");
  const sl=makePlayer("Slowpoke"); join(sl); run(1);
  cmd("slowmode",staff,5); run(1);
  expect(staff.msgs.slice(-4).some(m=>m.includes("Slow mode on: §f5s")), "-slowmode 5 turns slow mode on");
  const a1=say(sl,"first"); const a2=say(sl,"second"); run(1);
  expect(!a1.cancel && a2.cancel && sl.msgs.at(-1).includes("wait"), "slow mode: second message within 5s is blocked");
  const s1=say(staff,"staff one"); const s2=say(staff,"staff two");
  run(1); expect((!s1.cancel||staff.msgs.some(m=>m.includes("<Mod> staff one"))) && (!s2.cancel||staff.msgs.some(m=>m.includes("<Mod> staff two"))), "staff aren't limited by slow mode");
  expect(cmd("slowmode",staff).message.includes("5s"), "-slowmode shows the current setting");
  cmd("slowmode",staff,0); run(1);
  const a3=say(sl,"third"); expect(!a3.cancel, "-slowmode 0 turns it off");
  // partial player names in chat commands
  const tb=makePlayer("Talking Ben3117"); join(tb); run(1);
  const lastStaff=()=>staff.msgs.slice(-4).join("\n");
  commands.length=0; say(staff,"-kick Talking Ben3117 griefing"); run(2);
  expect(commands.some(c=>c.startsWith('kick "Talking Ben3117"') && /Reason: §fgriefing$/.test(c)), "full name with a space, no quotes needed: the reason isn't eaten");
  commands.length=0; say(staff,"-kick Talk spamming"); run(2);
  expect(commands.some(c=>c.startsWith('kick "Talking Ben3117"') && c.includes("spamming")), "-kick Talk finds Talking Ben3117");
  commands.length=0; say(staff,"-kick talking b"); run(2);
  expect(commands.some(c=>c.startsWith('kick "Talking Ben3117"')), "the start of a name with a space works too");
  say(staff,"-mute ben31 10 minutes spam"); run(2);
  { const { getMute } = await import("../scripts/moderation/mute.js"); expect(getMute(tb)?.length===600000, "part of a name (3+ letters) works: -mute ben31 10 minutes"); }
  say(staff,"-unmute Talking Ben3117"); run(1);
  const ta=makePlayer("Talkative"); join(ta); run(1);
  commands.length=0; say(staff,"-kick Talk"); run(2);
  expect(!commands.some(c=>/^kick "Talk/.test(c)) && lastStaff().includes("matches 2 players") && lastStaff().includes("Talkative"), "if the start fits 2 players, it asks you to type more");
  say(staff,"-kick T"); run(1);
  expect(lastStaff().includes("not online"), "one letter isn't enough");
  commands.length=0; say(staff,"-kick talkative"); run(2);
  expect(commands.some(c=>c.startsWith('kick "Talkative"')), "the full name still wins when another name starts the same");
} else {
  expect(cmd("slowmode",staff,5).status===1, "stable: slow mode explains it needs the beta build");
}
expect(!logs.some(l=>/error|failed:/.test(l) && !l.includes("failed ")), "no runtime errors logged");

if (BETA_MODE) {
  const chat=(p,message)=>{setReadOnly(true); try{ return world.beforeEvents.chatSend.fire({sender:p,message,cancel:false}) } finally{ setReadOnly(false) }};
  const last=(p)=>p.msgs.filter(m=>!/failed §c| was (banned|kicked) for /.test(m)).at(-1)??"";
  expect(logs.some(l=>l.includes("beta features: chat, hurt, place, attack, pickup, watchdog")), "all 6 beta features detected");
  // watchdog
  const wd=system.beforeEvents.watchdogTerminate.fire({terminateReason:"Hang",cancel:false});
  expect(wd.cancel, "watchdog termination cancelled (original Smelly API behaviour)");
  // chat commands
  const vic=makePlayer("Smell of curry"); join(vic); run(2); commands.length=0;
  let c=chat(staff,'-ban "Smell of curry" 20 mins Hes too good'); run(3);
  expect(c.cancel && kicked("Smell of curry"), "-ban with quoted name + original 'mins' unit works");
  expect(world.getDynamicProperty("rubedo:bans:id-Smell of curry")?.includes("Hes too good"), "unquoted multi-word reason captured");
  chat(staff,"-unban smell of curry"); run(2);
  expect(last(staff).includes("Unbanned"), "-unban with spaces (rest-of-line) works: "+last(staff));
  c=chat(bob,"-ban Eve"); run(1);
  expect(c.cancel && last(bob).includes("Unknown command"), "non-staff -ban looks like unknown command (like original)");
  chat(bob,"-help"); run(1);
  expect(last(bob).includes("-ping") && !last(bob).includes("-ban"), "-help shows non-staff only public commands");
  chat(staff,"-help"); run(1);
  expect(last(staff).includes("page 1 of 4"), "-help pages for staff: "+last(staff).split("\n")[0]);
  chat(staff,"-help ban"); run(1);
  expect(last(staff).includes("Usage: §f-ban <player: player>"), "-help <command> shows usage");
  expect(last(staff).includes("Examples:") && last(staff).includes("-ban Steve 7 days Using fly hacks"), "-help ban shows examples");
  chat(staff,"-ban NobodyHere"); run(1);
  expect(last(staff).includes("Example: §f-ban Steve 7 days Using fly hacks") && last(staff).includes("-examples ban"), "wrong -ban shows an example");
  chat(staff,"-ex"); run(1);
  expect(last(staff).includes("How to ban, kick and mute"), "-ex alias works");
  chat(bob,"-examples"); run(1);
  expect(last(bob).includes("Unknown command"), "players can't see the staff examples");
  chat(staff,"-v"); run(1); expect(last(staff).includes(`v${VERSION}`), "-v alias works");
  chat(bob,"-op @s"); run(2); expect(!bob.hasTag(STAFF_TAG) && last(bob).includes("Unknown command"), "chat -op hidden from normal players");
  chat(staff,"-op Bob"); run(2); expect(!bob.hasTag(STAFF_TAG), "chat -op refused for staff");
  const plainOp=makePlayer("PlainOp",{playerPermissionLevel:2}); join(plainOp);
  chat(plainOp,"-op Bob"); run(2); expect(!bob.hasTag(STAFF_TAG), "chat -op refused for game operators without /function rubedo/op"); leave(plainOp);
  chat(op,"-op Bob"); run(2); expect(bob.hasTag(STAFF_TAG), "chat -op works for admins");
  chat(op,"-deop Bob"); run(2); expect(!bob.hasTag(STAFF_TAG), "chat -deop works");
  // chat channels
  const said=(p,t)=>p.msgs.some(m=>m.includes(t));
  chat(bob,"-chat staff"); run(2); expect(last(bob).includes("Unknown command"), "normal players can't use -chat");
  chat(staff,"-chat admin"); run(2); expect(last(staff).includes("Only Rubedo admins"), "staff can't use admin chat");
  chat(staff,"-chat staff"); run(2); chat(staff,"psst staff only"); run(2);
  expect(said(staff,"[Staff] §eMod§7: §fpsst staff only") && said(op,"psst staff only") && !said(bob,"psst staff only"), "staff chat reaches staff + admins, not players");
  chat(op,"-chat"); run(2); chat(op,"admins only here"); run(2);
  expect(said(op,"[Admin] §eOwner§7: §fadmins only here") && !said(staff,"admins only here") && !said(bob,"admins only here"), "-chat toggles admins into admin chat: staff and players don't see it");
  chat(op,"-chat normal"); run(2); let pub=world.beforeEvents.chatSend.fire({sender:op,message:"hello all",cancel:false});
  run(1); expect(bob.msgs.some(m=>m.includes("§4[Owner]§r <Owner> hello all")), "-chat normal goes back to public chat, with the role in front: [Owner] <Owner> hello all");
  staff.removeTag(STAFF_TAG); pub=world.beforeEvents.chatSend.fire({sender:staff,message:"still staff?",cancel:false}); run(1);
  expect(!pub.cancel, "losing staff switches you back to normal chat"); staff.addTag(STAFF_TAG);
  chat(staff,"-chat normal"); run(2);
  chat(bob,"-ping"); run(1); expect(/TPS: .*\d/.test(last(bob)), "-ping shows TPS: "+last(bob));
  chat(staff,"-ban"); run(1); expect(last(staff).includes("Missing <player>") && last(staff).includes("Usage"), "missing args show usage");
  chat(staff,"-ban Nobody"); run(1); expect(last(staff).includes("not online"), "unknown player reported");
  // region via original sub-command syntax
  chat(staff,"-region add 190 190 210 210 Nope"); run(2);
  expect(!last(staff).includes("Created region"), "Staff can't use -region add (Admins and up)");
  { const ol=op.location; op.location={x:200.5,y:64,z:200.5};
  chat(op,"-region add 190 190 210 210 Arena"); run(2);
  expect(last(op).includes("Created region") && last(op).includes("Arena"), "-region add (original syntax) works");
  chat(op,"-region permission set pvp true"); run(2);
  expect(last(op).includes("pvp to true"), "-region permission set (original syntax) works");
  chat(op,"-region permission set pvp maybe"); run(1);
  expect(last(op).includes("true or false"), "bad boolean rejected"); op.location=ol; }
  // mute
  chat(staff,"-mute Bob 5 minutes spamming"); run(2);
  c=chat(bob,"hello everyone"); run(1);
  expect(c.cancel && last(bob).includes("muted"), "muted player's chat blocked");
  c=chat(bob,"-ping"); expect(c.cancel, "muted players can still use commands (like original)");
  chat(staff,"-mutes"); run(1); expect(last(staff).includes("Bob"), "-mutes lists mute");
  chat(staff,"-unmute bob"); run(2); c=chat(bob,"hi again");
  expect(!c.cancel, "-unmute lets them talk again");
  // chat filter (anti-spam off here: these messages are sent in the same instant)
  chat(staff,"-module spam false"); run(2);
  c=chat(bob,"you are an arsehole lol"); run(1); expect(c.cancel && last(bob).includes('Hey! Sorry, but "§farsehole§c" is offensive here!'), "chat filter is on by default and tells them which word");
  c=chat(bob,"you are an arse lol"); run(1); expect(c.cancel && last(bob).includes("offensive"), "chat filter blocks profanity");
  c=chat(bob,"I live in Scunthorpe, class assignment"); expect(!c.cancel, "filter matches whole words (no Scunthorpe problem)");
  chat(bob,"arse"); chat(bob,"arse!"); run(2);
  { const { getMute } = await import("../scripts/moderation/mute.js"); expect(getMute(bob) && bob.msgs.some(m=>m.includes("muted for 5m (chat filter)")), "chat filter mutes after 3 blocked messages"); }
  chat(staff,"-unmute bob"); chat(staff,"-module spam true"); run(2);
  c=chat(staff,"arse"); run(1); expect(staff.msgs.some(m=>m.includes("§b[Staff]§r <Mod> arse")), "staff bypass chat filter (and show [Staff])");
  { const m0=chat(eve2,"just a member"); expect(!m0.cancel, "members have no role tag: their chat is untouched"); }
  chat(staff,"-module chatFilter false"); run(2);
  // database / itemdb
  chat(staff,"-db set settings motd \"hello world\""); run(2);
  chat(staff,"-db get settings motd"); run(1); expect(last(staff).includes("hello world"), "-db set/get works");
  chat(staff,"-db list bans"); run(1); expect(last(staff).length>0, "-db list works");
  const sword=new (await import("@minecraft/server")).ItemStack("minecraft:diamond_sword",1); sword.nameTag="Excalibur"; sword.ench=[{type:{id:"sharpness",maxLevel:5},level:5}];
  staff.inv[0]=sword; chat(staff,"-itemdb savehand"); run(2);
  const id=(last(staff).match(/id "([^"]+)"/)||[])[1];
  expect(!!id, "-itemdb savehand saved: "+last(staff));
  staff.inv.fill(undefined); chat(staff,`-itemdb get ${id}`); run(2);
  const got=staff.inv.find(Boolean);
  expect(got?.typeId==="minecraft:diamond_sword" && got.nameTag==="Excalibur" && got.ench[0]?.level===5, "-itemdb get restores item with name + enchants");
  // cancellable hits
  const atk=makePlayer("Aimbot"); const tgt=makePlayer("Target"); join(atk); join(tgt); atk.location={x:300.5,y:64,z:300.5};
  tgt.location={x:300.5,y:64,z:308}; let a=world.beforeEvents.playerItemAttackEntity.fire({player:atk,target:tgt,cancel:false});
  expect(a.cancel && logs.some(l=>l.includes("Aimbot failed reach") && l.includes("(blocked)")), "beta: 7-block hit cancelled before it lands");
  const flagsBefore=logs.filter(l=>l.includes("Aimbot failed reach")).length;
  world.afterEvents.entityHitEntity.fire({damagingEntity:atk,hitEntity:tgt});
  expect(logs.filter(l=>l.includes("Aimbot failed reach")).length===flagsBefore, "no double-flag from after-event for same hit");
  tgt.location={x:300.5,y:64,z:302.5}; a=world.beforeEvents.playerItemAttackEntity.fire({player:atk,target:tgt,cancel:false});
  expect(!a.cancel, "beta: normal hit allowed");
  atk.view={x:0,y:0,z:-1}; a=world.beforeEvents.playerItemAttackEntity.fire({player:atk,target:tgt,cancel:false});
  expect(a.cancel, "beta: hit on target behind you cancelled");
  // cancellable PvP in region
  bob.location={x:1.5,y:64,z:1.5}; let hurt=world.beforeEvents.entityHurt.fire({hurtEntity:bob,damageSource:{damagingEntity:atk},damage:5,cancel:false});
  expect(hurt.cancel, "beta: PvP damage cancelled in no-pvp region");
  bob.location={x:200.5,y:64,z:200.5}; hurt=world.beforeEvents.entityHurt.fire({hurtEntity:bob,damageSource:{damagingEntity:atk},damage:5,cancel:false});
  expect(!hurt.cancel, "beta: PvP allowed in region with pvp=true");
  // cancellable placement
  bob.location={x:500.5,y:64,z:500.5};
  let pl=world.beforeEvents.playerPlaceBlock.fire({player:bob,block:{location:{x:500,y:64,z:502}},permutationToPlace:{type:{id:"minecraft:moving_block"}},cancel:false});
  expect(pl.cancel, "beta: banned block placement cancelled");
  pl=world.beforeEvents.playerPlaceBlock.fire({player:bob,block:{location:{x:500,y:64,z:520}},permutationToPlace:{type:{id:"minecraft:dirt"}},cancel:false});
  expect(pl.cancel, "beta: out-of-reach placement cancelled");
  pl=world.beforeEvents.playerPlaceBlock.fire({player:bob,block:{location:{x:500,y:64,z:502}},permutationToPlace:{type:{id:"minecraft:dirt"}},cancel:false});
  expect(!pl.cancel, "beta: normal placement allowed");
  // pickup
  let removedItem=false; const itemEnt=(id)=>({typeId:"minecraft:item",getComponent:()=>({itemStack:{typeId:id,amount:1,maxAmount:64,getLore:()=>[],getComponent:()=>undefined}}),remove(){removedItem=true}});
  let pk=world.beforeEvents.entityItemPickup.fire({entity:bob,item:itemEnt("minecraft:command_block"),cancel:false}); run(1);
  expect(pk.cancel && removedItem, "beta: picking up banned item cancelled + item removed");
  pk=world.beforeEvents.entityItemPickup.fire({entity:bob,item:itemEnt("minecraft:cobblestone"),cancel:false});
  expect(!pk.cancel, "beta: normal pickup allowed");
}

if (!BETA_MODE) {
  expect(logs.some(l=>l.includes("beta features: hurt, pickup | unavailable: chat, place, attack, watchdog")), "stable 2.10: hurt + pickup detected");
  const atk=makePlayer("StableAura"); const tgt=makePlayer("StableTarget"); join(atk); join(tgt); atk.location={x:300.5,y:64,z:300.5};
  const hit=()=>world.beforeEvents.entityHurt.fire({hurtEntity:tgt,damageSource:{damagingEntity:atk,cause:"entityAttack"},damage:4,cancel:false});
  tgt.location={x:300.5,y:64,z:308}; let h=hit();
  expect(h.cancel && logs.some(l=>l.includes("StableAura failed reach") && l.includes("(blocked)")), "stable: 7-block hit cancelled before damage");
  const n=logs.filter(l=>l.includes("StableAura failed reach")).length;
  world.afterEvents.entityHitEntity.fire({damagingEntity:atk,hitEntity:tgt});
  expect(logs.filter(l=>l.includes("StableAura failed reach")).length===n, "stable: no double-flag from after-event");
  tgt.location={x:300.5,y:64,z:302.5}; h=hit();
  expect(!h.cancel, "stable: normal hit allowed");
  atk.view={x:0,y:0,z:-1}; h=hit();
  expect(h.cancel, "stable: hit on target behind you cancelled");
  tgt.location={x:300.5,y:64,z:308}; h=world.beforeEvents.entityHurt.fire({hurtEntity:tgt,damageSource:{damagingEntity:atk,cause:"projectile"},damage:4,cancel:false});
  expect(!h.cancel, "stable: arrows aren't reach-checked");
  let removedItem=false; const itemEnt=(id)=>({typeId:"minecraft:item",getComponent:()=>({itemStack:{typeId:id,amount:1,maxAmount:64,getLore:()=>[],getComponent:()=>undefined}}),remove(){removedItem=true}});
  bob.location={x:500.5,y:64,z:500.5};
  let pk=world.beforeEvents.entityItemPickup.fire({entity:bob,item:itemEnt("minecraft:command_block"),cancel:false}); run(1);
  expect(pk.cancel && removedItem, "stable: picking up banned item cancelled + item removed");
  pk=world.beforeEvents.entityItemPickup.fire({entity:bob,item:itemEnt("minecraft:cobblestone"),cancel:false});
  expect(!pk.cancel, "stable: normal pickup allowed");
}

// ── chest GUI (Chest-UI form)
{
  const tick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
  const gm=makePlayer("Gm"); gm.addTag(STAFF_TAG); join(gm); run(1);
  const r=cmd("gui",gm,"get"); run(1);
  expect(r.status===0 && gm.inv[0]?.typeId==="rubedo:gui", "-gui get gives the GUI item");
  const label=(b)=>(b.text?.rawtext??[]).map(t=>t.text).join("");
  // right-click the GUI item, then pick "Inventory Viewer" in the main menu (slot 20)
  const useGui=()=>{ responses.unshift({selection:20}); world.afterEvents.itemUse.fire({source:gm,itemStack:gm.inv[0]}); };
  let n=shown.length;
  useGui(); await tick(2);
  const menu=shown[n]; const f=shown[n+1];
  const title=(f?.title?.rawtext??[]).map(t=>t.text).join("");
  expect(menu && label(menu.buttons[20]).includes("Inventory Viewer") && label(menu.buttons[24]).includes("Anti-Cheat Settings"), "the GUI item opens a main menu: Inventory Viewer + Anti-Cheat Settings");
  expect(f && title.includes("§c§h§e§s§t§5§4") && f.buttons.length===54, "right-clicking the item opens a 54-slot chest form");
  const heads=f.buttons.filter(b=>label(b).includes("Click to view inventory"));
  expect(heads.length===world.getPlayers().length, `one player head per player (${heads.length})`);
  expect(f.buttons.every(b=>b.icon===undefined || /^-?\d+$/.test(b.icon) || b.icon.startsWith("textures/")), "every icon resolves to an item id or texture");
  // click Bob's head
  const sword=new ItemStack("minecraft:diamond_sword"); sword.nameTag="Bob's sword"; bob.inv[3]=sword;
  const bobSlot=f.buttons.findIndex(b=>label(b).includes("§eBob§r"));
  n=shown.length; responses.push({selection:bobSlot});
  useGui(); await tick(3);
  const inv=shown[n+2];
  expect(inv && label(inv.buttons[30]).includes("Bob's sword") && label(inv.buttons[49]).includes("Bob"), "clicking a head shows that player's inventory in the chest");
  expect(bob.inv[3]===sword && sword.lore.length===0, "viewing is read-only: the real item is untouched");
  // back arrow
  n=shown.length; responses.push({selection:bobSlot},{selection:45});
  useGui(); await tick(4);
  expect(shown[n+3] && shown[n+3].buttons.filter(b=>label(b).includes("Click to view inventory")).length===heads.length, "back arrow returns to the player list");
  // busy (chat open) -> retried
  n=shown.length; responses.push({canceled:true,cancelationReason:"UserBusy"});
  cmd("gui",gm,"chest"); await tick(15);
  expect(shown.length-n===2, "-gui chest waits until chat is closed");
  // ── taking / giving items
  const { canMoveItems } = await import("../scripts/gui/chestgui.js");
  expect(canMoveItems(gm,bob) && !canMoveItems(gm,staff) && canMoveItems(op,staff) && !canMoveItems(gm,gm), "staff can move normal players' items; only admins can move staff items");
  { const a1=makePlayer("AdminA"); a1.addTag("Op"); const a2=makePlayer("AdminB"); a2.addTag("Op"); join(a1); join(a2); run(1);
    expect(!canMoveItems(a1,a2) && !canMoveItems(a2,a1) && !canMoveItems(gm,a1) && canMoveItems(a1,bob), "admins' items can't be moved, not even by other admins");
    leave(a1); leave(a2); }
  const open=async(...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>({selection:x}))); useGui(); await tick(sel.length+4); return shown.slice(k+1); };
  const pick=new ItemStack("minecraft:diamond_pickaxe"); pick.nameTag="Bob's pick"; bob.inv[3]=pick;
  let forms=await open(bobSlot);
  const ip=forms[1];
  expect(label(ip.buttons[30]).includes("Click to take"), "items say they can be taken");
  const ic=(i)=>ip.buttons[i].icon;
  expect(label(ip.buttons[0]).includes("empty inventory slot") && label(ip.buttons[28]).includes("empty hotbar slot") && label(ip.buttons[37]).includes("no helmet") && label(ip.buttons[42]).includes("no offhand"), "empty slots are labelled by section");
  expect(new Set([ic(0),ic(28),ic(37),ic(42),ic(36)]).size===5 && ic(0)===ic(26) && ic(27+1)===ic(35) && ic(37)===ic(40), "each section has its own colour (inventory, hotbar, armor, offhand, spacer)");
  expect(label(ip.buttons[46]).includes("How this works"), "help book explains the colours");
  const mk=label(ip.buttons[43]);
  expect(mk.includes("Main inventory") && mk.includes("§d■■■■■■■■■\n§d■■■■■■■■■\n§d■■■■■■■■■\n§8■■■■■■■■■\n§8■■■■■■■■■"), "main inventory marker shows a mini map (rows 1-3 highlighted)");
  const hb=label(ip.buttons[44]);
  expect(hb.includes("Hotbar") && hb.includes("§8■■■■■■■■■\n§8■■■■■■■■■\n§8■■■■■■■■■\n§f■■■■■■■■■\n§8■■■■■■■■■"), "hotbar marker shows a mini map (row 4 highlighted)");
  expect(label(ip.buttons[36]).includes("§8■§b■■■■§8■■■■") && label(ip.buttons[41]).includes("§8■■■■■■§e■§8■■"), "armor/offhand markers highlight their slots");
  expect(ic(36)!==ic(37) && ic(41)!==ic(42) && ic(43)!==ic(0) && ic(44)!==ic(28), "markers (glass blocks) look different from empty slots (panes)");
  forms=await open(bobSlot,30);
  expect(!bob.inv[3] && gm.inv.includes(pick) && gm.msgs.some(m=>m.includes("Took 1x Bob's pick from Bob")), "clicking an item takes it into your inventory (same stack, enchants kept)");
  expect(logs.some(l=>l.includes("Gm took 1x Bob's pick from Bob")), "taking is logged to the console");
  const btn=(i)=>i<9?27+i:i-9; // inventory index -> chest button
  const gmSlot=gm.inv.indexOf(pick);
  // chest button -> pick my item -> pick the slot (Bob's hotbar slot 9)
  bob.inv[8]=undefined;
  forms=await open(bobSlot,47,btn(gmSlot),btn(8));
  expect(forms[2] && label(forms[2].buttons[btn(gmSlot)]).includes("choose the slot"), "give page shows your own inventory");
  expect(label(forms[2].buttons[27]).includes("can't be given"), "the GUI item can't be given away");
  expect(forms[3] && label(forms[3].buttons[btn(8)]).includes("put your Bob's pick here"), "then you pick the slot in their inventory");
  expect(bob.inv[8]===pick && !gm.inv.includes(pick) && gm.msgs.some(m=>m.includes("Put 1x Bob's pick in Bob's hotbar slot 9")), "the item goes into exactly the chosen slot");
  // click an empty slot in their inventory -> pick my item -> it goes there
  bob.inv[8]=undefined; gm.inv[gmSlot]=pick; bob.inv[20]=undefined;
  forms=await open(bobSlot,btn(20),btn(gmSlot));
  expect(label(forms[1].buttons[btn(20)]).includes("put one of your items here"), "empty slots in their inventory are clickable");
  expect(bob.inv[20]===pick && !gm.inv.includes(pick), "clicking an empty slot then your item puts it in that slot");
  bob.inv[20]=undefined;
  // adding to a matching stack
  bob.inv[4]=new ItemStack("minecraft:emerald",10); const myEm=new ItemStack("minecraft:emerald",5); gm.inv[gm.inv.findIndex(x=>!x)]=myEm; const emSlot=gm.inv.indexOf(myEm);
  forms=await open(bobSlot,47,btn(emSlot),btn(4));
  expect(bob.inv[4].amount===15 && !gm.inv.includes(myEm), "you can add to a matching stack");
  // a slot with a different item can't be chosen
  bob.inv[5]=new ItemStack("minecraft:dirt",3); const myGold=new ItemStack("minecraft:gold_ingot",2); gm.inv[gm.inv.findIndex(x=>!x)]=myGold; const goldSlot=gm.inv.indexOf(myGold);
  forms=await open(bobSlot,47,btn(goldSlot),btn(5));
  expect(bob.inv[5].typeId==="minecraft:dirt" && gm.inv.includes(myGold) && label(forms[3].buttons[btn(5)]).includes("Slot taken"), "slots with a different item can't be chosen");
  // armor / offhand can't be chosen
  bob.equip={};
  forms=await open(bobSlot,47,btn(goldSlot),37);
  expect(!bob.equip.Head && gm.inv.includes(myGold) && forms[3] && [36,37,38,39,40,41,42].every(i=>!/Click to (put|add)/.test(label(forms[3].buttons[i]))), "armor and offhand slots can't be filled");
  // something changed before the click
  const myIron=new ItemStack("minecraft:iron_ingot",4); gm.inv[gm.inv.findIndex(x=>!x)]=myIron; const ironSlot=gm.inv.indexOf(myIron); bob.inv[6]=undefined;
  responses.push({selection:bobSlot},{selection:47},{selection:btn(ironSlot)},()=>{bob.inv[6]=new ItemStack("minecraft:stone"); return {selection:btn(6)};});
  useGui(); await tick(7);
  expect(bob.inv[6].typeId==="minecraft:stone" && gm.inv.includes(myIron) && gm.msgs.some(m=>m.includes("Something changed")), "nothing is placed if the slot filled up meanwhile");
  bob.inv[4]=bob.inv[5]=bob.inv[6]=undefined; for (const it of [myGold,myIron]) gm.inv[gm.inv.indexOf(it)]=undefined;
  // icons use the right IDs for this game version (Mojang 1.26.70 raw IDs)
  bob.inv[6]=new ItemStack("minecraft:white_cushion"); bob.inv[7]=new ItemStack("minecraft:end_crystal");
  forms=await open(bobSlot);
  expect(forms[1].buttons[33].icon===String(789*65536) && forms[1].buttons[34].icon===String((853+1)*65536), "item icons use the current IDs (white cushion, end crystal)");
  bob.inv[6]=undefined; bob.inv[7]=undefined;
  // the slot changed between opening and clicking
  bob.inv[5]=new ItemStack("minecraft:emerald",10);
  responses.push({selection:bobSlot},()=>{bob.inv[5].amount=3; return {selection:32};});
  useGui(); await tick(5);
  expect(bob.inv[5]?.amount===3 && !gm.inv.some(i=>i?.typeId==="minecraft:emerald") && gm.msgs.some(m=>m.includes("slot changed")), "nothing moves if the slot changed after the GUI was drawn");
  // armor
  const helm=new ItemStack("minecraft:diamond_helmet"); bob.equip={Head:helm};
  forms=await open(bobSlot,37);
  expect(!bob.equip.Head && gm.inv.includes(helm), "armor can be taken too");
  // protected: staff member's items
  const modSlot=forms[0].buttons.findIndex(b=>label(b).includes("§eMod§r"));
  staff.inv[2]=new ItemStack("minecraft:gold_ingot",5);
  forms=await open(modSlot,29);
  expect(staff.inv[2]?.amount===5 && label(forms[1].buttons[47]).includes("View only"), "staff can't take another staff member's items");
  bob.inv[5]=undefined;
  // ── anti-cheat settings
  const settings=async(...sel)=>{ const k=shown.length; responses.push({selection:24},...sel.map(x=>({selection:x}))); world.afterEvents.itemUse.fire({source:gm,itemStack:gm.inv[0]}); await tick(sel.length+4); return shown.slice(k+1); };
  let st=await settings();
  const { moduleCategories } = await import("../scripts/gui/chestgui.js");
  const cats=moduleCategories(); const CS=[20,21,22,23,24,30,32,33]; const SS=[10,11,12,13,14,15,16];
  const allMods=Object.keys((await import("../scripts/config.js")).MODULES);
  const catOf=(m)=>cats.find(c=>c.modules.includes(m));
  const catSlot=(m)=>CS[cats.indexOf(catOf(m))];
  const slotOf=(m)=>SS[catOf(m).modules.indexOf(m)];
  expect(cats.map(c=>c.name).join(",")==="Movement checks,Combat checks,Block checks,Item and player checks,Chat checks" && allMods.every(m=>catOf(m)), "the anti-cheat settings are grouped into 5 categories, and every check is in one");
  expect(cats.every((c,i)=>label(st[0].buttons[CS[i]]).includes(c.name)) && label(st[0].buttons[CS[0]]).includes("(6/6 on)"), "the Anti-Cheat Settings page shows the categories with how many checks are on");
  expect(catOf("phase").id==="movement" && catOf("chestSteal").id==="blocks", "Phase is under Movement checks, Chest Stealer under Block checks");
  const cat=async(m,...sel)=>{ const r=await settings(catSlot(m),...sel); return r.slice(1); }; // [category page, after click...]
  st=await cat("fly");
  expect(label(st[0].buttons[slotOf("fly")]).includes("Fly") && label(st[0].buttons[slotOf("fly")+9]).includes("ON") && label(st[0].buttons[45]).includes("Back to categories"), "a category page lists its checks with an ON/OFF switch and a Back button");
  expect(st[0].buttons.filter(b=>/- .*§[ac]\[(ON|OFF)\]/.test(label(b))).length===catOf("fly").modules.length, "each check in the category has a switch");
  { const bl=await cat("chestSteal"); expect(label(bl[0].buttons[slotOf("chestSteal")]).includes("Chest Stealer"), "Chest Stealer is in the GUI under Block checks"); }
  const pg=async(m)=>(await cat(m))[0];
  const sb=async(m,off=0)=>(await pg(m)).buttons[slotOf(m)+off];
  const { db_settings: dbs } = await import("../scripts/core/db.js"); dbs.set("module.chatFilter", false);
  const flyB=await sb("fly"), cfB=await sb("chatFilter");
  expect(flyB.icon && String(flyB.icon)!==String(cfB.icon) && label(flyB).includes("[ON]") && label(cfB).includes("[OFF]"), "check icons say [ON]/[OFF]");
  expect(label(await sb("fly",9)).includes("Kick") && label(await sb("crasher",9)).includes("Ban") && label(await sb("place",9)).includes("Kick") && label(await sb("chatFilter",9)).includes("Chat"), "panes show the punishment: kick, ban, chat (placing kicks now: scaffold)");
  const paneIcon=async(n)=>String((await sb(n,9)).icon);
  expect(await paneIcon("fly")===await paneIcon("reach") && await paneIcon("fly")!==await paneIcon("crasher") && await paneIcon("fly")===await paneIcon("place") && await paneIcon("chatFilter")!==await paneIcon("fly") && await paneIcon("place")!==await paneIcon("crasher"), "each punishment has its own pane colour (yellow/red/black; white is tested below)");
  expect([50,51,52,53].every(i=>label(st[0].buttons[i]).includes("= this colour")), "colour key in the bottom row");
  st=await cat("fly",slotOf("fly")+9);
  const { moduleOn: isOn } = await import("../scripts/core/utils.js");
  expect(!isOn("fly") && st[1] && label(st[1].buttons[slotOf("fly")+9]).includes("OFF") && op.msgs.some(m=>m.includes("turned Fly §cOFF")), "clicking the switch turns a check off (and tells admins), and you stay on the category page");
  expect(!gm.msgs.some(m=>m.includes("turned Fly")) && !staff.msgs.some(m=>m.includes("turned Fly")) && !bob.msgs.some(m=>m.includes("turned Fly")), "settings changes are NOT shown to staff or players, only admins");
  st=await settings();
  expect(label(st[0].buttons[catSlot("fly")]).includes("(5/6 on)") && st[0].buttons[catSlot("fly")].enchanted!==true, "the category shows 5/6 on (and doesn't glow) when one is off");
  await cat("fly",slotOf("fly"));
  expect(isOn("fly"), "clicking the check's icon turns it back on");
  await cat("chatFilter",slotOf("chatFilter"));
  expect(isOn("chatFilter"), "chat filter can be turned on from the GUI");
  { // Utility tools: X-ray detection (Ore Alerts) and Anti-Bot
    const { oreAlertsOn } = await import("../scripts/moderation/ores.js");
    const cfgU = await import("../scripts/config.js");
    const { ADMIN_TAG } = cfgU;
    st=await settings();
    expect(label(st[0].buttons[31]).includes("Utility tools") && label(st[0].buttons[31]).includes("(0/3 on)") && label(st[0].buttons[31]).includes("X-ray detection") && label(st[0].buttons[31]).includes("Anti-Bot"), "the Anti-Cheat Settings page has a Utility tools button (0/3 on)");
    expect(label(st[0].buttons[40]).includes("Punishments") && label(st[0].buttons[40]).includes("[ON]"), "the Anti-Cheat Settings page has a Punishments switch (ON)");
    { const cfgP=await import("../scripts/config.js"); await settings(40);
      expect(cfgP.LIVE.autoPunish, "…staff can see it but only Admins can switch it");
      gm.addTag(cfgP.ADMIN_TAG); const pp=await settings(40);
      expect(!cfgP.LIVE.autoPunish && label(pp[1].buttons[40]).includes("[OFF]"), "…an Admin clicks it: Punishments OFF (alerts only)");
      await settings(40); expect(cfgP.LIVE.autoPunish, "…and back ON"); gm.removeTag(cfgP.ADMIN_TAG); st=await settings(); }
    st=await settings(31);
    expect(label(st[1].buttons[20]).includes("X-ray detection") && label(st[1].buttons[20]).includes("[OFF]") && label(st[1].buttons[20]).includes("Diamond Ore") && label(st[1].buttons[22]).includes("Anti-Bot") && label(st[1].buttons[45]).includes("Back to categories"), "the Utility tools page has X-ray detection (with its ores) and Anti-Bot switches");
    expect(label(st[1].buttons[24]).includes("Anti-Grief") && label(st[1].buttons[24]).includes("[OFF]") && label(st[1].buttons[24]).includes("[BETA]"), "…and Anti-Grief [BETA] (off by default)");
    await settings(31,29);
    expect(!oreAlertsOn() && label(st[1].buttons[20]).includes("Only Admins"), "staff can see the tools but only Admins can switch them");
    gm.addTag(ADMIN_TAG);
    st=await settings(31,29,31);
    expect(oreAlertsOn() && cfgU.LIVE.antiBot===true && label(st[3].buttons[20]).includes("[ON]") && label(st[3].buttons[22]).includes("[ON]") && op.msgs.some(m=>m.includes("turned Anti-Bot §aON")), "an Admin clicks the switches: Ore Alerts and Anti-Bot turn on (same as in Rubedo Settings)");
    const { settingsOn } = await import("../scripts/core/nerd.js");
    expect(settingsOn("general").find(x=>x.prop==="antiBot") && cfgU.LIVE.antiBot, "Anti-Bot from the GUI is the same switch as Nerd Settings → General");
    st=await settings();
    st=await settings(31,24);
    expect(cfgU.ANTI_GRIEF.enabled && label(st[2].buttons[24]).includes("[ON]"), "an Admin clicks Anti-Grief: it turns on (same switch as Rubedo Settings → Anti-Grief)");
    st=await settings();
    expect(label(st[0].buttons[31]).includes("(3/3 on)"), "Utility tools shows 3/3 on");
    await settings(31,20,22,24);
    expect(!oreAlertsOn() && !cfgU.LIVE.antiBot && !cfgU.ANTI_GRIEF.enabled, "clicking again turns them off");
    gm.removeTag(ADMIN_TAG);
  }
  { // slow mode clock in the settings page
    const { getSlowMode } = await import("../scripts/moderation/spam.js");
    st=await settings();
    expect(label(st[0].buttons[46]).includes("Slow Mode: §aOFF"), "settings page has a Slow Mode clock (OFF)");
    st=await settings(46);
    expect(getSlowMode()===3 && label(st[1].buttons[46]).includes("3s"), "clicking the clock sets slow mode to 3s");
    expect(label(await sb("spam",9)).includes("Mute"), "anti-spam's pane is the mute (yellow) one");
    await settings(47);
    expect(getSlowMode()===0, "reset to defaults turns slow mode off");
  }
  await cat("chatFilter",slotOf("chatFilter"));
  await settings(47);
  expect(isOn("chatFilter") && isOn("fly"), "reset to defaults undoes in-game changes");
  // ── quick ban, kick and lockdown
  {
    const { isLockdown } = await import("../scripts/moderation/lockdown.js");
    const fromMenu=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>({selection:x}))); world.afterEvents.itemUse.fire({source:who,itemStack:new ItemStack("rubedo:gui")}); await tick(sel.length+4); return shown.slice(k); };
    const findHead=(form,name)=>form.buttons.findIndex(b=>label(b).includes(`§e${name}§r`));
    let fm=await fromMenu(gm);
    expect(label(fm[0].buttons[38]).includes("Quick Ban") && label(fm[0].buttons[42]).includes("Lockdown"), "main menu has Quick Ban and Lockdown");
    expect(label(fm[0].buttons[42]).includes("Admins only"), "staff see lockdown is admins only");
    const qb=makePlayer("Griefer"); join(qb); run(1);
    fm=await fromMenu(gm,38);
    const banList=fm[1]; const qbSlot=findHead(banList,"Griefer");
    expect(qbSlot>=0 && label(banList.buttons[qbSlot]).includes("Click to ban"), "quick ban lists players to ban");
    expect(!label(banList.buttons[findHead(banList,"Mod")]).includes("Click to ban"), "staff can't quick-ban other staff");
    commands.length=0;
    fm=await fromMenu(gm,38,qbSlot,20,22); run(3);
    expect(label(fm[2].buttons[20]).includes("Hacking") && label(fm[3].buttons[22]).includes("7 days"), "quick ban: pick a reason, then how long");
    expect(cmd("bans",staff).message.includes("Griefer§7 - Hacking") && commands.some(c=>c.startsWith('kick "Griefer"')), "quick ban bans + kicks the player (3 clicks)");
    expect(staff.msgs.some(m=>m.includes("Gm §cbanned §eGriefer")), "staff are told about the quick ban");
    // kick from the inventory page
    const kk=makePlayer("Kickme"); join(kk); run(1);
    let pl=(await fromMenu(gm,20))[1]; const kkSlot=findHead(pl,"Kickme");
    fm=await fromMenu(gm,20,kkSlot);
    expect(label(fm[2].buttons[50]).includes("Ban Kickme") && label(fm[2].buttons[51]).includes("Kick Kickme"), "inventory page has Ban and Kick buttons");
    commands.length=0; fm=await fromMenu(gm,20,kkSlot,51,21); run(3);
    expect(commands.some(c=>c.startsWith('kick "Kickme"') && c.includes("Griefing")), "GUI kick with a reason");
    expect(!cmd("bans",staff).message.includes("Kickme"), "kick doesn't ban");
    // lockdown
    const adm=makePlayer("Admin1"); adm.addTag("Op"); adm.inv[0]=new ItemStack("rubedo:gui"); join(adm); run(1);
    await fromMenu(gm,42);
    expect(!isLockdown(), "staff can't turn on lockdown");
    expect(cmd("lockdown",gm,"on").status===1 && !isLockdown(), "staff can't use -lockdown");
    commands.length=0;
    fm=await fromMenu(adm,42,24);
    expect(label(fm[1].buttons[20]).includes("YES, LOCK DOWN") && !isLockdown(), "lockdown asks first; cancel does nothing");
    fm=await fromMenu(adm,42,20); run(3);
    expect(isLockdown(), "admin turns lockdown on from the GUI");
    const kicked=commands.filter(c=>c.startsWith("kick ")).map(c=>c.match(/^kick "([^"]+)"/)[1]);
    expect(kicked.includes("Bob") && kicked.includes("Kickme") && kicked.includes("Gm") && !kicked.includes("Admin1") && !kicked.includes("Owner"), "lockdown kicks everyone except admins and operators");
    expect(adm.msgs.some(m=>m.includes("LOCKDOWN")) && !bob.msgs.some(m=>m.includes("LOCKDOWN")), "admins are told about the lockdown");
    commands.length=0; const late=makePlayer("LateJoiner"); join(late); run(3);
    expect(commands.some(c=>c.startsWith('kick "LateJoiner"') && c.includes("lockdown")), "players joining during lockdown are kicked");
    expect(cmd("lockdown",adm).message.includes("ON"), "-lockdown shows status");
    fm=await fromMenu(adm,42); run(3);
    expect(!isLockdown(), "clicking lockdown again turns it off");
    commands.length=0; const later=makePlayer("AfterLockdown"); join(later); run(3);
    expect(!commands.some(c=>c.startsWith('kick "AfterLockdown"')), "players can join again after lockdown");
    const c1=cmd("lockdown",null,"on"); run(2); const wasOn=isLockdown(); const c2=cmd("lockdown",null,"off"); run(2);
    expect(c1.status===0 && wasOn && c2.status===0, "console can use -lockdown");
    expect(!isLockdown(), "lockdown off again");
  }
  // banned items page
  {
    const fromMenu=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>({selection:x}))); world.afterEvents.itemUse.fire({source:who,itemStack:new ItemStack("rubedo:gui")}); await tick(sel.length+4); return shown.slice(k); };
    const { isItemBanned } = await import("../scripts/core/itembans.js");
    let fm=await fromMenu(gm,40);
    expect(label(fm[0].buttons[40]).includes("Banned Items") && fm[1].buttons.some(b=>label(b).includes("All *_spawn_egg")), "menu → Banned Items lists the banned items");
    expect(fm[0].buttons[40].icon!==fm[0].buttons[48].icon, "Banned Items (nether star) doesn't look like Close (barrier)");
    expect(label(fm[0].buttons[48]).includes("Close") && label(fm[0].buttons[50]).includes("Rubedo Settings") && !label(fm[0].buttons[49]).includes("Close"), "main menu: Close moved left (48), Rubedo Settings on its right (50)");
    { const ui=await fromMenu(gm,50); await tick(3);
      expect(ui[1]?.title==="Rubedo Settings" && ui[1].buttons.some(b=>b.text.includes("Auto Mod")), "the chest's Rubedo Settings button opens the button menu"); }
    const eggSlot=fm[1].buttons.findIndex(b=>label(b).includes("*_spawn_egg"));
    fm=await fromMenu(gm,40,eggSlot); run(1);
    expect(!isItemBanned("minecraft:creeper_spawn_egg"), "clicking a banned item unbans it");
    gm.inv[2]=new ItemStack("minecraft:tnt");
    fm=await fromMenu(gm,40,48);
    const pick=fm[2]; const tntSlot=pick.buttons.findIndex(b=>label(b).includes("Tnt"));
    expect(tntSlot>=0 && label(pick.buttons[tntSlot]).includes("Click to ban"), "Ban an item shows your inventory");
    fm=await fromMenu(gm,40,48,tntSlot); run(1);
    expect(isItemBanned("minecraft:tnt") && gm.inv[2], "clicking your item bans it (you keep yours)");
    expect(op.msgs.some(m=>m.includes("banned the item §fminecraft:tnt")) || world.getPlayers().filter(p=>p.hasTag("Op")).every(p=>p.msgs.some(m=>m.includes("banned the item"))), "admins are told about item bans");
    fm=await fromMenu(gm,40,50); run(1);
    expect(!isItemBanned("minecraft:tnt") && isItemBanned("minecraft:creeper_spawn_egg"), "reset button restores the default list");
    gm.inv[2]=undefined;
  }
  // banned players page
  {
    const fromMenu=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>({selection:x}))); world.afterEvents.itemUse.fire({source:who,itemStack:new ItemStack("rubedo:gui")}); await tick(sel.length+4); return shown.slice(k); };
    let fm=await fromMenu(gm,31);
    expect(label(fm[0].buttons[31]).includes("Banned Players"), "main menu has Banned Players");
    const list=fm[1]; const gSlot=list.buttons.findIndex(b=>label(b).includes("§cGriefer§r"));
    expect(gSlot>=0 && label(list.buttons[gSlot]).includes("Reason: §fHacking") && label(list.buttons[gSlot]).includes("Time left"), "banned players are listed with reason and time left");
    fm=await fromMenu(gm,31,gSlot,24);
    expect(label(fm[2].buttons[20]).includes("YES, unban Griefer") && cmd("bans",staff).message.includes("Griefer"), "unban asks first; cancel keeps the ban");
    fm=await fromMenu(gm,31,gSlot,20); run(1);
    expect(!cmd("bans",staff).message.includes("Griefer") && staff.msgs.some(m=>m.includes("unbanned §eGriefer")), "click a banned player, then YES: unbanned (staff are told)");
  }
  // ender chest viewer
  {
    const fromMenu=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>typeof x==="function"?x:{selection:x})); world.afterEvents.itemUse.fire({source:who,itemStack:new ItemStack("rubedo:gui")}); await tick(sel.length+4); return shown.slice(k); };
    const findHead=(form,name)=>form.buttons.findIndex(b=>label(b).includes(`§e${name}§r`));
    const ec=makePlayer("Enderman"); join(ec); run(1);
    const relic=new ItemStack("minecraft:diamond_sword"); relic.nameTag="Ender Relic"; ec.ender[2]=relic;
    for(let i=1;i<36;i++) gm.inv[i]=undefined;
    const head=findHead((await fromMenu(gm,20))[1],"Enderman");
    let fm=await fromMenu(gm,20,head);
    expect(label(fm[2].buttons[52]).includes("Enderman §eEnder Chest") && label(fm[2].buttons[52]).includes("1/27"), "inventory page has a View Ender Chest button");
    fm=await fromMenu(gm,20,head,52);
    const ep=fm[3];
    expect(ep && label(ep.buttons[2]).includes("Ender Relic") && label(ep.buttons[0]).includes("empty ender chest slot"), "ender chest page shows their 27 ender slots");
    fm=await fromMenu(gm,20,head,52,2);
    expect(!ec.ender[2] && gm.inv.includes(relic), "click an ender item: it moves to you (the same item, NBT kept)");
    fm=await fromMenu(gm,20,head,52,5);
    const give=fm[4]; const relicSlot=give.buttons.findIndex(b=>label(b).includes("Ender Relic"));
    expect(relicSlot>=0 && label(give.buttons[relicSlot]).includes("ender chest slot 6"), "click an empty ender slot, then pick your item");
    fm=await fromMenu(gm,20,head,52,5,relicSlot);
    expect(ec.ender[5]===relic && !gm.inv.includes(relic), "the item goes into exactly that ender chest slot");
    // staff's ender chest is view only for staff
    staff.ender[0]=new ItemStack("minecraft:diamond");
    const sh=findHead((await fromMenu(gm,20))[1],"Mod");
    fm=await fromMenu(gm,20,sh,52);
    expect(label(fm[3].buttons[0]).includes("Diamond") && !label(fm[3].buttons[0]).includes("Click to take"), "staff can only view another staff member's ender chest");
    fm=await fromMenu(gm,20,sh,52,0);
    expect(staff.ender[0], "...and clicking takes nothing");
    // offline
    const { openEnder } = await import("../scripts/gui/chestgui.js");
    const ecId=ec.id; leave(ec); const mBefore=gm.msgs.length; openEnder(gm,ecId); await tick(2);
    expect(gm.msgs.slice(mBefore).some(m=>m.includes("Ender chests can only be opened while they're online")), "ender chests only open while the player is online");
    staff.ender[0]=undefined;
    // hacked items are destroyed, not given to staff
    const hk=makePlayer("Hider"); join(hk); run(1); hk.gm="Creative";
    const k32=new ItemStack("minecraft:diamond_sword"); k32.nameTag="32k"; k32.ench=[{type:{id:"sharpness",maxLevel:5},level:255}]; hk.ender[1]=k32;
    const hh=findHead((await fromMenu(gm,20))[1],"Hider");
    fm=await fromMenu(gm,20,hh,52,1);
    expect(!hk.ender[1] && !gm.inv.includes(k32) && gm.msgs.some(m=>m.includes("Destroyed a hacked/banned item")), "clicking a hacked item destroys it instead of giving it to staff");
    hk.gm="Survival"; hk.ender[3]=new ItemStack("minecraft:command_block"); run(21);
    expect(!hk.ender[3], "the anti-cheat scans ender chests too");
    // giving an illegal item is refused, the admin keeps it
    const tgtP=makePlayer("Receiver"); join(tgtP); run(1);
    const kb=new ItemStack("minecraft:stick"); kb.nameTag="KB stick"; kb.ench=[{type:{id:"knockback",maxLevel:2},level:1000}];
    for(let i=0;i<36;i++) gm.inv[i]=undefined; gm.inv[4]=kb; tgtP.ender.fill(undefined);
    const rh=findHead((await fromMenu(gm,20))[1],"Receiver");
    fm=await fromMenu(gm,20,rh,47);
    const gp=fm[3]; const kbSlot=gp.buttons.findIndex(b=>label(b).includes("KB stick"));
    expect(kbSlot>=0 && label(gp.buttons[kbSlot]).includes("Illegal item") && label(gp.buttons[kbSlot]).includes("can't be given"), "give page marks illegal items (Knockback 1000 stick)");
    fm=await fromMenu(gm,20,rh,47,kbSlot); run(2);
    expect(gm.inv[4]===kb && !tgtP.inv.includes(kb), "clicking it gives nothing; you keep the item");
    fm=await fromMenu(gm,20,rh,52,0);
    const eg=fm[4]; const kbE=eg.buttons.findIndex(b=>label(b).includes("KB stick"));
    expect(kbE>=0 && label(eg.buttons[kbE]).includes("Illegal item"), "ender chest give page marks it too");
    // the item turns illegal after the page was drawn: refused on click
    const plain=new ItemStack("minecraft:stick"); plain.nameTag="Plain stick"; gm.inv[4]=plain;
    const fresh=(await fromMenu(gm,20,rh,47))[3]; const pSlot=fresh.buttons.findIndex(b=>label(b).includes("Plain stick"));
    const before=gm.msgs.length;
    fm=await fromMenu(gm,20,rh,47,pSlot,()=>{ plain.ench=[{type:{id:"knockback",maxLevel:2},level:1000}]; return {selection:0}; }); run(2);
    expect(gm.inv[4]===plain && !tgtP.inv.includes(plain) && gm.msgs.slice(before).some(m=>m.includes("Not given: that item is illegal")), "checked again on click: illegal items are never given");
    gm.inv[4]=undefined;
  }

  // non-staff
  n=shown.length;
  world.afterEvents.itemUse.fire({source:bob,itemStack:new ItemStack("rubedo:gui")}); await tick(2);
  expect(shown.length===n, "non-staff can't open the GUI");
  bob.inv[0]=new ItemStack("rubedo:gui"); bob.inv[7]=new ItemStack("rubedo:gui"); bob.inv[20]=new ItemStack("rubedo:gui"); const before=bob.msgs.length; run(4);
  expect(!bob.inv[0] && !bob.inv[7] && !bob.inv[20], "non-staff lose every GUI item, not just the held one");
  bob.inv[3]=new ItemStack("rubedo:gui"); run(4);
  expect(!bob.inv[3] && bob.msgs.slice(before).filter(m=>m.includes("Only Rubedo staff")).length===1, "non-staff warning isn't spammed");
  run(400);
  expect(!gm.msgs.some(m=>m.includes("Two Rubedo packs")), "no duplicate warning with one pack (own heartbeat ignored)");
  system.afterEvents.scriptEventReceive.fire({id:"rubedo:instance",message:"someoneelse|2.2.5"}); run(20*60);
  expect(gm.msgs.some(m=>m.includes("Two Rubedo packs") && m.includes("v2.2.5")), "staff are warned when a second Rubedo pack is running");
}

// ── Rubedo Settings form (-gui) + reports
{
  const tick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
  const { moduleOn } = await import("../scripts/core/utils.js");
  const { isItemBanned } = await import("../scripts/core/itembans.js");
  const { getAppealLink } = await import("../scripts/moderation/ban.js");
  const { openReports } = await import("../scripts/moderation/report.js");
  const viaMenu=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>typeof x==="number"?{selection:x}:x)); cmd("gui",who); await tick(sel.length+4); return shown.slice(k); };
  const rep=makePlayer("Reporter"); const ben=makePlayer("Talking Ben3117"); join(rep); join(ben); run(2);
  // reports
  const sm=staff.msgs.length;
  let rr=cmd("report",rep,[ben],"Flying in survival"); run(1);
  expect(rr===undefined && rep.msgs.some(m=>m.includes("report on") && m.includes("Talking Ben3117")), "a member can -report a player");
  expect(staff.msgs.slice(sm).some(m=>m.includes("REPORT") && m.includes("Reporter") && m.includes("Flying in survival")), "online staff get an alert");
  expect(cmd("reports",staff).message.includes("Talking Ben3117") && cmd("reports",staff).message.includes("Flying in survival"), "-reports lists it");
  expect(cmd("reports",rep).status===1, "members can't read reports");
  cmd("report",rep,[rep],"me"); run(1);
  expect(rep.msgs.at(-1).includes("can't report yourself"), "you can't report yourself");
  cmd("report",rep,[bob],"spam"); run(1);
  expect(rep.msgs.at(-1).includes("wait") && openReports().length===1, "members wait 60s between reports");
  const realNow2=Date.now; Date.now=()=>realNow2()+61000;
  cmd("report",rep,[ben],"again"); run(1);
  expect(rep.msgs.at(-1).includes("already reported") && openReports().length===1, "the same report isn't filed twice");
  Date.now=realNow2;
  expect(cmd("report",null,[ben],"x").status===1, "the console can't file reports");
  // -gui opens the settings form, not the chest
  let f=await viaMenu(staff);
  const main=f[0];
  expect(main && main.title==="Rubedo Settings" && !main.modal && main.buttons.length===12, "-gui opens Rubedo Settings (a button list)");
  expect(main.buttons[0].text.includes("Auto Mod") && main.buttons[1].text.includes("Banned Items") && main.buttons[3].text.includes("1 open") && main.buttons[4].text.includes("Roles") && main.buttons[5].text.includes("Players") && main.buttons[6].text.includes("Ore Alerts") && main.buttons[7].text.includes("Admin Log") && main.buttons[8].text.includes("Player History") && main.buttons[9].text.includes("Self-check") && main.buttons[10].text.includes("Operators") && main.buttons[11].text.includes("Chest GUI"), "buttons: Auto Mod, Banned Items, Chat, Reports, Roles, Players, Ore Alerts, Admin Log, Player History, Self-check, Operators, Chest GUI");
  expect(main.buttons.every(b=>!b.icon || b.icon.startsWith("textures/")), "buttons have texture icons");
  expect(main.buttons[1].icon==="textures/items/nether_star", "Banned Items uses the nether star here too");
  expect(!main.buttons.some(b=>/Lockdown|Appeal/.test(b.text)), "staff don't see admin-only buttons");
  f=await viaMenu(op);
  expect(f[0].buttons.some(b=>b.text.includes("Lockdown")) && f[0].buttons.some(b=>b.text.includes("Appeal Link")), "admins see Lockdown and Appeal Link");
  const um=rep.msgs.length; f=await viaMenu(rep);
  expect(f.length===0, "members can't open the settings");
  // busy (chat open) -> retried
  f=await viaMenu(staff,{canceled:true,cancelationReason:"UserBusy"});
  expect(f.length===2 && f[1].title==="Rubedo Settings", "-gui waits until chat is closed");
  // Auto Mod toggles
  const was=moduleOn("fly");
  const { moduleConfig, flag } = await import("../scripts/core/utils.js");
  const { actionLevel } = await import("../scripts/gui/chestgui.js");
  const { db_settings } = await import("../scripts/core/db.js");
  const flyAt=(c)=>c.findIndex(x=>x.type==="toggle" && x.label.includes("Fly"));
  f=await viaMenu(staff,0,(c)=>({formValues:c.map((x,i)=>i===flyAt(c)?!x.value:x.value)}));
  const am=f[1]; const fi=am?flyAt(am.controls):-1;
  expect(am?.modal && am.title==="Auto Mod" && fi>=0 && moduleOn("fly")===!was, "Auto Mod: toggles turn checks on and off");
  { const tg=am.controls.filter(x=>x.type==="toggle"); const heads=tg.filter(x=>x.label.includes("— ")).map(x=>x.label.match(/— (.*?) —/)[1]);
    expect(heads.join(",")==="Movement checks,Combat checks,Block checks,Item and player checks,Chat checks" && tg[0].label.includes("Punishments") && tg[1].label.includes("Movement checks") && tg[1].label.includes("Fly") && tg.some(x=>x.label.includes("Block checks") && x.label.includes("Nuker")) && tg.some(x=>x.label.includes("Chest Stealer")), "Auto Mod (the UI) has the same category headings as the chest GUI"); }
  const pd=am.controls[fi+1];
  expect(pd?.type==="dropdown" && pd.label.includes("Punishment") && pd.items[pd.value]==="Kick" && pd.items.includes("Ban forever") && !pd.items.includes("Mute"), "under each check: a Punishment dropdown on its current setting (fly: Kick)");
  const sp=am.controls.findIndex(x=>x.type==="toggle" && x.label.includes("Anti-Spam"));
  expect(am.controls[sp+1].items.includes("Mute") && am.controls[sp+1].items[am.controls[sp+1].value]==="Mute", "chat checks can also Mute");
  const ns=am.controls.findIndex(x=>x.type==="toggle" && x.label.includes("Name Spoof"));
  expect(am.controls[ns+1]?.type==="dropdown" && am.controls[ns+1].items[am.controls[ns+1].value]==="Kick" && !am.controls[ns+1].items.includes("Mute"), "Name Spoof has a Punishment dropdown too (default Kick)");
  expect(am.controls.at(-1).label.includes("Reset"), "last switch resets");
  expect(f[2]?.title==="Rubedo Settings", "back to the menu after saving");
  // fly → Ban 1 day
  f=await viaMenu(staff,0,(c)=>({formValues:c.map((x,i)=>i===flyAt(c)+1?x.items.indexOf("Ban 1 day"):x.value)}));
  expect(moduleConfig("fly").action==="ban" && moduleConfig("fly").banMinutes===1440 && actionLevel("fly")==="ban", "pick Ban 1 day: fly now bans");
  { const k=shown.length; responses.push({selection:24},{selection:20}); world.afterEvents.itemUse.fire({source:staff,itemStack:new ItemStack("rubedo:gui")}); await tick(7);
    const sp2=shown[k+2]; const lab=(b)=>(b.text?.rawtext??[]).map(t=>t.text).join("");
    const flyPane=sp2?.buttons.find(b=>lab(b).includes("Fly") && lab(b).includes("Ban"));
    expect(!!flyPane && lab(flyPane).includes("ban for 1d"), "the chest settings page shows it: Fly's pane says Ban (black) for 1 day"); }
  const cheat=makePlayer("FlyGuy"); join(cheat); run(2); commands.length=0;
  flag(cheat,"fly","test",40); run(3);
  expect(kicked("FlyGuy") && commands.find(c=>c.startsWith('kick "FlyGuy"')).includes("banned"), "a flyer is now banned instead of kicked");
  cmd("unban",null,"FlyGuy"); run(1); leave(cheat);
  // Punishments switch (top of Auto Mod): off = alerts only
  { const { LIVE: LV } = await import("../scripts/config.js");
    const pAt=(c)=>c.findIndex(x=>x.type==="toggle" && x.label.includes("Punishments"));
    await viaMenu(staff,0,(c)=>({formValues:c.map((x,i)=>i===pAt(c)?false:x.value)}));
    const c2=makePlayer("NoPunish"); join(c2); run(2); commands.length=0; const n0=logs.length;
    flag(c2,"fly","test",40); run(3);
    expect(!LV.autoPunish && !kicked("NoPunish") && logs.slice(n0).some(l=>l.includes("NoPunish failed fly")) && op.msgs.some(m=>m.includes("Punishments")), "Auto Mod → Punishments OFF: cheaters are only flagged, nobody is kicked or banned (admins are told)");
    const bad2=makePlayer("Bad<Name2"); join(bad2); run(3);
    expect(!commands.some(c=>c.startsWith('kick "Bad<Name2"')), "…a bad name isn't kicked either, just an alert");
    await viaMenu(staff,0,(c)=>({formValues:c.map((x,i)=>i===pAt(c)?true:x.value)}));
    expect(LV.autoPunish, "…and switched back ON");
    leave(c2); leave(bad2); }
  // back to Kick (the config.js default) removes the override
  f=await viaMenu(staff,0,(c)=>({formValues:c.map((x,i)=>i===flyAt(c)+1?x.items.indexOf("Kick"):x.value)}));
  expect(moduleConfig("fly").action==="kick" && db_settings.get("action.fly")===undefined, "picking the default again removes the in-game change");
  // name spoof → Ban 7 days
  { const nsAt=(c)=>c.findIndex(x=>x.type==="toggle" && x.label.includes("Name Spoof"));
    await viaMenu(staff,0,(c)=>({formValues:c.map((x,i)=>i===nsAt(c)+1?x.items.indexOf("Ban 7 days"):x.value)}));
    expect(moduleConfig("nameSpoof").action==="ban" && actionLevel("nameSpoof")==="ban", "pick Ban 7 days for Name Spoof");
    commands.length=0; const bad=makePlayer("Evil<Name"); join(bad); run(3);
    expect(commands.some(c=>c.startsWith('kick "Evil<Name"') && c.includes("banned")) && cmd("bans",op).message.includes("Evil<Name"), "an invalid name is now banned");
    cmd("unban",null,"Evil<Name"); run(1); leave(bad);
    commands.length=0; const dup=makePlayer("Mod"); join(dup); run(3);
    expect(commands.some(c=>c.startsWith('kick "Mod"') && !c.includes("banned")) && !cmd("bans",op).message.includes("Mod"), "a duplicate name is only kicked, so the real player isn't banned");
    leave(dup);
    await viaMenu(staff,0,(c)=>({formValues:c.map((x,i)=>i===nsAt(c)+1?x.items.indexOf("Kick"):x.value)}));
    expect(moduleConfig("nameSpoof").action==="kick", "Name Spoof back to Kick"); }
  // spam → No punishment, then reset
  await viaMenu(staff,0,(c)=>{ const s2=c.findIndex(x=>x.type==="toggle" && x.label.includes("Anti-Spam")); return {formValues:c.map((x,i)=>i===s2+1?0:x.value)}; });
  expect(moduleConfig("spam").action==="none" && actionLevel("spam")==="none", "spam set to No punishment: white pane");
  f=await viaMenu(staff,0,(c)=>({formValues:c.map((x,i)=>i===c.length-1 ? true : x.value)}));
  expect(moduleOn("fly")===true && moduleConfig("spam").action==="mute", "Reset puts every check and punishment back to its default");
  // Banned items
  f=await viaMenu(staff,1,0,{formValues:["diamond_hoe"]});
  expect(isItemBanned("minecraft:diamond_hoe") && f[3]?.buttons.some(b=>b.text.includes("diamond_hoe")), "Banned Items: type an item to ban it");
  const bm=staff.msgs.length; f=await viaMenu(staff,1,0,{formValues:["bad item!!"]});
  expect(staff.msgs.slice(bm).some(m=>m.includes("isn't an item ID")), "nonsense item names are refused");
  const lst=(await viaMenu(staff,1))[1]; const hoe=lst.buttons.findIndex(b=>b.text.includes("diamond_hoe"));
  f=await viaMenu(staff,1,hoe,0);
  expect(!isItemBanned("minecraft:diamond_hoe") && f[2]?.title==="Unban item?", "tap a banned item, then Unban");
  // Reports in the menu
  f=await viaMenu(staff,3,0);
  expect(f[1]?.title==="Reports" && f[2]?.title.includes("Talking Ben3117") && f[2].body.includes("Flying in survival") && f[2].body.includes("online"), "Reports: open one to see who, why and when");
  expect(f[2].buttons[0].text.includes("inventory"), "online players' inventory is one tap away");
  f=await viaMenu(staff,3,0,1);
  expect(openReports().length===0 && f[3]?.title==="Reports", "Dismiss removes the report");
  // Appeal link (admin)
  const apIdx=(await viaMenu(op))[0].buttons.findIndex(b=>b.text.includes("Appeal"));
  f=await viaMenu(op,apIdx,{formValues:["https://discord.gg/rubedo"]});
  expect(getAppealLink()==="https://discord.gg/rubedo", "admins can change the appeal link");
  commands.length=0; const bnd=makePlayer("Banned1"); join(bnd); cmd("ban",op,[bnd],undefined,undefined,"test"); run(2);
  expect(commands.some(c=>c.startsWith('kick "Banned1"') && c.includes("discord.gg/rubedo")), "the ban screen shows the new appeal link");
  cmd("unban",null,"Banned1"); run(1);
  f=await viaMenu(op,apIdx,{formValues:[""]});
  expect(getAppealLink().includes("your-server"), "empty = back to the config.js link");
  // Chat (slow mode)
  f=await viaMenu(staff,2,(c)=>({formValues:[c[0].items.indexOf("5 seconds")]}));
  if (BETA_MODE) {
    const { getSlowMode } = await import("../scripts/moderation/spam.js");
    expect(f[1]?.modal && getSlowMode()===5, "Chat: pick a slow mode");
    await viaMenu(staff,2,{formValues:[0]});
    expect(getSlowMode()===0, "slow mode back off");
  } else expect(f[1] && !f[1].modal && f[1].body.includes("beta build"), "Chat: explains slow mode needs the beta build");
  // chest GUI button
  f=await viaMenu(staff,11);
  expect(f[1] && f[1].buttons.length===54, "Chest GUI button opens the chest GUI");
  cmd("reports",op,"clear"); run(1);
  leave(rep); leave(ben); leave(bnd);
}

// ── Roles: Member < Staff < Admin < Co-Owner < Owner, plus custom roles
{
  const tick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
  const { roleOf } = await import("../scripts/moderation/roles.js");
  const { permLevel, isStaff, isAdmin } = await import("../scripts/core/utils.js");
  const { canPunish } = await import("../scripts/moderation/staff.js");
  const asO=(p)=>({sourceType:"Entity",sourceEntity:p,initiator:p});
  expect(roleOf(op).id==="owner" && op.hasTag("Owner"), "the first /function rubedo/op becomes the Owner");
  { const k=shown.length; cmd("gui",op); await tick(4); const m=shown[k];
    expect(m && m.body.includes("§4Owner") && !m.body.includes("admin"), "the settings menu greeting shows your real role (Owner, not admin)");
    const k2=shown.length; world.afterEvents.itemUse.fire({source:op,itemStack:new ItemStack("rubedo:gui")}); await tick(4);
    const lab=(b)=>(b.text?.rawtext??[]).map(t=>t.text).join("");
    expect(shown[k2] && lab(shown[k2].buttons[4]).includes("§4Owner") && !lab(shown[k2].buttons[4]).includes("Admin"), "the chest GUI greeting shows it too"); }
  expect(roleOf(staff).id==="staff", "-op players are Staff");
  const mk=(n)=>{ const p=makePlayer(n); join(p); return p; };
  const cee=mk("Cee"), dee=mk("Dee"), ell=mk("Ell"), fan=mk("Fan"); run(2);
  expect(cmd("role",fan).message.includes("Member"), "anyone can see their role with -role");
  expect(cmd("role",fan,[ell],"Staff").status===1, "members can't give roles");
  let rr=cmd("role",op,[cee],"Co-Owner"); run(1);
  expect(rr===undefined && roleOf(cee).id==="coowner" && isAdmin(cee), "Owner makes Cee Co-Owner");
  cmd("role",cee,[dee],"admin"); run(1);
  expect(roleOf(dee).id==="admin", "Co-Owner gives Admin");
  expect(cmd("role",dee,[ell],"Admin").status===1, "an Admin can't give Admin (only roles below theirs)");
  cmd("role",dee,[ell],"staff"); run(1);
  expect(roleOf(ell).id==="staff", "an Admin gives Staff");
  expect(cmd("role",dee,[cee],"member").status===1 && roleOf(cee).id==="coowner", "nobody can change someone at or above their role");
  expect(cmd("role",cee,[dee],"owner").status===1, "only the Owner hands over ownership");
  expect(cmd("deop",dee,"Cee").status===1 && isAdmin(cee), "an Admin can't -deop a Co-Owner");
  cmd("role",cee,[ell],"admin"); run(1);
  expect(!canPunish(asO(dee),ell) && !canPunish(asO(dee),cee) && canPunish(asO(cee),dee) && canPunish(asO(op),cee), "Admins can't ban other Admins or higher; higher roles can");
  // ownership hand-over
  cmd("role",op,[cee],"owner"); run(1);
  expect(roleOf(cee).id==="owner" && roleOf(op).id==="coowner", "the Owner hands over ownership and becomes Co-Owner");
  cmd("role",cee,[op],"owner"); run(1);
  expect(roleOf(op).id==="owner" && roleOf(cee).id==="coowner", "and back");
  // custom roles
  const fm=fan.msgs.length;
  cmd("rolecreate",dee,"VIP","member","gold"); run(1);
  expect(dee.msgs.slice(-4).some(m=>m.includes("Made the role") && m.includes("§6[VIP]")), "-rolecreate VIP member gold");
  cmd("rolecreate",dee,"Boss","admin","red"); run(1);
  expect(dee.msgs.slice(-4).some(m=>m.includes("less access than yours")), "Admins can't make roles with Admin access");
  expect(cmd("rolecreate",dee,"X","member","rainbow").status===1, "unknown colours are refused");
  cmd("role",dee,[fan],"vip"); run(1);
  expect(fan.hasTag("rubedo:role:vip") && permLevel(fan)===0 && roleOf(fan).name==="VIP", "a member-access custom role is just a rank");
  cmd("rolecreate",cee,"Helper","staff","aqua"); run(1); cmd("role",cee,[fan],"Helper"); run(1);
  expect(isStaff(fan) && !isAdmin(fan) && roleOf(fan).name==="Helper" && !fan.hasTag("rubedo:role:vip"), "a staff-access custom role gives staff access (one role at a time)");
  expect(cmd("roles",fan).message.includes("Helper") && cmd("roles",fan).message.includes("Fan"), "-roles lists every role and who has it");
  cmd("roledelete",cee,"Helper"); run(1);
  expect(!isStaff(fan) && roleOf(fan).id==="member", "deleting a role makes its players members");
  if (BETA_MODE) {
    const chat=(p,message)=>world.beforeEvents.chatSend.fire({sender:p,message,cancel:false});
    cmd("role",dee,[fan],"vip"); run(1); chat(fan,"hi all"); run(1);
    expect(bob.msgs.some(m=>m.includes("§6[VIP]§r <Fan> hi all")), "custom roles show in chat: [VIP] <Fan> hi all");
  }
  // chest GUI: Roles (name tag) at the bottom of the main menu
  const label=(b)=>(b.text?.rawtext??[]).map(t=>t.text).join("");
  const fromMenu=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>({selection:x}))); world.afterEvents.itemUse.fire({source:who,itemStack:new ItemStack("rubedo:gui")}); await tick(sel.length+4); return shown.slice(k); };
  let g=await fromMenu(cee,49);
  const rp=g[1];
  expect(label(g[0].buttons[49]).includes("Roles") && rp && label(rp.buttons[19]).includes("You:") && label(rp.buttons[19]).includes("Co-Owner"), "main menu → Roles (name tag); left: your role");
  expect(["Member","Staff","Admin","Co-Owner","Owner"].every((n,i)=>label(rp.buttons[21+i]).includes(n)) && rp.buttons[20].icon===rp.buttons[26].icon && rp.buttons[20].icon===rp.buttons[18].icon && rp.buttons[20].icon!==rp.buttons[19].icon, "middle row: pane, you, pane, Member, Staff, Admin, Co-Owner, Owner, pane");
  expect(label(rp.buttons[24]).includes("can't give") && label(rp.buttons[22]).includes("Click"), "roles you can't give say so");
  g=await fromMenu(cee,49,22);
  const fanSlot=g[2]?.buttons.findIndex(b=>label(b).includes("§eFan§r"));
  expect(fanSlot>0 && label(g[2].buttons[fanSlot]).includes("make them"), "click Staff: pick a player");
  g=await fromMenu(cee,49,22,fanSlot); run(1);
  expect(roleOf(fan).id==="staff" && g[3] && label(g[3].buttons[19]).includes("You:"), "clicking the player gives the role, back to Roles");
  // settings UI: Roles
  const viaMenu=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>typeof x==="number"?{selection:x}:x)); cmd("gui",who); await tick(sel.length+4); return shown.slice(k); };
  let u=await viaMenu(cee,4);
  expect(u[1]?.title==="Roles" && u[1].body.includes("Co-Owner") && u[1].buttons.some(b=>b.text.includes("[VIP]")), "Settings → Roles lists your role and the custom roles");
  u=await viaMenu(cee,4,1,(c)=>({formValues:["Builder",c[1].items.findIndex(x=>x.includes("Green")),1]}));
  expect(roleOf(fan).id==="staff" && (await import("../scripts/core/utils.js")).customRoles().some(r=>r.name==="Builder" && r.color==="§a" && r.level===1), "make a custom role in the UI (name, colour, access)");
  u=await viaMenu(cee,4,0,(c)=>({formValues:[c[0].items.findIndex(x=>x.startsWith("Ell")),c[1].items.findIndex(x=>x.includes("Builder"))]}));
  expect(roleOf(ell).name==="Builder", "give a role in the UI");
  u=await viaMenu(fan,4);
  expect(u[1] && !u[1].buttons.some(b=>b.text.includes("Give a role")), "staff can look but not change roles");
  for (const p of [cee,dee,ell,fan]) leave(p);
}

// ── v2.14.0: Players menu, whitelist, ender chest wipe
{
  const tick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
  const { exempt, whitelistOf, getViolations } = await import("../scripts/core/utils.js");
  const { isFrozen } = await import("../scripts/moderation/freeze.js");
  const label=(b)=>(b.text?.rawtext??[]).map(t=>t.text).join("");
  const viaMenu=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>typeof x==="number"?{selection:x}:x)); cmd("gui",who); await tick(sel.length+4); return shown.slice(k); };
  const btn=(form,txt)=>form.buttons.findIndex(b=>String(b.text??"").includes(txt));
  const pl=makePlayer("Pip"); join(pl); run(2);
  // whitelist command
  expect(cmd("whitelist",staff,[pl],"auto").status===1, "staff can't whitelist (admins and up only)");
  cmd("whitelist",op,[pl],"auto"); run(1);
  expect(whitelistOf(pl)==="auto" && exempt(pl,"fly") && exempt(pl,"gamemode") && !exempt(pl,"nuker") && !exempt(pl,"cbe"), "auto whitelist: only fly + gamemode skip them");
  expect(op.msgs.some(m=>m.includes("whitelisted") && m.includes("Pip")), "admins are alerted");
  expect(cmd("whitelist",op).message.includes("Pip"), "-whitelist lists whitelisted players");
  cmd("whitelist",op,[pl],"full"); run(1);
  expect(whitelistOf(pl)==="full" && exempt(pl,"nuker") && exempt(pl,"cbe") && exempt(pl,"spam") && !pl.hasTag("Staff") && cmd("ban",pl,[bob]).status===1, "full whitelist skips every check but gives no staff powers");
  cmd("whitelist",op,[pl],"off"); run(1);
  expect(!whitelistOf(pl) && !exempt(pl,"fly"), "-whitelist off removes it");
  expect(reg.cmds["rubedo:whitelist"] && cmd("whitelist",op).message.includes("Nobody"), "nobody left on the list");
  // Players menu
  let f=await viaMenu(op,7);
  const list=f[1];
  const pi=list && btn(list,"Pip");
  { const k=shown.length; cmd("gui",op); await tick(4); const mm=shown[k]; expect(mm.buttons[btn(mm,"Players")].icon==="textures/ui/rubedo_earth", "the Players button has an Earth icon (in Rubedo's resource pack)"); }
  expect(list?.title==="Players" && pi>=0 && list.buttons[pi].text.includes("Member") && list.buttons[pi].text.includes("survival"), "Settings → Players lists everyone with their status");
  f=await viaMenu(op,7,pi);
  const page=f[2];
  {
    // spam mutes on the player page, with a logged reset button
    const H=await import("../scripts/moderation/history.js");
    H.addSpamMute(pl,(n)=>[1,2,3,5,8][n-1]??0); H.addSpamMute(pl,(n)=>[1,2,3,5,8][n-1]??0);
    const pg=(await viaMenu(op,7,pi))[2];
    const ri=btn(pg,"Reset spam mutes");
    expect(pg.body.includes("Spam mutes: §e2") && pg.body.includes("next: §f3m") && ri>=0, "the player page shows their spam mutes and the next length, with a Reset button");
    await viaMenu(op,7,pi,ri);
    expect(H.spamMutesOf(pl.id)===0 && (await import("../scripts/core/adminlog.js")).adminLog().some(e=>e.action==="reset spam mutes" && e.target==="Pip"), "Reset spam mutes works and is saved in the Admin Log");
  }
  expect(page && page.body.includes("Role:") && ["View inventory","View ender chest","Kick","Ban","Freeze","Gamemode","Whitelist","Wipe ender chest"].every(t=>btn(page,t)>=0), "a player's page has inventory, ender chest, kick, ban, freeze, gamemode, whitelist and wipe");
  f=await viaMenu(staff,5);
  const sp=f[1] && (await viaMenu(staff,5,btn(f[1],"Pip")))[2];
  expect(sp && btn(sp,"Kick")>=0 && btn(sp,"Gamemode")<0 && btn(sp,"Whitelist")<0 && btn(sp,"Wipe")<0, "staff can kick/freeze but not change gamemode, whitelist or wipe");
  // freeze from the menu
  await viaMenu(op,7,pi,btn(page,"Freeze"));
  expect(isFrozen(pl), "Freeze works from the menu");
  const p2=(await viaMenu(op,7,pi))[2];
  await viaMenu(op,7,pi,btn(p2,"Unfreeze"));
  expect(!isFrozen(pl), "Unfreeze too");
  // gamemode: creative auto-whitelists, survival removes it
  const gm=(await viaMenu(op,7,pi))[2];
  const gmf=(await viaMenu(op,7,pi,btn(gm,"Gamemode")))[3];
  expect(gmf && gmf.body.includes("automatically"), "the gamemode page explains the automatic whitelist");
  await viaMenu(op,7,pi,btn(gm,"Gamemode"),1); run(25);
  expect(pl.getGameMode()==="Creative" && whitelistOf(pl)==="gm" && pl.hasTag("rubedo:wl:gm"), "Creative from the menu: they're whitelisted (fly + gamemode) and not reset by the anti-cheat");
  expect(!getViolations(pl).gamemode, "no gamemode flag");
  await viaMenu(op,7,pi,btn(gm,"Gamemode"),0); world.afterEvents.playerGameModeChange.fire({player:pl,fromGameMode:"Creative",toGameMode:"Survival"}); run(1);
  expect(pl.getGameMode()==="Survival" && !whitelistOf(pl), "back to survival removes the automatic whitelist");
  // whitelist from the menu: Full asks first
  const wp=(await viaMenu(op,7,pi,btn(gm,"Whitelist")))[3];
  expect(wp && wp.body.includes("every") && wp.body.includes("never gives staff"), "the whitelist page explains auto and full, and the safety warning");
  const fullConfirm=(await viaMenu(op,7,pi,btn(gm,"Whitelist"),1))[4];
  expect(fullConfirm && fullConfirm.title==="Full whitelist?" && !whitelistOf(pl), "Full asks for confirmation first");
  await viaMenu(op,7,pi,btn(gm,"Whitelist"),1,0);
  expect(whitelistOf(pl)==="full", "…and whitelists after Yes");
  await viaMenu(op,7,pi,btn(gm,"Whitelist"),2);
  expect(!whitelistOf(pl), "Off from the menu");
  // wipe ender chest (UI): asks first
  pl.ender[0]=new ItemStack("minecraft:diamond"); pl.ender[5]=new ItemStack("minecraft:stone");
  await viaMenu(op,7,pi,btn(gm,"Wipe"),1);
  expect(pl.ender[0] && pl.ender[5], "Cancel keeps the items");
  await viaMenu(op,7,pi,btn(gm,"Wipe"),0);
  expect(!pl.ender[0] && !pl.ender[5] && op.msgs.some(m=>m.includes("Wiped Pip's ender chest (2 stacks)")), "Yes wipes the ender chest");
  // wipe in the chest GUI ender page (slot 50) with a confirm page
  pl.ender[3]=new ItemStack("minecraft:gold_ingot");
  const fromMenu=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>({selection:x}))); world.afterEvents.itemUse.fire({source:who,itemStack:new ItemStack("rubedo:gui")}); await tick(sel.length+4); return shown.slice(k); };
  const plist=(await fromMenu(op,20))[1]; const ps=plist.buttons.findIndex(b=>label(b).includes("§ePip§r"));
  let g=await fromMenu(op,20,ps,52);
  const ep=g[3];
  expect(ep && label(ep.buttons[50]).includes("Wipe ender chest"), "chest GUI ender chest page: Wipe button next to the head");
  g=await fromMenu(op,20,ps,52,50);
  expect(g[4] && label(g[4].buttons[20]).includes("YES, wipe it") && pl.ender[3], "it asks first (YES / Cancel)");
  g=await fromMenu(op,20,ps,52,50,20);
  expect(!pl.ender[3], "YES wipes it");
  g=await fromMenu(staff,20,(await fromMenu(staff,20))[1].buttons.findIndex(b=>label(b).includes("§ePip§r")),52);
  expect(g[3] && !label(g[3].buttons[50]).includes("Wipe"), "staff don't get the wipe button");
  leave(pl);
}

// ── join grace: ignored while loading in, except nuker and crasher
{
  const ph=makePlayer("PhoneAlt"); ph.location={x:5.5,y:64,z:5.5}; joinFresh(ph); run(1);
  expect(isJoining(ph) && exemptFn(ph,"fly") && exemptFn(ph,"speed") && exemptFn(ph,"reach") && exemptFn(ph,"combat") && exemptFn(ph,"cbe"), "a player still loading in is ignored by the checks");
  expect(!exemptFn(ph,"nuker") && !exemptFn(ph,"crasher"), "…except nuker and crasher");
  // floats while loading: no fly flags
  ph.isOnGround=false; for(let i=0;i<60;i++){ ph.location={x:5.5,y:64+i*0.5,z:5.5}; run(1); }
  expect(!(getV(ph).fly) && !(getV(ph).speed), "floating/jumping around while loading doesn't flag fly");
  run(200);
  expect(isJoining(ph), "still loading while they haven't touched the ground (up to 30 s)");
  ph.isOnGround=true; ph.location={x:5.5,y:64,z:5.5}; run(10);
  expect(!isJoining(ph) && !exemptFn(ph,"fly"), "after 10 s and touching the ground, checks apply again");
  const ph2=makePlayer("PhoneAlt2"); ph2.isOnGround=false; joinFresh(ph2); run(30*20+10);
  expect(!isJoining(ph2), "the grace ends after 30 s at the latest");
  leave(ph); leave(ph2);
}

// ── sky jail
{
  const tick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
  const { jailOf } = await import("../scripts/moderation/skyjail.js");
  const viaMenu=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>typeof x==="number"?{selection:x}:x)); cmd("gui",who); await tick(sel.length+4); return shown.slice(k); };
  const btn=(form,txt)=>form.buttons.findIndex(b=>String(b.text??"").includes(txt));
  let gr=makePlayer("SkyGuy"); gr.location={x:120.5,y:70,z:-40.5}; join(gr); run(2);
  // from the menu (staff can)
  const list=(await viaMenu(staff,5))[1]; const gi=btn(list,"SkyGuy");
  const pg=(await viaMenu(staff,5,gi))[2];
  expect(btn(pg,"Sky jail")>=0, "a player's page has Sky jail");
  const sm=staff.msgs.length;
  await viaMenu(staff,5,gi,btn(pg,"Sky jail"),{formValues:[2,"Breaking spawn"]}); run(1);
  expect(jailOf(gr) && Math.abs(gr.location.y-1000)<0.01 && gr.location.x===0.5 && gr.location.z===0.5, "Sky jail sends them to 0, 1000, 0");
  expect(gr.inputPermissions.isPermissionCategoryEnabled(2)===false && gr.effects.slow_falling && gr.effects.resistance?.amplifier===255, "they can't move, and get slow falling + resistance (can't die up there)");
  expect(gr.msgs.some(m=>m.includes("sky jail") && m.includes("Breaking spawn")) && staff.msgs.slice(sm).some(m=>m.includes("SkyGuy") && m.includes("sky jail") && m.includes("Breaking spawn")), "they and staff see the reason");
  expect(exemptFn(gr,"fly") && !exemptFn(gr,"nuker"), "fly etc. ignore them up there; nuker still doesn't");
  expect(gr.titles.some(t=>t.title.includes("You have been flagged!") && t.subtitle.includes("If this was a mistake, contact the Admins immediately!")), "title: You have been flagged! / subtitle: contact the Admins");
  run(20); expect(gr.actionbars.at(-1)?.includes("You are being held in the sky jail") && gr.actionbars.at(-1).includes("Breaking spawn"), "action bar: You are being held in the sky jail | Reason");
  gr.location={x:0.5,y:990,z:0.5}; run(20);
  expect(Math.abs(gr.location.y-1000)<0.01, "if they slip they're put back");
  expect(cmd("skyjail",staff).message.includes("SkyGuy") && cmd("skyjail",staff).message.includes("Breaking spawn"), "-skyjail lists who's up there and why");
  const st=(await viaMenu(staff,5))[1];
  expect(st.buttons[btn(st,"SkyGuy")].text.includes("sky jail"), "the status line says sky jail");
  // rejoin: still jailed
  leave(gr); { const back=makePlayer("SkyGuy"); back.location={x:3,y:64,z:3}; back.effects={}; gr=back; } join(gr); run(25);
  expect(jailOf(gr) && Math.abs(gr.location.y-1000)<0.01, "leaving and rejoining doesn't get them out");
  // bring back
  const l2=(await viaMenu(staff,5))[1]; const gi2=btn(l2,"SkyGuy");
  const pg2=(await viaMenu(staff,5,gi2))[2];
  await viaMenu(staff,5,gi2,btn(pg2,"Bring back")); run(1);
  expect(!jailOf(gr) && gr.location.x===120.5 && gr.location.y===70 && gr.location.z===-40.5, "Bring back returns them exactly where they were");
  expect(gr.inputPermissions.isPermissionCategoryEnabled(2)===true && !gr.effects.slow_falling && !exemptFn(gr,"fly"), "…and they can move again, effects removed, checks back on");
  // commands + protection
  expect(cmd("skyjail",bob,[gr],"x").status===1, "members can't sky jail");
  cmd("skyjail",staff,[op],"nope"); run(1);
  expect(!jailOf(op), "staff can't sky jail an admin");
  cmd("skyjail",staff,[gr],"Spam"); run(1); expect(jailOf(gr)?.reason==="Spam", "-skyjail <player> <reason> works");
  cmd("unskyjail",staff,[gr]); run(1); expect(!jailOf(gr) && gr.location.y===70, "-unskyjail brings them back");
  leave(gr);
}

// ── Nerd Settings (Owner and Co-Owners only)
{
  const tick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
  const cfg=await import("../scripts/config.js");
  const { moduleConfig } = await import("../scripts/core/utils.js");
  const { jailOf } = await import("../scripts/moderation/skyjail.js");
  const mainOf=async(who)=>{ const k=shown.length; cmd("gui",who); await tick(4); return shown[k]; };
  const btn=(form,txt)=>form.buttons.findIndex(b=>String(b.text??"").includes(txt));
  const via=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>typeof x==="number"?{selection:x}:x)); cmd("gui",who); await tick(sel.length+4); return shown.slice(k); };
  const adm=makePlayer("JustAdmin"); adm.addTag("Op"); join(adm); run(1);
  expect(btn(await mainOf(op),"Nerd Settings")>=0, "the Owner sees Nerd Settings");
  expect(btn(await mainOf(adm),"Nerd Settings")<0 && btn(await mainOf(staff),"Nerd Settings")<0, "Admins and Staff don't");
  const ni=btn(await mainOf(op),"Nerd Settings");
  const np=(await via(op,ni))[1];
  expect(np?.title==="Nerd Settings" && ["Join grace","Check limits","Check sensitivity","Anti-spam","Messages and titles","General"].every(t=>btn(np,t)>=0) && btn(np,"Reset ALL")>=0, "pages: join grace, limits, sensitivity, anti-spam, messages, general + reset all");
  // join grace: sliders with the default shown
  let f=await via(op,ni,0,(c)=>({formValues:c.map((x,i)=>i===0?15:x.value)}));
  const gp=f[2];
  expect(gp?.modal && gp.controls[0].type==="slider" && gp.controls[0].label.includes("default 10") && gp.controls[1].label.includes("default 30"), "Join grace page: sliders that show the default");
  expect(cfg.JOIN_GRACE.seconds===15 && cfg.JOIN_GRACE.maxSeconds===30, "changing the minimum to 15 s takes effect right away");
  expect(op.msgs.some(m=>m.includes("Nerd Settings") && m.includes("Minimum seconds → 15")), "admins are told what changed");
  // sensitivity: clicks per second
  const sens=(await via(op,ni,2))[2]; const cps=sens.controls.findIndex(c=>c.label.startsWith("Max clicks per second"));
  await via(op,ni,2,(c)=>({formValues:c.map((x,i)=>i===cps?30:x.value)}));
  expect(cfg.COMBAT.maxCps===30, "Check sensitivity: max CPS 20 → 30");
  const crash=sens.controls.findIndex(c=>c.label.startsWith("Crasher"));
  expect(sens.controls[crash].type==="text", "big numbers (crasher limit) are typed, not a slider");
  await via(op,ni,2,(c)=>({formValues:c.map((x,i)=>i===crash?"lots":x.type==="text"?x.value:x.value)}));
  expect(cfg.MODULES.crasher.maxCoordinate===1_000_000 && op.msgs.some(m=>m.includes("isn't a number")), "typing nonsense is refused and nothing changes");
  // limits: violations + ban length
  const lim=(await via(op,ni,1))[2];
  const flyVl=lim.controls.findIndex(c=>c.label.startsWith("fly: violations")); const nukBan=lim.controls.findIndex(c=>c.label.startsWith("nuker: ban length"));
  expect(lim.controls[nukBan].value==="forever", "nuker ban length shows forever");
  await via(op,ni,1,(c)=>({formValues:c.map((x,i)=>i===flyVl?45:i===nukBan?"3d":x.value)}));
  expect(cfg.MODULES.fly.vl===45 && moduleConfig("nuker").banMinutes===3*1440 && moduleConfig("nuker").action==="ban", "Check limits: fly at 45 violations, nuker ban 3 days");
  // messages: & colour codes, used by the sky jail
  const msg=(await via(op,ni,4))[2]; const ti=msg.controls.findIndex(c=>c.label.startsWith("Sky jail title §8"));
  expect(msg.controls[ti].value.includes("&c&l"), "colour codes are shown as & so they can be typed");
  await via(op,ni,4,(c)=>({formValues:c.map((x,i)=>i===ti?"&4Caught!":x.value)}));
  expect(cfg.MESSAGES.skyJailTitle==="§4Caught!", "&4 is saved as a real colour");
  const vic=makePlayer("Victim"); join(vic); run(1); cmd("skyjail",op,[vic],"test"); run(1);
  expect(vic.titles.at(-1)?.title==="§4Caught!", "the sky jail uses the new title");
  cmd("unskyjail",op,[vic]); run(1); leave(vic);
  // general: chat prefix
  const gen=(await via(op,ni,5))[2]; const pre=gen.controls.findIndex(c=>c.label.startsWith("Chat command prefix"));
  await via(op,ni,5,(c)=>({formValues:c.map((x,i)=>i===pre?"/":x.value)}));
  expect(cfg.LIVE.chatPrefix==="-" && op.msgs.some(m=>m.includes("not /")), "a / prefix is refused (it would clash with slash commands)");
  await via(op,ni,5,(c)=>({formValues:c.map((x,i)=>i===pre?"!":x.value)}));
  expect(cfg.LIVE.chatPrefix==="!", "prefix changed to !");
  if (BETA_MODE) {
    const ev=world.beforeEvents.chatSend.fire({sender:op,message:"!version",cancel:false}); run(2);
    expect(ev.cancel && op.msgs.some(m=>m.includes("Rubedo Revived v")), "!version works with the new prefix");
  }
  // reset this page / everything
  await via(op,ni,5,(c)=>({formValues:c.map((x,i)=>i===c.length-1?true:x.value)}));
  expect(cfg.LIVE.chatPrefix==="-", "Reset this page puts the prefix back to -");
  // saved and re-applied (e.g. after a restart)
  const { applyNerd } = await import("../scripts/core/nerd.js");
  cfg.COMBAT.maxCps=99; applyNerd();
  expect(cfg.COMBAT.maxCps===30, "saved in the world and applied again on load");
  await via(op,ni,np.buttons.length-2,0);
  expect(cfg.JOIN_GRACE.seconds===10 && cfg.COMBAT.maxCps===20 && cfg.MODULES.fly.vl===30 && cfg.MESSAGES.skyJailTitle.includes("flagged") && moduleConfig("nuker").banMinutes===0, "Reset ALL puts everything back (asks first)");
  // an admin can't sneak in
  const before=shown.length; responses.push({selection:ni}); cmd("gui",adm); await tick(5);
  expect(!shown.slice(before).some(s=>s.title==="Nerd Settings"), "admins can't open it");
  leave(adm);
}

// ── player menu pictures + survival flying
{
  const tick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
  const via=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>typeof x==="number"?{selection:x}:x)); cmd("gui",who); await tick(sel.length+4); return shown.slice(k); };
  const btn=(form,txt)=>form.buttons.findIndex(b=>String(b.text??"").includes(txt));
  const fl=makePlayer("Flyboy"); join(fl); run(1);
  const pIdx=btn((await via(op,0))[0],"Players");
  const li=btn((await via(op,pIdx))[1],"Flyboy");
  const page=(await via(op,pIdx,li))[2];
  expect(page.buttons.every(b=>b.icon && b.icon.startsWith("textures/")), "every button on a player's page has a picture: "+page.buttons.filter(b=>!b.icon).map(b=>b.text).join(","));
  const sf=btn(page,"Survival flying");
  expect(sf>=0 && page.buttons[sf].icon==="textures/items/elytra", "Survival flying button (elytra)");
  // world without Education Edition: /ability doesn't exist
  mockFlags.noAbility=true; commands.length=0;
  await via(op,pIdx,li,sf);
  expect(!fl.hasTag("rubedo:wl:fly") && op.msgs.some(m=>m.includes("Education Edition")), "without Education Edition it explains why it can't (and changes nothing)");
  mockFlags.noAbility=false;
  await via(op,pIdx,li,sf);
  expect(fl.hasTag("rubedo:wl:fly") && commands.includes('ability "Flyboy" mayfly true') && fl.msgs.some(m=>m.includes("double-tap jump")), "with it: /ability mayfly true, and they're told to double-tap jump");
  expect(exemptFn(fl,"fly") && !exemptFn(fl,"gamemode") && !exemptFn(fl,"speed"), "the fly check skips them; gamemode and speed are still checked");
  const again=(await via(op,pIdx,li))[2];
  expect(again.body!==undefined && (await via(op,pIdx))[1].buttons[li].text.includes("survival flying"), "the status line says survival flying");
  await via(op,pIdx,li,btn(again,"Survival flying"));
  expect(!fl.hasTag("rubedo:wl:fly") && commands.includes('ability "Flyboy" mayfly false') && !exemptFn(fl,"fly"), "turning it off: mayfly false and normal fly checks");
  const sp=(await via(staff,btn((await via(staff,0))[0],"Players"),btn((await via(staff,btn((await via(staff,0))[0],"Players")))[1],"Flyboy")))[2];
  expect(sp && btn(sp,"Survival flying")<0, "staff can't give survival flying (admins and up)");
  leave(fl);
}

// ── Ore Alerts + Player History
{
  const tick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
  const ores=await import("../scripts/moderation/ores.js");
  const hist=await import("../scripts/moderation/history.js");
  const via=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>typeof x==="number"?{selection:x}:x)); cmd("gui",who); await tick(sel.length+4); return shown.slice(k); };
  const btn=(form,txt)=>form.buttons.findIndex(b=>String(b.text??"").includes(txt));
  const mine=(p,id,x,y,z)=>world.afterEvents.playerBreakBlock.fire({player:p,brokenBlockPermutation:{type:{id}},block:{location:{x,y,z}},dimension:{id:"minecraft:overworld"}});
  const dig=makePlayer("Digger"); join(dig); run(1);
  // off by default: nothing happens
  const sm=staff.msgs.length;
  mine(dig,"minecraft:diamond_ore",10,-50,10); run(200);
  expect(!ores.oreAlertsOn() && !staff.msgs.slice(sm).some(m=>m.includes("⛏")) && ores.oreHistory().length===0, "Ore Alerts are off by default");
  // main menu: Ore Alerts with a real ore picture, Player History with a head
  const mm=(await via(op))[0];
  const oi=btn(mm,"Ore Alerts"), hi=btn(mm,"Player History");
  expect(mm.buttons[oi].icon==="textures/blocks/diamond_ore" && mm.buttons[hi].icon==="textures/ui/rubedo_head_1", "main menu: Ore Alerts (diamond ore picture) and Player History (player head)");
  // turn on from the menu (first button)
  let f=await via(op,oi);
  expect(f[1].buttons[0].text.includes("OFF"), "the on/off switch is the first button");
  await via(op,oi,0);
  expect(ores.oreAlertsOn(), "tap it: Ore Alerts on");
  // a vein of 4 (one deepslate) = one alert
  const sm2=staff.msgs.length;
  mine(dig,"minecraft:diamond_ore",10,-50,10); mine(dig,"minecraft:diamond_ore",11,-50,10); mine(dig,"minecraft:deepslate_diamond_ore",11,-51,10); mine(dig,"minecraft:diamond_ore",12,-50,11); run(5);
  expect(!staff.msgs.slice(sm2).some(m=>m.includes("⛏")), "no alert while they're still mining the vein");
  run(8*20+20);
  const al=staff.msgs.slice(sm2).filter(m=>m.includes("⛏"));
  expect(al.length===1 && al[0].includes("Digger") && al[0].includes("4 Diamond Ore") && al[0].includes("10, -50, 10"), "one alert for the whole vein: Digger mined 4 Diamond Ore at 10, -50, 10");
  expect(!dig.msgs.some(m=>m.includes("⛏")), "the miner doesn't see it");
  // iron isn't tracked until added; typed in any case
  mine(dig,"minecraft:iron_ore",30,10,30); run(200);
  expect(ores.oreHistory().length===1, "untracked ores (iron) are ignored");
  expect(ores.addOre("IRON_ORE")===undefined && ores.trackedOres().includes("minecraft:iron_ore"), "add an ore by typing it (not case sensitive): IRON_ORE → iron_ore");
  expect(ores.addOre("bad ore!!")!==undefined, "nonsense is refused");
  mine(dig,"minecraft:deepslate_iron_ore",31,-10,31); run(200);
  expect(ores.oreHistory()[0].ore==="minecraft:iron_ore" && ores.oreHistory()[0].count===1, "the deepslate version counts too");
  // 50+ of one ore within an hour: keep an eye on them
  expect(!staff.msgs.slice(sm2).some(m=>m.includes("keep an eye")), "4 diamonds: no warning");
  // 30-49 in an hour: a mild warning
  const smM=staff.msgs.length;
  let n26=0; for(let x=0;x<3&&n26<26;x++) for(let y=0;y<3&&n26<26;y++) for(let z=0;z<3&&n26<26;z++){ mine(dig,"minecraft:diamond_ore",300+x,-50+y,300+z); n26++; }
  run(200);
  const mw=staff.msgs.slice(smM).filter(m=>m.includes("⛏"));
  expect(mw.length===1 && mw[0].includes("(30 in the last hour, might want to check on them)") && !mw[0].includes("keep an eye"), "4 + 26 = 30 diamonds: mild warning (might want to check on them) — "+mw[0]);
  const sm3=staff.msgs.length;
  let n46=0; for(let x=0;x<4&&n46<20;x++) for(let y=0;y<4&&n46<20;y++) for(let z=0;z<3&&n46<20;z++){ mine(dig,"minecraft:diamond_ore",100+x,-50+y,100+z); n46++; }
  run(200);
  const warn=staff.msgs.slice(sm3).filter(m=>m.includes("⛏"));
  expect(warn.length===1 && warn[0].includes("20 Diamond Ore") && warn[0].includes("(50 in the last hour, keep an eye on them!)"), "4 + 26 + 20 = 50 diamonds in an hour: keep an eye on them! — "+warn[0]);
  // keeps warning on every alert until they leave, even after the hour
  { const realNow=Date.now; Date.now=()=>realNow()+2*3600_000;
    const sm4=staff.msgs.length; mine(dig,"minecraft:diamond_ore",500,-50,500); run(200);
    const w2=staff.msgs.slice(sm4).filter(m=>m.includes("⛏"));
    expect(w2.length===1 && w2[0].includes("1 Diamond Ore") && w2[0].includes("(51 since joining, keep an eye on them!)"), "2 hours later, 1 more diamond: still warns (51 since joining) — "+w2[0]);
    Date.now=realNow; }
  // the Ore Alerts page: clear at the top, history with ore pictures
  f=await via(op,oi);
  const page=f[1];
  expect(page.buttons[2].text.includes("Clear history (5)") && page.buttons[3].icon==="textures/blocks/diamond_ore" && page.buttons[3].text.includes("Digger") && page.buttons.some(b=>b.icon==="textures/blocks/iron_ore"), "Ore Alerts page: switch, ores, Clear history on top, then finds with real ore pictures");
  expect(page.buttons[3].text.includes("(!)") && page.buttons[5].text.includes("(?)") && !page.buttons[6].text.includes("(!)") && !page.buttons[6].text.includes("(?)"), "finds are marked (!) strong, (?) mild, nothing under 30");
  const fd=(await via(op,oi,4))[2];
  expect(fd.body.includes("50 in the last hour") && fd.body.includes("Keep an eye on them!"), "tapping it explains: 50 in the last hour, keep an eye on them");
  // which ores: add by typing, tap to remove
  const wl=(await via(op,oi,1))[2];
  expect(wl.title==="Which ores" && btn(wl,"Iron Ore")>=0 && wl.buttons[btn(wl,"Iron Ore")].icon==="textures/blocks/iron_ore", "Which ores lists them with pictures");
  await via(op,oi,1,btn(wl,"Iron Ore"));
  expect(!ores.trackedOres().includes("minecraft:iron_ore"), "tap an ore to remove it");
  await via(op,oi,1,0,{formValues:["Emerald_Ore"]});
  expect(ores.trackedOres().includes("minecraft:emerald_ore"), "+ Add an ore: typed emerald_ore");
  // history rolls at 100
  for(let i=0;i<110;i++){ mine(dig,"minecraft:diamond_ore",1000+i*50,-50,0); run(170); } run(200);
  expect(ores.oreHistory().length===100 && ores.oreHistory()[0].x===1000+109*50, "history keeps the newest 100 (the oldest drop off one by one)");
  // staff can view but not change
  const sp=(await via(staff,btn((await via(staff))[0],"Ore Alerts")))[1];
  expect(!sp.buttons[0].text.includes("Ore alerts:") && !sp.buttons.some(b=>b.text.includes("Clear history")), "staff can look, but not switch, change ores or clear");
  // clear (asks first)
  await via(op,oi,2,1); expect(ores.oreHistory().length===100, "Cancel keeps the history");
  await via(op,oi,2,0); expect(ores.oreHistory().length===0, "Yes clears it");
  // Player History
  dig.titles=dig.titles; cmd("kick",op,[dig],"Testing"); run(3);
  hist.flushHistory();
  const r=hist.historyOf(dig.id);
  expect(r && r.joins>=1 && r.ores["Diamond Ore"]>=100 && r.ores["Iron Ore"]===1 && r.punishments[0]?.type==="kick" && r.punishments[0].reason==="Testing", "Player History: joins, ores mined and punishments are recorded");
  const hl=(await via(op,hi))[1];
  expect(hl.title==="Player History" && hl.buttons[0].text.includes("Clear all player history") && hl.buttons.some(b=>b.text.includes("Digger") && /rubedo_head_[1-8]$/.test(b.icon)), "Player History list: Clear all on top, players with a head picture");
  const heads=new Set(hl.buttons.filter(b=>b.icon?.startsWith("textures/ui/rubedo_head_")).map(b=>b.icon));
  expect(heads.size>=3 && hl.buttons.every(b=>!b.icon || /rubedo_head_[1-8]$|bucket_lava|arrow/.test(b.icon)), `players get different heads (${heads.size} different ones here)`);
  const dh=hl.buttons[btn(hl,"Digger")].icon;
  expect(hist.historyOf(dig.id).head>=1 && hist.historyOf(dig.id).head<=8 && dh===`textures/ui/rubedo_head_${hist.historyOf(dig.id).head}`, "each player's head is saved, so it stays the same");
  const pl2=(await via(op,btn((await via(op))[0],"Players")))[1];
  expect(pl2.buttons[btn(pl2,"Digger")].icon===dh, "the Players list shows the same head");
  const di=btn(hl,"Digger");
  const hp=(await via(op,hi,di))[2];
  expect(hp.body.includes("Online now") && hp.body.includes("First joined") && hp.body.includes("Diamond Ore") && hp.body.includes("kick") && hp.body.includes("Testing") && hp.buttons[0].text.includes("Clear this player's history"), "a player's history: last seen, ores, punishments; Clear at the top");
  const fl=makePlayer("Flaggy"); join(fl); run(1);
  const { flag } = await import("../scripts/core/utils.js"); flag(fl,"fly","test"); flag(fl,"fly","test"); run(1); hist.flushHistory();
  expect(hist.historyOf(fl.id).flags.fly===2, "flags are counted too");
  // History button on a player's page (Players menu)
  const pIdx=btn((await via(op))[0],"Players");
  const pp=(await via(op,pIdx,btn((await via(op,pIdx))[1],"Flaggy")))[2];
  expect(btn(pp,"History")>=0, "a player's page in Players has a History button");
  await via(op,hi,btn((await via(op,hi))[1],"Flaggy"),0,0);
  expect(!hist.historyOf(fl.id), "Clear this player's history (asks first)");
  leave(fl);
  leave(dig); run(1);
  const gone=(await via(op,hi,btn((await via(op,hi))[1],"Digger")))[2];
  expect(gone && gone.body.includes("Last seen") && !gone.body.includes("Online now") && (await via(op,hi))[1].buttons.some(b=>b.text.includes("Digger") && b.text.includes("ago")), "after leaving: Last seen … ago");
}

// ── chest pages opened from the UI go back to the UI; chest player list has heads + status
{
  const tick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
  const via=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>typeof x==="number"?{selection:x}:x)); cmd("gui",who); await tick(sel.length+5); return shown.slice(k); };
  const btn=(form,txt)=>form.buttons.findIndex(b=>String(b.text??"").includes(txt));
  const label=(b)=>(b.text?.rawtext??[]).map(t=>t.text).join("");
  const { headIcon } = await import("../scripts/moderation/history.js");
  const tg=makePlayer("Aaron"); join(tg); run(1);
  const pIdx=btn((await via(op))[0],"Players");
  const li=btn((await via(op,pIdx))[1],"Aaron");
  const pg=(await via(op,pIdx,li))[2];
  let f=await via(op,pIdx,li,btn(pg,"View inventory"));
  const inv=f[3];
  expect(inv && inv.buttons.length===54 && label(inv.buttons[45]).includes("Back to Rubedo Settings"), "View inventory from the UI: the chest page's back button says « Back to Rubedo Settings");
  f=await via(op,pIdx,li,btn(pg,"View inventory"),45);
  expect(f[4] && f[4].title==="Aaron" && !f[4].buttons.length===false && btn(f[4],"View inventory")>=0, "…and it goes back to the player's page in the UI");
  f=await via(op,pIdx,li,btn(pg,"View ender chest"));
  expect(f[3] && label(f[3].buttons[45]).includes("Back to Rubedo Settings"), "View ender chest from the UI: back to Rubedo Settings too");
  // from the diamond: normal back to the chest player list
  const k=shown.length; responses.push({selection:20}); world.afterEvents.itemUse.fire({source:op,itemStack:new ItemStack("rubedo:gui")}); await tick(4);
  const list=shown[k+1];
  const ti=list.buttons.findIndex(b=>label(b).includes("§eAaron§r"));
  expect(ti>=0 && !list.buttons[ti].icon.startsWith("textures/ui/rubedo_head_") && !label(list.buttons[ti]).includes("Member"), "the chest GUI's Inventory Viewer is unchanged (plain player heads, no status)");
  const k2=shown.length; responses.push({selection:20},{selection:ti}); world.afterEvents.itemUse.fire({source:op,itemStack:new ItemStack("rubedo:gui")}); await tick(6);
  expect(label(shown[k2+2].buttons[45]).includes("Back to players"), "opened from the diamond: « Back to players as before");
  leave(tg);
}

// ── whitelist from mining alerts
{
  const tick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
  const via=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>typeof x==="number"?{selection:x}:x)); cmd("gui",who); await tick(sel.length+5); return shown.slice(k); };
  const btn=(form,txt)=>form.buttons.findIndex(b=>String(b.text??"").includes(txt));
  const ores=await import("../scripts/moderation/ores.js");
  const mine=(p,id,x,y,z)=>world.afterEvents.playerBreakBlock.fire({player:p,brokenBlockPermutation:{type:{id}},block:{location:{x,y,z}},dimension:{id:"minecraft:overworld"}});
  ores.setOreAlerts(true);
  const sm=makePlayer("Aastrip"); run(1);
  const pIdx=btn((await via(op))[0],"Players");
  const li=btn((await via(op,pIdx))[1],"Aastrip");
  const pg=(await via(op,pIdx,li))[2];
  const wi=btn(pg,"Whitelist from mining alerts");
  expect(wi>=0 && pg.buttons[wi].icon==="textures/blocks/diamond_ore", "a player's page: Whitelist from mining alerts (admins and up)");
  await via(op,pIdx,li,wi);
  expect(sm.hasTag("rubedo:wl:ores"), "tap it: whitelisted");
  const st=(await via(op,pIdx))[1];
  expect(st.buttons[btn(st,"Aastrip")].text.includes("WHITELISTED FOR MINING ALERTS!") && (await via(op,pIdx,li))[2].body.includes("WHITELISTED FOR MINING ALERTS!"), "their status says WHITELISTED FOR MINING ALERTS!");
  const before=ores.oreHistory().length, sm1=staff.msgs.length;
  for(let i=0;i<5;i++) mine(sm,"minecraft:deepslate_diamond_ore",10+i,-58,10); run(200);
  expect(ores.oreHistory().length===before && !staff.msgs.slice(sm1).some(m=>m.includes("Aastrip") && m.includes("⛏")), "a whitelisted strip-miner at y -58 gets no ore alerts");
  const sp=(await via(staff,btn((await via(staff))[0],"Players"),btn((await via(staff,btn((await via(staff))[0],"Players")))[1],"Aastrip")))[2];
  expect(btn(sp,"mining alerts")<0, "staff can't change it");
  await via(op,pIdx,li,btn((await via(op,pIdx,li))[2],"Mining alerts: whitelisted"));
  expect(!sm.hasTag("rubedo:wl:ores"), "tap again: watched again");
  mine(sm,"minecraft:diamond_ore",50,-58,50); run(200);
  expect(ores.oreHistory()[0]?.player==="Aastrip", "…and their mining shows up in Ore Alerts again");
  ores.setOreAlerts(false); leave(sm);
}

// ── chest GUI main menu unchanged + whitelist alerts reach staff
{
  const tick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
  const label=(b)=>(b.text?.rawtext??[]).map(t=>t.text).join("");
  const { headIcon } = await import("../scripts/moderation/history.js");
  const fromMenu=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>({selection:x}))); world.afterEvents.itemUse.fire({source:who,itemStack:new ItemStack("rubedo:gui")}); await tick(sel.length+5); return shown.slice(k); };
  const ab=makePlayer("Abby"); join(ab); run(1);
  cmd("freeze",op,[ab],"test"); run(1);
  let g=await fromMenu(op);
  const mm=g[0];
  expect(!label(mm.buttons[13]).includes("Player Status") && label(mm.buttons[20]).includes("Inventory Viewer") && label(mm.buttons[22]).includes("Chat"), "no Player Status in the chest GUI (it's in Rubedo Settings → Players)");
  cmd("unfreeze",op,[ab]); run(1);
  // whitelisting alerts Staff and every higher role
  const s0=staff.msgs.length;
  cmd("whitelist",op,[ab],"auto"); run(1);
  expect(staff.msgs.slice(s0).some(m=>m.includes("whitelisted") && m.includes("Abby")), "whitelisting someone alerts Staff too (not just admins)");
  const { setOreWhitelist } = await import("../scripts/moderation/ores.js");
  const s1=staff.msgs.length; setOreWhitelist(ab,true,op.name); run(1);
  expect(staff.msgs.slice(s1).some(m=>m.includes("Abby") && m.includes("Ore Alerts")), "…and the mining alerts whitelist too");
  expect(!ab.msgs.some(m=>m.includes("whitelisted §fAbby")), "members don't get those alerts");
  const s2=staff.msgs.length; cmd("role",op,[ab],"VIP"); run(1);
  const hasRole=staff.msgs.slice(s2).some(m=>m.includes("gave") && m.includes("Abby"));
  const { setGameModeFor, wipeEnderChest } = await import("../scripts/moderation/whitelist.js");
  const s3=staff.msgs.length; setGameModeFor(ab,"creative",op.name); setGameModeFor(ab,"survival",op.name); wipeEnderChest(ab,op.name); run(1);
  const sm=staff.msgs.slice(s3);
  expect(sm.some(m=>m.includes("set §fAbby§7 to §fcreative")) && sm.some(m=>m.includes("set §fAbby§7 to §fsurvival")) && sm.some(m=>m.includes("wiped §fAbby")), "gamemode changes and ender chest wipes alert Staff too");
  expect(hasRole || !(await import("../scripts/moderation/roles.js")).findRole("VIP"), "role changes alert Staff too");
  { const s4=staff.msgs.length; const { createRole, deleteRole } = await import("../scripts/moderation/roles.js"); createRole(undefined,"Spy","§7",0); deleteRole(undefined,"spy"); run(1);
    expect(staff.msgs.slice(s4).some(m=>m.includes("made the role")) && staff.msgs.slice(s4).some(m=>m.includes("deleted the role")), "making and deleting custom roles alerts Staff too"); }
  cmd("role",op,[ab],"member"); run(1);
  cmd("whitelist",op,[ab],"off"); setOreWhitelist(ab,false,op.name); run(1); leave(ab);
}

// ── Admin Log
{
  const tick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
  const via=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>typeof x==="number"?{selection:x}:x)); cmd("gui",who); await tick(sel.length+5); return shown.slice(k); };
  const btn=(form,txt)=>form.buttons.findIndex(b=>String(b.text??"").includes(txt));
  const log=await import("../scripts/core/adminlog.js");
  log.clearAdminLog();
  const vic=makePlayer("Logvic"); join(vic); run(1);
  const adm=makePlayer("Abuser"); adm.addTag("Op"); join(adm); run(1);
  // an admin does things while nobody's watching
  cmd("whitelist",adm,[vic],"full"); cmd("kick",adm,[vic],"because"); run(3);
  const vic2=makePlayer("Logvic"); join(vic2); run(1);
  const { setGameModeFor, wipeEnderChest } = await import("../scripts/moderation/whitelist.js");
  setGameModeFor(vic2,"creative","Abuser"); wipeEnderChest(vic2,"Abuser"); cmd("role",op,[vic2],"staff"); run(1);
  const L=log.adminLog();
  expect(L.length>=5 && L.some(e=>e.by==="Abuser" && e.action.includes("FULL") && e.target==="Logvic") && L.some(e=>e.by==="Abuser" && e.action==="kick" && e.detail==="because") && L.some(e=>e.action==="gamemode: creative") && L.some(e=>e.action==="wiped ender chest") && L.some(e=>e.by==="Owner" && e.action==="role: Staff"), "the Admin Log saves whitelists, kicks, gamemode changes, wipes and role changes, with who did it");
  // automatic anti-cheat actions aren't logged
  const n0=log.adminLog().length; const { flag } = await import("../scripts/core/utils.js"); for(let i=0;i<40;i++) flag(vic2,"fly","t"); run(3);
  expect(log.adminLog().length===n0 && !log.adminLog().some(e=>e.by==="Rubedo Anti Cheat"), "things the anti-cheat does by itself aren't in the Admin Log");
  const vic3=makePlayer("Logvic"); join(vic3); run(1);
  // Staff can read it later
  const li=btn((await via(staff))[0],"Admin Log");
  const page=(await via(staff,li))[1];
  expect(page.title==="Admin Log" && page.buttons.some(b=>String(b.text).includes("Abuser") && String(b.text).includes("whitelist")) && !page.buttons.some(b=>String(b.text).includes("Clear the Admin Log")), "Staff can read the Admin Log, but not clear it");
  expect(!(await via(adm,btn((await via(adm))[0],"Admin Log")))[1].buttons.some(b=>String(b.text).includes("Clear")), "an Admin can't clear it either (no hiding what they did)");
  // per person
  const pIdx=btn((await via(op))[0],"Players");
  const ai=btn((await via(op,pIdx))[1],"Abuser");
  const ap=(await via(op,pIdx,ai))[2];
  const aa=btn(ap,"Admin actions");
  expect(aa>=0 && ap.buttons[aa].text.includes("(4)"), "an admin's page has Admin actions (4)");
  expect(ap.buttons[aa].text.includes("What Abuser did as Admin"), "it says their real role: What Abuser did as Admin");
  { const op2=(await via(op,pIdx,btn((await via(op,pIdx))[1],"Owner")))[2]; const oa=btn(op2,"Admin actions");
    expect(oa>=0 && op2.buttons[oa].text.includes("did as Owner"), "…and for the Owner: did as Owner"); }
  const al=(await via(op,pIdx,ai,aa))[3];
  expect(al.title==="Admin actions: Abuser" && al.buttons.filter(b=>String(b.text).includes("Abuser")).length===4, "…listing only what they did");
  const ent=(await via(op,pIdx,ai,aa,0))[4];
  expect(ent && ent.title==="Admin Log" && btn(ent,"Everything Abuser did")<0 && btn(ent,"Back")>=0, "an entry opened from their own list has no 'Everything Abuser did' (it'd be the same as Back)");
  { const fi=btn((await via(op))[0],"Admin Log"); const full=(await via(op,fi))[1]; const ei=full.buttons.findIndex(b=>String(b.text).includes("Abuser"));
    const e2=(await via(op,fi,ei))[2];
    expect(btn(e2,"Everything Abuser did")>=0, "…but from the full Admin Log it's still there"); }
  // only the Owner clears it
  const ol=(await via(op,btn((await via(op))[0],"Admin Log")))[1];
  expect(ol.buttons[0].text.includes("Clear the Admin Log"), "the Owner can clear it (top button)");
  await via(op,btn((await via(op))[0],"Admin Log"),0,0);
  expect(log.adminLog().length===1 && log.adminLog()[0].action==="cleared the Admin Log", "clearing it is itself logged");
  // rolls at 200
  for(let i=0;i<210;i++) log.logAction("Owner","test "+i);
  expect(log.adminLog().length===200 && log.adminLog()[0].action==="test 209", "keeps the newest 200");
  // clearing histories and Ore Alerts changes are logged too
  { log.clearAdminLog(); const ores=await import("../scripts/moderation/ores.js");
    const oi=btn((await via(op))[0],"Ore Alerts");
    await via(op,oi,0); await via(op,oi,0);
    ores.setOreAlerts(true); world.afterEvents.playerBreakBlock.fire({player:vic3,brokenBlockPermutation:{type:{id:"minecraft:diamond_ore"}},block:{location:{x:1,y:1,z:1}},dimension:{id:"minecraft:overworld"}}); run(200);
    await via(op,oi,2,0);
    const hi=btn((await via(op))[0],"Player History");
    await via(op,hi,0,0);
    const acts=log.adminLog().map(e=>e.action);
    expect(acts.includes("Ore Alerts on") && acts.includes("Ore Alerts off") && acts.includes("cleared the ore history") && acts.includes("cleared ALL player history"), "Ore Alerts on/off and clearing the ore or player history go in the Admin Log: "+acts.join(" | "));
    ores.setOreAlerts(false); }
  log.clearAdminLog(); cmd("role",op,[vic3],"member"); run(1); leave(vic3); leave(adm);
}

// ── X-RAY SUSPECT: 2 stacks (128) of one ore in 1.5 hours, across rejoins
{
  const tick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
  const via=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>typeof x==="number"?{selection:x}:x)); cmd("gui",who); await tick(sel.length+5); return shown.slice(k); };
  const btn=(form,txt)=>form.buttons.findIndex(b=>String(b.text??"").includes(txt));
  const ores=await import("../scripts/moderation/ores.js"); const hist=await import("../scripts/moderation/history.js"); const log=await import("../scripts/core/adminlog.js");
  const mine=(p,id,x,y,z)=>world.afterEvents.playerBreakBlock.fire({player:p,brokenBlockPermutation:{type:{id}},block:{location:{x,y,z}},dimension:{id:"minecraft:overworld"}});
  const vein=(p,n,x0)=>{ let k=0; for(let x=0;x<6&&k<n;x++) for(let y=0;y<6&&k<n;y++) for(let z=0;z<6&&k<n;z++){ mine(p,"minecraft:diamond_ore",x0+x,-58+y,z); k++; } run(200); };
  ores.setOreAlerts(true);
  let xr=makePlayer("Aaxray"); join(xr); run(1);
  vein(xr,60,0); vein(xr,40,100);
  expect(!hist.suspectOf(xr.id), "100 diamonds: no mark yet");
  // leave and rejoin: the 1.5 hours still count
  leave(xr); run(5); xr=makePlayer("Aaxray"); join(xr); run(1);
  const s0=staff.msgs.length;
  vein(xr,30,200);
  const sus=hist.suspectOf(xr.id);
  expect(sus && sus.amount===130 && sus.ore==="Diamond Ore", "100 + (leave/rejoin) + 30 = 130 diamonds in 1.5 hours: marked X-RAY SUSPECT (rejoining doesn't reset it)");
  expect(staff.msgs.slice(s0).some(m=>m.includes("X-RAY SUSPECT") && m.includes("Aaxray") && m.includes("130 Diamond Ore")), "staff get one big alert");
  // shows on their status, and stays
  const pIdx=btn((await via(op))[0],"Players");
  const pl=(await via(op,pIdx))[1];
  expect(pl.buttons[btn(pl,"Aaxray")].text.includes("X-RAY SUSPECT"), "the Players list shows ⚠ X-RAY SUSPECT");
  leave(xr); run(1300); hist.flushHistory(); xr=makePlayer("Aaxray"); join(xr); run(1);
  const pg=(await via(op,pIdx,btn((await via(op,pIdx))[1],"Aaxray")))[2];
  expect(pg.body.includes("X-RAY SUSPECT") && pg.body.includes("130 Diamond Ore"), "it's still there after leaving and rejoining");
  // only admins remove it, and it's logged
  const sp=(await via(staff,btn((await via(staff))[0],"Players"),btn((await via(staff,btn((await via(staff))[0],"Players")))[1],"Aaxray")))[2];
  expect(btn(sp,"Remove X-RAY SUSPECT")<0, "staff can't remove the mark");
  const ri=btn(pg,"Remove X-RAY SUSPECT");
  await via(op,pIdx,btn((await via(op,pIdx))[1],"Aaxray"),ri);
  expect(!hist.suspectOf(xr.id) && log.adminLog().some(e=>e.action==="removed X-RAY SUSPECT mark" && e.target==="Aaxray"), "an admin removes it after checking, and that's in the Admin Log");
  // older than 1.5 hours doesn't count
  const realNow=Date.now; Date.now=()=>realNow()+2*3600_000; vein(xr,10,300); Date.now=realNow;
  expect(!hist.suspectOf(xr.id), "diamonds older than 1.5 hours don't count");
  ores.setOreAlerts(false); leave(xr);
}

// ── Self-check on join: Admins and up only once there's an Owner
{
  const { ownerRecord } = await import("../scripts/core/utils.js");
  const opMember=makePlayer("OpMember",{playerPermissionLevel:2}); join(opMember); run(300);
  expect(!!ownerRecord() && !opMember.msgs.some(m=>m.includes("Self-check")), "a game operator with the Member role doesn't see the self-check once there's an Owner");
  leave(opMember);
  const newStaff=makePlayer("NewStaff"); newStaff.addTag("Staff"); join(newStaff); run(300);
  expect(newStaff.msgs.some(m=>m.includes("Self-check")), "Staff see the self-check when they join");
  const plain=makePlayer("PlainMember"); join(plain); run(300);
  expect(!plain.msgs.some(m=>m.includes("Self-check")), "Members never do");
  leave(newStaff); leave(plain);
}
// ── Game operators: Members lose operator; the anti-cheat can check operators
{
  const { LIVE } = await import("../scripts/config.js");
  const { exempt } = await import("../scripts/core/utils.js");
  const opM=makePlayer("OpGuy",{playerPermissionLevel:2}); join(opM);
  const opS=makePlayer("OpStaff",{playerPermissionLevel:2}); opS.addTag("Staff"); join(opS);
  commands.length=0; run(2);
  expect(commands.includes('deop "OpGuy"'), "checked right when they spawn: no time to run /function rubedo/op or /tag first");
  run(45);
  expect(opM.playerPermissionLevel===1 && opM.msgs.some(m=>m.includes("removed your operator status")), "on by default: a game operator with the Member role loses operator");
  expect(!commands.includes('deop "OpStaff"'), "Staff and higher keep operator");
  expect(staff.msgs.some(m=>m.includes("OpGuy") && m.includes("operator removed")), "staff are told");
  commands.length=0; run(45);
  expect(!commands.includes('deop "OpGuy"'), "not repeated every check");
  opM.playerPermissionLevel=2; commands.length=0; run(15);
  expect(commands.includes('deop "OpGuy"'), "made operator again: removed again");
  // the world host / Realm owner can't lose operator: tried once, told once, then left alone
  mockFlags.cantDeop.add("HostGuy");
  const host=makePlayer("HostGuy",{playerPermissionLevel:2}); join(host);
  commands.length=0; run(200);
  const tries=commands.filter(c=>c==='deop "HostGuy"').length;
  expect(tries===1 && host.msgs.filter(m=>m.includes("can't remove it")).length===1 && !host.msgs.some(m=>m.includes("removed your operator")), "host / Realm owner: tried once, told once, no false 'removed' message");
  expect(staff.msgs.filter(m=>m.includes("HostGuy") && m.includes("can't lose operator")).length===1, "staff told once");
  leave(host);
  LIVE.deopMembers=false; commands.length=0; run(300);
  expect(!commands.some(c=>c.startsWith("deop")), "the switch turned off: nobody loses operator");
  expect(exempt(opS,"fly"), "staff are skipped");
  opM.playerPermissionLevel=2; // an operator again (switch still off)
  expect(exempt(opM,"fly"), "by default the anti-cheat skips operators");
  LIVE.checkOperators=true;
  expect(!exempt(opM,"fly") && !exempt(opM,"spam") && exempt(opS,"fly"), "checking operators on: an operator with the Member role is checked, Staff still skipped");
  LIVE.checkOperators=false; LIVE.deopMembers=true;
  // Beta testing: anti-cheat alerts to everyone (off by default)
  {
    const { flag } = await import("../scripts/core/utils.js");
    const tester=makePlayer("Tester"); join(tester); const watcher=makePlayer("Watcher"); join(watcher); run(2);
    flag(tester,"reach","test 1",0.1); run(25);
    expect(!tester.msgs.some(m=>m.includes("failed §creach")) && !watcher.msgs.some(m=>m.includes("failed §creach")), "off by default: Members don't see anti-cheat alerts");
    LIVE.alertsToEveryone=true; flag(tester,"reach","test 2",0.1); run(25);
    expect(tester.msgs.some(m=>m.includes("Tester§7 failed §creach")) && watcher.msgs.some(m=>m.includes("Tester§7 failed §creach")) && staff.msgs.some(m=>m.includes("test 2")), "on: everyone sees anti-cheat alerts, Members too");
    expect(tester.msgs.some(m=>m.includes("failed §creach") && /at -?\d+\.\d, -?\d+\.\d, -?\d+\.\d \(overworld\) · \d\d:\d\d:\d\d UTC · tick \d+/.test(m)), "beta testing: the alert says exactly where (x, y, z, dimension) and when (time, tick)");
    expect(logs.some(l=>l.includes("Tester failed reach") && l.includes("UTC · tick")), "the server log has it too");
    const { runChecks: rc, summary: sm2 } = await import("../scripts/core/selfcheck.js");
    const c2=rc(); const bt=c2.find(x=>x.name==="Beta testing");
    expect(bt && bt.status==="warn" && bt.fix.includes("Nerd Settings") && sm2(c2).includes("problem"), "while it's on, the self-check warns: Beta testing is ON");
    const rem=makePlayer("RemindMe"); rem.addTag("Staff"); join(rem); run(300);
    { const k1=tester.msgs.length, k2=rem.msgs.length; run(12000);
      expect(tester.msgs.slice(k1).some(m=>m.includes("Beta testing is ON!") && m.includes("Nerd Settings → General")) && rem.msgs.slice(k2).some(m=>m.includes("Beta testing is ON!")), "every 10 minutes: 'Beta testing is ON! To turn it off: Rubedo Settings → Nerd Settings → General'"); }
    { const ui=await import("@minecraft/server-ui"); const k=staff.msgs.length; ui.responses.push({canceled:true,cancelationReason:"UserClosed"}); cmd("gui",staff); for(let i=0;i<5;i++){system.step(); await new Promise(r=>setImmediate(r));}
      expect(staff.msgs.slice(k).some(m=>m.includes("Beta testing is ON!")), "closing Rubedo Settings reminds you too"); }
    expect(rem.msgs.some(m=>m.includes("Beta testing is ON")), "staff are reminded when they join");
    // beta testing also checks operators (and turning it off undoes it)
    const opT=makePlayer("OpTester",{playerPermissionLevel:2}); LIVE.deopMembers=false; join(opT);
    expect(!exempt(opT,"fly") && !exempt(opT,"spam") && exempt(staff,"fly"), "beta testing: operators with the Member role are checked too (Staff still skipped)");
    {
      const { settingsOn } = await import("../scripts/core/nerd.js");
      const co=settingsOn("general").find(x=>x.key==="general.checkOperators");
      expect(co.lockedOn()?.includes("⚠ On while Beta testing is on") && co.lockedOn().includes("can't turn it off"), "Nerd Settings: the operators switch warns it's on while Beta testing is on and can't be turned off");
      // Operators page: tapping it while Beta testing is on changes nothing
      const tick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
      const ui=await import("@minecraft/server-ui");
      const via=async(who,...sel)=>{ const k=ui.shown.length; ui.responses.push(...sel.map(x=>typeof x==="number"?{selection:x}:x)); cmd("gui",who); await tick(sel.length+5); return ui.shown.slice(k); };
      const btn=(form,txt)=>form.buttons.findIndex(b=>String(b.text??"").includes(txt));
      const mm=(await via(op))[0]; const oi=btn(mm,"Operators"); const pg=(await via(op,oi))[1];
      const ci=btn(pg,"Anti-cheat checks operators");
      expect(pg.buttons[ci].text.includes("⚠ ON (Beta testing)"), "Operators page shows it as ON (Beta testing)");
      const k=op.msgs.length; await via(op,oi,ci);
      expect(LIVE.checkOperators===false && op.msgs.slice(k).some(m=>m.includes("can't turn it off unless you turn off Beta testing")), "tapping it while Beta testing is on: nothing changes, it says why");
      LIVE.alertsToEveryone=false;
      expect(co.lockedOn()===undefined, "Beta testing off: the switch works normally again");
    }
    expect(exempt(opT,"fly"), "beta testing off: operators are skipped again");
    LIVE.deopMembers=true; leave(opT);
    leave(tester); leave(watcher); leave(rem);
    expect(!rc().some(x=>x.name==="Beta testing"), "turned off: the reminder is gone");
  }
  const AL=await import("../scripts/core/adminlog.js");
  expect(AL.adminLog().some(e=>e.by==="Rubedo" && e.action==="removed operator" && e.target==="OpGuy") && AL.adminLog().some(e=>e.action==="couldn't remove operator" && e.target==="HostGuy"), "automatic operator removals are saved in the Admin Log (by Rubedo)");
  // Rubedo Settings → Operators (Admins and up)
  const tick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
  const via=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>typeof x==="number"?{selection:x}:x)); cmd("gui",who); await tick(sel.length+5); return shown.slice(k); };
  const btn=(form,txt)=>form.buttons.findIndex(b=>String(b.text??"").includes(txt));
  const mm=(await via(op))[0]; const oi=btn(mm,"Operators");
  expect(oi>=0 && mm.buttons[oi].icon==="textures/ui/rubedo_crown", "admins have an Operators page with the crown");
  const sm=(await via(staff))[0]; const so=btn(sm,"Operators");
  expect(so>=0 && sm.buttons[so].icon==="textures/ui/rubedo_crown", "staff see the Operators button (and the crown) too");
  const spg=(await via(staff,so))[1];
  expect(spg.body.includes("Only Admins and up can change these"), "staff can look but not change");
  await via(staff,so,btn(spg,"Take operator away"));
  expect(LIVE.deopMembers===true && staff.msgs.some(m=>m.includes("Only Admins and up can change this")), "staff tapping a switch: nothing changes");
  LIVE.technoFan=true;
  expect((await via(op))[0].buttons[oi].icon==="textures/ui/rubedo_crown_pig", "Techno fan on (Nerd Settings): a pig wearing the crown");
  LIVE.technoFan=false;
  const pgO=(await via(op,oi))[1];
  expect(pgO.title==="Operators" && btn(pgO,"Take operator away from Members: §aON")>=0 && btn(pgO,"Anti-cheat checks operators: §cOFF")>=0, "the Operators page shows both switches");
  await via(op,oi,btn(pgO,"Take operator away"));
  expect(LIVE.deopMembers===false && AL.adminLog().some(e=>e.by==="Owner" && e.action.includes("take operator away from Members off")), "an admin can switch it off there, and it's logged");
  await via(op,oi,btn(pgO,"Take operator away"));
  expect(LIVE.deopMembers===true, "and back on");
  leave(opM); leave(opS);
}
// ── Self-check in Rubedo Settings (Admins and up)
{
  const tick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
  const via=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>typeof x==="number"?{selection:x}:x)); cmd("gui",who); await tick(sel.length+5); return shown.slice(k); };
  const btn=(form,txt)=>form.buttons.findIndex(b=>String(b.text??"").includes(txt));
  const mm=(await via(op))[0];
  const si=btn(mm,"Self-check");
  expect(si>=0 && mm.buttons[si].icon==="textures/items/spyglass", "Rubedo Settings has Self-check (spyglass) for admins");
  expect(btn((await via(staff))[0],"Self-check")>=0, "staff see it too");
  const sc=(await via(op,si))[1];
  expect(sc.title==="Self-check" && sc.body.includes("Commands") && sc.body.includes("Saving") && sc.body.includes("Resource pack") && btn(sc,"Run again")>=0, "the Self-check page lists every check, with Run again");
}

// ── Regions in Rubedo Settings: corners, switches per region, who's inside
{
  const tick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
  const via=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>typeof x==="number"?{selection:x}:x)); cmd("gui",who); await tick(sel.length+5); return shown.slice(k); };
  const btn=(form,txt)=>form.buttons.findIndex(b=>String(b.text??"").includes(txt));
  const reg=await import("../scripts/moderation/region.js"); const log=await import("../scripts/core/adminlog.js");
  expect(btn((await via(staff))[0],"Regions")<0, "staff don't see Regions (admins and up)");
  const ri=btn((await via(op))[0],"Regions");
  const rp=(await via(op,ri))[1];
  expect(rp.title==="Regions" && rp.buttons[0].text.includes("Make a region") && rp.buttons[0].text.includes("crouch") && rp.buttons.every(b=>b.icon?.startsWith("textures/")), "Regions page: + Make a region (then crouch on two corners), every button with a picture");
  // tap + Make a region, crouch on corner 1, walk, crouch on corner 2, name it
  const crouch=async(p,x,z,name)=>{ p.location={x,y:64,z}; p.isSneaking=false; run(3); if(name!==undefined) responses.push({formValues:[name]}); p.isSneaking=true; run(3); await tick(4); p.isSneaking=false; run(3); };
  const m0=op.msgs.length;
  await via(op,ri,0);
  expect(op.msgs.slice(m0).some(m=>m.includes("crouch") && m.includes("corner 1")), "tapping it says: crouch on a block to set corner 1");
  const before=reg.getAllRegions().length;
  await crouch(op,8000.5,8000.5);
  expect(op.msgs.some(m=>m.includes("Corner 1 set at") && m.includes("8000, 8000")) && reg.getAllRegions().length===before, "crouch: corner 1 set (no menu needed)");
  const pend=(await via(op,ri))[1];
  expect(pend.body.includes("corner 1 is at 8000, 8000") && pend.buttons[0].text.includes("Cancel making a region"), "the Regions page shows it's in progress, with Cancel");
  await crouch(op,8020.5,8010.5,"Base");
  const base=reg.getAllRegions().find(r=>r.name==="Base");
  expect(reg.getAllRegions().length===before+1 && base && base.from.x===8000 && base.to.x===8020 && base.to.z===8010 && base.by==="Owner", "stand on corner 1, walk to corner 2, name it: region 'Base' made by Owner");
  expect(log.adminLog().some(e=>e.action.includes('made region "Base"')), "making it is in the Admin Log");
  // second region to show switches are separate
  await via(op,ri,0); await crouch(op,9000.5,9000.5); await crouch(op,9005.5,9005.5,"Market");
  const market=reg.getAllRegions().find(r=>r.name==="Market");
  // cancel, and the 3-minute limit
  { const n=reg.getAllRegions().length;
    await via(op,ri,0); await crouch(op,9500.5,9500.5); await via(op,ri,0);
    await crouch(op,9510.5,9510.5);
    expect(reg.getAllRegions().length===n && op.msgs.some(m=>m.includes("was cancelled")), "Cancel making a region: crouching does nothing after that");
    const g0=op.msgs.length; await via(op,ri,0); run(3*60*20+10);
    expect(op.msgs.slice(g0).some(m=>m.includes("longer than 3 minutes")), "it gives up by itself after 3 minutes"); }
  // region page
  const bi=btn((await via(op,ri))[1],"Base");
  const page=(await via(op,ri,bi))[2];
  expect(page.title==="Region: Base" && ["Mining","Placing","Doors & switches","Containers","Using blocks","PvP","Explosions"].every(t=>btn(page,t)>=0) && page.buttons.every(b=>b.icon?.startsWith("textures/")), "a region's page: a switch with a picture for mining, placing, doors, containers, using blocks, PvP, explosions");
  expect(page.body.includes("Made by: §fOwner") && page.body.includes("Inside now") && page.body.includes("this region only"), "it shows who made it and who's inside");
  // members inside: rules
  const mem=makePlayer("Renter"); mem.location={x:8010.5,y:64,z:8005.5}; join(mem); run(1);
  const brk=(x)=>world.beforeEvents.playerBreakBlock.fire({player:mem,block:{typeId:"minecraft:stone",location:{x,y:63,z:8005},getTags:()=>[]},dimension:{id:"minecraft:overworld"},cancel:false});
  const use=(id,item)=>world.beforeEvents.playerInteractWithBlock.fire({player:mem,block:{typeId:id,location:{x:8010,y:63,z:8005},dimension:{id:"minecraft:overworld"}},itemStack:item?{typeId:item}:undefined,cancel:false});
  expect(brk(8010).cancel && use("minecraft:stone","minecraft:dirt").cancel && use("minecraft:crafting_table").cancel && !use("minecraft:oak_door").cancel && !use("minecraft:chest").cancel, "default: no mining, placing or using blocks; doors and chests OK");
  const page2=(await via(op,ri,btn((await via(op,ri))[1],"Base")))[2];
  expect(page2.body.includes("Renter") && (await via(op,ri))[1].buttons[btn((await via(op,ri))[1],"Base")].text.includes("1 inside"), "Renter shows as inside Base");
  // turn on mining for Base only
  await via(op,ri,btn((await via(op,ri))[1],"Base"),btn(page2,"Mining"));
  expect(reg.getRegion(base.key).permissions.break===true && reg.getRegion(market.key).permissions.break===false, "switches are per region: Mining on for Base, still off for Market");
  expect(!brk(8010).cancel, "now members can mine in Base");
  await via(op,ri,btn((await via(op,ri))[1],"Base"),btn(page2,"Placing"));
  expect(!use("minecraft:stone","minecraft:dirt").cancel, "…and place blocks once Placing is on");
  expect(log.adminLog().some(e=>e.action.includes('region "Base": Mining allowed')), "switch changes are in the Admin Log");
  // explosions
  const blocks=[{location:{x:8005,y:63,z:8005}},{location:{x:7000,y:63,z:7000}}]; let kept;
  world.beforeEvents.explosion.fire({dimension:{id:"minecraft:overworld"},getImpactedBlocks:()=>blocks,setImpactedBlocks:(b)=>{kept=b}});
  expect(kept && kept.length===1 && kept[0].location.x===7000, "explosions off: TNT doesn't destroy blocks inside the region");
  { const tntIn={typeId:"minecraft:tnt",location:{x:8005,y:64,z:8005},isValid:true,remove(){this.gone=true}};
    let ev=world.beforeEvents.explosion.fire({dimension:{id:"minecraft:overworld"},source:tntIn,getImpactedBlocks:()=>blocks,setImpactedBlocks:(b)=>{kept=b},cancel:false}); run(2);
    expect(ev.cancel && tntIn.gone, "a region is protected by default: TNT inside doesn't explode at all (it just disappears)");
    const exPage=(await via(op,ri,btn((await via(op,ri))[1],"Base"),btn(page2,"Explosions")))[3];
    expect(exPage.title.startsWith("Explosions") && exPage.buttons.length===8 && exPage.buttons[3].text.includes("TNT") && exPage.buttons[3].icon==="textures/blocks/tnt_side", "the region's Explosions page lists every exploding thing with its picture");
    await via(op,ri,btn((await via(op,ri))[1],"Base"),btn(page2,"Explosions"),3,0); // TNT: explode on
    kept=undefined; tntIn.gone=false; ev=world.beforeEvents.explosion.fire({dimension:{id:"minecraft:overworld"},source:tntIn,getImpactedBlocks:()=>blocks,setImpactedBlocks:(b)=>{kept=b},cancel:false}); run(2);
    expect(!ev.cancel && kept?.length===1 && kept[0].location.x===7000, "TNT explode on: it explodes, but blocks inside the region still don't break");
    await via(op,ri,btn((await via(op,ri))[1],"Base"),btn(page2,"Explosions"),3,1); // TNT: break blocks on
    kept=undefined; world.beforeEvents.explosion.fire({dimension:{id:"minecraft:overworld"},source:tntIn,getImpactedBlocks:()=>blocks,setImpactedBlocks:(b)=>{kept=b},cancel:false});
    expect(kept===undefined, "TNT break blocks on too: TNT works normally there"); }
  // Entering: blocked → members are pushed back out
  { const pg3=(await via(op,ri,btn((await via(op,ri))[1],"Base")))[2];
    expect(btn(pg3,"Entering")>=0 && pg3.buttons[btn(pg3,"Entering")].icon==="textures/items/door_iron", "a region has an Entering switch (iron door)");
    await via(op,ri,btn((await via(op,ri))[1],"Base"),btn(pg3,"Entering"));
    expect(reg.getRegion(base.key).permissions.enter===false, "Entering: blocked for Base");
    const walker=makePlayer("Walker"); walker.location={x:7990.5,y:64,z:8005.5}; join(walker); run(6);
    walker.location={x:8003.5,y:64,z:8005.5}; run(6);
    expect(walker.location.x===7990.5 && walker.actionbars.some(a=>a.includes("can't enter") && a.includes("Base")), "a member walking in is pushed back to where they were, with \"You can't enter Base\"");
    const tp=makePlayer("Inside"); tp.location={x:8010.5,y:64,z:8009.5}; join(tp); run(6);
    expect(tp.location.z>8011 && !reg.regionAt(tp.location,"minecraft:overworld"), "someone already inside is moved out to the nearest edge");
    staff.location={x:8005.5,y:64,z:8005.5}; run(6);
    expect(staff.location.x===8005.5, "staff can still go in");
    expect(!Object.keys(getV(walker)).length, "being pushed out doesn't flag them for speed/fly");
    // Entering blocked → everything a member would do there is blocked too (even from the edge)
    const edge=(id,item,x)=>world.beforeEvents.playerInteractWithBlock.fire({player:walker,block:{typeId:id,location:{x,y:63,z:8005},dimension:{id:"minecraft:overworld"}},itemStack:item?{typeId:item}:undefined,cancel:false});
    const eb=world.beforeEvents.playerBreakBlock.fire({player:walker,block:{typeId:"minecraft:stone",location:{x:8000,y:63,z:8005},getTags:()=>[]},dimension:{id:"minecraft:overworld"},cancel:false});
    expect(reg.getRegion(base.key).permissions.break===true && eb.cancel && edge("minecraft:stone","minecraft:dirt",8000).cancel && edge("minecraft:oak_door",undefined,8000).cancel && edge("minecraft:chest",undefined,8000).cancel, "Entering blocked: mining, placing, doors and chests inside are blocked too, even from the edge");
    const pg4=(await via(op,ri,btn((await via(op,ri))[1],"Base")))[2];
    const mI=btn(pg4,"Mining");
    expect(pg4.buttons[mI].text.includes("Because Entering is blocked") && pg4.body.includes("Entering is blocked"), "the page shows them greyed out: Because Entering is blocked");
    await via(op,ri,btn((await via(op,ri))[1],"Base"),mI);
    expect(reg.getRegion(base.key).permissions.break===true, "tapping a greyed switch doesn't change it (allow Entering first)");
    await via(op,ri,btn((await via(op,ri))[1],"Base"),btn(pg4,"Entering:"));
    const m2=makePlayer("Miner2"); m2.location={x:7995.5,y:64,z:8005.5}; join(m2); run(2);
    const eb2=world.beforeEvents.playerBreakBlock.fire({player:m2,block:{typeId:"minecraft:stone",location:{x:8000,y:63,z:8005},getTags:()=>[]},dimension:{id:"minecraft:overworld"},cancel:false});
    expect(reg.getRegion(base.key).permissions.enter===true && !eb2.cancel, "Entering allowed again: the old switches (Mining on) work again");
    staff.location={x:0.5,y:64,z:0.5}; leave(walker); leave(tp); }
  // staff always build
  const sb=world.beforeEvents.playerBreakBlock.fire({player:staff,block:{typeId:"minecraft:stone",location:{x:9002,y:63,z:9002},getTags:()=>[]},dimension:{id:"minecraft:overworld"},cancel:false});
  expect(!sb.cancel, "staff and higher can always build inside");
  // delete asks first
  const mi=btn((await via(op,ri))[1],"Market"); const mp=(await via(op,ri,mi))[2];
  await via(op,ri,mi,btn(mp,"Delete"),1); expect(reg.getRegion(market.key), "Cancel keeps it");
  await via(op,ri,mi,btn(mp,"Delete"),0); expect(!reg.getRegion(market.key) && log.adminLog().some(e=>e.action.includes('deleted region "Market"')), "Yes deletes it (logged)");
  deleteRegion: { const { deleteRegion } = reg; deleteRegion(base.key); }
  op.location={x:0.5,y:64,z:0.5}; leave(mem);
}

// ── Scaffold (part of the place check)
{
  const { getViolations: gv } = await import("../scripts/core/utils.js");
  const place=(p,x,y,z)=>{ const b={typeId:"minecraft:cobblestone",location:{x,y,z},setType(t){this.typeId=t}}; world.afterEvents.playerPlaceBlock.fire({player:p,block:b,dimension:p.dimension}); return b; };
  const lookAt=(p,b)=>{ const e=p.getHeadLocation(); const v={x:b.x+0.5-e.x,y:b.y+0.5-e.y,z:b.z+0.5-e.z}; const l=Math.hypot(v.x,v.y,v.z); p.view={x:v.x/l,y:v.y/l,z:v.z/l}; };
  // 1. not looking: placing under your feet while looking straight ahead
  const sc=makePlayer("Scaffolder"); join(sc); sc.location={x:20000.5,y:64,z:20000.5}; sc.view={x:0,y:0,z:1}; run(2);
  // (walking forward, a block appears under them each step)
  const b1=place(sc,20000,63,20000); run(10); sc.location={...sc.location,z:20001.5}; const b2=place(sc,20000,63,20001); run(10); sc.location={...sc.location,z:20002.5};
  expect(b1.typeId==="minecraft:cobblestone" && b2.typeId==="minecraft:cobblestone" && !gv(sc).place, "one or two odd placements (lag, quick turns) don't count");
  const b3=place(sc,20000,63,20002); run(2);
  expect(b3.typeId==="minecraft:air" && gv(sc).place>=1 && logs.some(l=>l.includes("Scaffolder failed place [BETA] (scaffold: placed a block") && l.includes("away from where they look")), "scaffold: blocks placed without looking at them are removed and flagged");
  // legit: looking at the block you place
  const lg=makePlayer("Builder"); lg.location={x:21000.5,y:64,z:21000.5}; run(2);
  for(let i=0;i<8;i++){ const t={x:21000,y:63,z:21000+i}; lookAt(lg,t); place(lg,t.x,t.y,t.z); lg.location={...lg.location,z:lg.location.z+1}; run(5); }
  expect(!gv(lg).place, "normal bridging (looking at the block, 4 a second) is fine");
  // silent rotation: the head turns to the block only for the tick it's placed
  const sn=makePlayer("SnapScaffold"); join(sn); sn.location={x:20500.5,y:64,z:20500.5}; sn.view={x:0,y:0,z:1}; run(4);
  const snapB=[];
  for(let i=0;i<4;i++){ const t={x:20500,y:63,z:20500+i}; sn.location={x:20500.5,y:64,z:20500.5+i}; run(3); lookAt(sn,t); snapB.push(place(sn,t.x,t.y,t.z)); sn.view={x:0,y:0,z:1}; run(4); }
  expect(snapB.some(b=>b.typeId==="minecraft:air") && logs.some(l=>l.includes("SnapScaffold failed place [BETA] (scaffold: head snapped to the block only while placing")), "scaffold: a head that snaps to the block only while placing (silent rotation) is caught");
  // legit: looking down at the blocks the whole time while bridging
  const lb=makePlayer("LegitBridger"); join(lb); lb.location={x:20600.5,y:64,z:20600.5}; run(4);
  for(let i=0;i<6;i++){ const t={x:20600,y:63,z:20600+i}; lb.location={x:20600.5,y:64,z:20600.5+i}; lookAt(lb,t); run(3); place(lb,t.x,t.y,t.z); run(4); }
  expect(!logs.some(l=>l.includes("LegitBridger failed")), "legit bridging (looking down at the block the whole time) isn't a snap");
  leave(sn); leave(lb);
  // touch controls: tapping without aiming isn't counted
  const tp=makePlayer("PhoneGuy"); tp.inputInfo={lastInputModeUsed:"Touch"}; join(tp); tp.location={x:22000.5,y:64,z:22000.5}; tp.view={x:0,y:0,z:1}; run(2);
  for(let i=0;i<5;i++){ place(tp,22000,63,22000+i); run(10); }
  expect(!gv(tp).place, "phone/tablet (touch) players aren't checked for looking");
  // 2. bridging too fast (even when looking)
  const fb=makePlayer("FastBridge"); join(fb); fb.location={x:23000.5,y:64,z:23000.5}; run(2);
  for(let i=0;i<12;i++){ const t={x:23000,y:63,z:23000+i}; lookAt(fb,t); place(fb,t.x,t.y,t.z); fb.location={...fb.location,z:fb.location.z+1}; run(1); }
  expect(gv(fb).place>=1 && logs.some(l=>l.includes("FastBridge failed place [BETA] (scaffold: bridged")), "bridging faster than 10 blocks a second is flagged");
  // 3. towering too fast vs normal jump-towering
  const tw=makePlayer("Tower"); join(tw); tw.location={x:24000.5,y:64,z:24000.5}; tw.view={x:0,y:-1,z:0}; run(2);
  for(let i=0;i<6;i++){ place(tw,24000,63+i,24000); tw.location={...tw.location,y:tw.location.y+1}; run(3); }
  expect(gv(tw).place>=1 && logs.some(l=>l.includes("Tower failed place [BETA] (scaffold: towered")), "towering 6 blocks in 1 second is flagged");
  const nt=makePlayer("NormalTower"); join(nt); nt.location={x:25000.5,y:64,z:25000.5}; nt.view={x:0,y:-1,z:0}; run(2);
  for(let i=0;i<6;i++){ place(nt,25000,63+i,25000); nt.location={...nt.location,y:nt.location.y+1}; run(10); }
  expect(!gv(nt).place, "normal jump-towering (2 a second) is fine");
  // staff are never checked
  const sv=staff.location; staff.location={x:26000.5,y:64,z:26000.5}; staff.view={x:0,y:0,z:1};
  for(let i=0;i<5;i++){ place(staff,26000,63,26000+i); run(2); }
  expect(!gv(staff).place, "staff are never checked"); staff.location=sv;
  for(const p of [sc,lg,tp,fb,tw,nt]) leave(p);
}

// ── Fast break (part of the nuker check)
{
  const { breakTicks } = await import("../scripts/modules/nuker.js");
  const PICK=["minecraft:is_pickaxe_item_destructible","stone"];
  const blk=(id,x,tags=PICK)=>({typeId:"minecraft:"+id,location:{x,y:63,z:27000},getTags:()=>tags});
  const hit=(p,b)=>world.afterEvents.entityHitBlock.fire({damagingEntity:p,hitBlock:b});
  const brk=(p,b,item)=>world.beforeEvents.playerBreakBlock.fire({player:p,block:b,itemStack:item,dimension:p.dimension,cancel:false});
  const wood=new ItemStack("minecraft:wooden_pickaxe");
  expect(breakTicks(bob,blk("stone",0),wood)===23 && breakTicks(bob,blk("stone",0),undefined)===45 && breakTicks(bob,blk("mystery_block",0),wood)===undefined, "fast break: stone takes 23 ticks with a wooden pickaxe, 45 by hand; unknown blocks are skipped");
  const dia=new ItemStack("minecraft:diamond_pickaxe"); dia.ench.push({type:{id:"efficiency"},level:5});
  const hp=makePlayer("HasteMiner"); hp.effects.haste={amplifier:1,duration:999};
  expect(breakTicks(hp,blk("stone",0),dia)===0, "Efficiency V diamond pickaxe + Haste II mines stone instantly: legit, never checked");
  expect(breakTicks(bob,blk("oak_log",0,["minecraft:is_axe_item_destructible","wood"]),wood)===60, "the wrong tool counts as a hand");
  // legit mining
  const lm=makePlayer("LegitMiner"); join(lm); lm.location={x:27000.5,y:64,z:27000.5}; run(2);
  let b=blk("stone",27000); hit(lm,b); run(23); let ev=brk(lm,b,wood);
  expect(!ev.cancel && !logs.some(l=>l.includes("LegitMiner failed")), "mining stone at the normal speed is fine");
  // instant break hack (hits, then breaks 2 ticks later)
  const ib=makePlayer("InstaBreak"); join(ib); ib.location={x:27010.5,y:64,z:27000.5}; run(2);
  b=blk("stone",27010); hit(ib,b); run(2); ev=brk(ib,b,wood);
  expect(ev.cancel && !logs.some(l=>l.includes("InstaBreak failed fastBreak")), "a fast break is cancelled; one alone isn't flagged (lag)");
  b=blk("stone",27011); hit(ib,b); run(2); ev=brk(ib,b,wood);
  expect(ev.cancel && logs.some(l=>l.includes("InstaBreak failed fastBreak (stone in 0.10s, needs 1.15s)")), "two fast breaks in a row are flagged");
  // breaks in the same tick as the hit (the break event comes first)
  const ib2=makePlayer("InstaBreak2"); join(ib2); ib2.location={x:27020.5,y:64,z:27000.5}; run(2);
  for(const x of [27020,27021]){ b=blk("cobblestone",x); brk(ib2,b,wood); hit(ib2,b); run(5); }
  expect(logs.some(l=>l.includes("InstaBreak2 failed fastBreak (cobblestone in")), "breaking in the same tick as the first hit is flagged too");
  expect(ib.msgs.some(m=>m.includes("broke too fast (instant break), so it was put back")), "the player is told the block was put back");
  // the event doesn't say the item: the one in their hand is used
  const sh=makePlayer("ShovelGuy"); join(sh); sh.location={x:27080.5,y:64,z:27000.5}; run(2);
  const ns=new ItemStack("minecraft:netherite_shovel"); ns.ench.push({type:{id:"efficiency"},level:5}); sh.inv[0]=ns; sh.selectedSlotIndex=0;
  let sc=0; for(let i=0;i<4;i++){ const d={typeId:"minecraft:dirt",location:{x:27080+i,y:63,z:27000},getTags:()=>["minecraft:is_shovel_item_destructible","dirt"]}; sh.view={x:0,y:-1,z:0}; sh.location={x:27080.5+i,y:64,z:27000.5}; hit(sh,d); run(1); if(brk(sh,d,undefined).cancel) sc++; run(3); }
  expect(sc===0 && !logs.some(l=>l.includes("ShovelGuy failed fastBreak")), "Efficiency V Netherite shovel on dirt (instant) isn't fast break, even when the event doesn't say the item");
  leave(sh);
  // holding the button: no new "started hitting" for each block
  const hd=makePlayer("HeldInsta"); join(hd); hd.location={x:27040.5,y:64,z:27000.5}; run(2);
  b=blk("stone",27040); hit(hd,b); run(23); brk(hd,b,wood);
  let hc=0; for(let i=1;i<=4;i++){ run(2); if(brk(hd,blk("stone",27040+i),wood).cancel) hc++; }
  expect(hc>=3 && logs.some(l=>l.includes("HeldInsta failed fastBreak (stone in 0.10s")), "fast break while HOLDING the button (no new hit per block) is caught");
  const hl=makePlayer("HeldLegit"); join(hl); hl.location={x:27050.5,y:64,z:27000.5}; run(2);
  b=blk("stone",27050); hit(hl,b); run(23); brk(hl,b,wood);
  for(let i=1;i<=4;i++){ run(24); brk(hl,blk("stone",27050+i),wood); }
  expect(!logs.some(l=>l.includes("HeldLegit failed fastBreak")), "holding to mine at the normal speed is fine");
  const { MODULES: MM } = await import("../scripts/config.js"); const { MODULE_INFO: MI2, moduleCategories: mc2 } = await import("../scripts/gui/chestgui.js");
  expect(MM.fastBreak?.action==="kick" && MM.fastBreak.vl===20 && MI2.fastBreak?.name==="Fast Break" && mc2().find(c=>c.id==="blocks").modules.includes("fastBreak"), "Fast Break is its own module (Block checks, kick at 20), separate from Nuker");
  // nuker: breaking blocks you aren't looking at
  const nl=makePlayer("NukerLook"); join(nl); nl.location={x:27060.5,y:64,z:27000.5}; nl.view={x:0,y:1,z:0}; run(2);
  for(let i=0;i<3;i++){ brk(nl,{typeId:"minecraft:dirt",location:{x:27060+i,y:63,z:27000},getTags:()=>[]},undefined); run(25); }
  expect(logs.some(l=>l.includes("NukerLook failed nuker (broke a block") && l.includes("away from where they look")), "nuker: breaking blocks you aren't looking at (3 in a row)");
  // legit insta-mining (Efficiency V + Haste II on stone) doesn't count as nuker
  const im=makePlayer("InstaMiner"); join(im); im.location={x:27070.5,y:64,z:27000.5}; im.effects.haste={amplifier:1,duration:999}; run(2);
  const dp=new ItemStack("minecraft:diamond_pickaxe"); dp.ench.push({type:{id:"efficiency"},level:5});
  let imc=0; for(let i=0;i<12;i++){ const bb=blk("stone",27070+(i%3)); im.view={x:0,y:-1,z:0}; im.location={x:27070.5+(i%3),y:64,z:27000.5}; if(brk(im,bb,dp).cancel) imc++; run(1); }
  expect(imc===0 && !logs.some(l=>l.includes("InstaMiner failed")), "legit insta-mining (Efficiency V + Haste II on stone) isn't nuker or fast break");
  // a cobblestone generator: Efficiency V netherite + a Haste I event mines the block every tick as it comes back
  { const gm=makePlayer("GenMiner"); join(gm); gm.location={x:27100.5,y:64,z:27000.5}; gm.view={x:0,y:-1,z:0}; gm.effects.haste={amplifier:0,duration:99999}; run(2);
    const np=new ItemStack("minecraft:netherite_pickaxe"); np.ench.push({type:{id:"efficiency"},level:5}); gm.inv[0]=np; gm.selectedSlotIndex=0;
    let gc=0; for(let i=0;i<30;i++){ const b={typeId:"minecraft:stone",location:{x:27100,y:63,z:27000},getTags:()=>PICK}; if(i===0) world.afterEvents.entityHitBlock.fire({damagingEntity:gm,hitBlock:b}); run(1); if(world.beforeEvents.playerBreakBlock.fire({player:gm,block:b,itemStack:np,dimension:gm.dimension,cancel:false}).cancel) gc++; }
    expect(gc===0 && !logs.some(l=>l.includes("GenMiner failed")), "a fast pickaxe + Haste on a generator (a block every tick, about 50ms apart, 20 a second) isn't nuker");
    leave(gm); }
  for(const p of [hd,hl,nl,im]) leave(p);
  // staff are never checked
  b=blk("stone",27030); hit(staff,b); ev=brk(staff,b,wood);
  expect(!ev.cancel, "staff are never checked for fast break");
  for(const p of [lm,ib,ib2]) leave(p);
}
// ── Towering isn't flying (a block placed under your feet is new ground)
{
  const tw=makePlayer("JumpTower"); join(tw); tw.location={x:28000.5,y:64,z:28000.5}; run(45);
  tw.isOnGround=false;
  for(let c=0;c<3;c++){ const base=64+c;
    for(let i=1;i<=6;i++){ tw.location={...tw.location,y:base+i*0.2}; run(1); }
    world.afterEvents.playerPlaceBlock.fire({player:tw,block:{typeId:"minecraft:dirt",location:{x:28000,y:base,z:28000},setType(){}},dimension:tw.dimension});
    tw.location={...tw.location,y:base+1.1}; run(1); tw.location={...tw.location,y:base+1}; run(1); }
  expect(!logs.some(l=>l.includes("JumpTower failed fly")), "jump-towering isn't flagged as fly (rose 1.75 blocks)");
  leave(tw);
}
// ── Phase (noclip) and the void
{
  const { MODULES: M2 } = await import("../scripts/config.js");
  const { MODULE_INFO } = await import("../scripts/gui/chestgui.js");
  expect("phase" in M2 && M2.phase.action==="kick" && M2.phase.vl===20 && MODULE_INFO.phase?.name==="Phase", "Phase is its own module (in the GUI and the UI module lists), kick at 20");
  // walking through a stone wall
  for(let z=29003;z<=29007;z++){ setBlock(29000,64,z,"minecraft:stone"); setBlock(29000,65,z,"minecraft:stone"); }
  const nc=makePlayer("Noclip"); join(nc); nc.location={x:29000.5,y:64,z:29000.5}; run(45);
  run(25,()=>{nc.location={...nc.location,z:nc.location.z+0.3}});
  expect(logs.some(l=>l.includes("Noclip failed phase (moving inside stone for 3 ticks)")) && nc.tp>0, "phase: walking through a wall is flagged and set back");
  // walking along a wall (touching it) is fine
  const wk=makePlayer("WallHugger"); join(wk); wk.location={x:29001.5,y:64,z:29002.5}; run(45);
  run(15,()=>{wk.location={...wk.location,z:wk.location.z+0.25}});
  expect(!logs.some(l=>l.includes("WallHugger failed")), "walking right next to a wall is fine");
  // stuck in a block after joining, then pushed out: not phase
  const st=makePlayer("StuckGuy"); st.location={x:29010.5,y:63.0,z:29010.5}; join(st); run(45);
  run(12,()=>{st.location={...st.location,y:Math.min(64,st.location.y+0.1)}});
  expect(!logs.some(l=>l.includes("StuckGuy failed phase")), "stuck in a block (joined inside one) and pushed out isn't phase");
  // the void: "on the ground" below the bottom of the world
  const vd=makePlayer("VoidWalker"); join(vd); vd.location={x:29020.5,y:-70,z:29020.5}; run(45);
  run(20,()=>{vd.location={...vd.location,x:vd.location.x+0.2}});
  expect(logs.some(l=>l.includes("VoidWalker failed fly (ground spoof")), "under the map: claiming to be on the ground in the void is caught");
  // staff are never checked
  const sv=staff.location; staff.location={x:29000.5,y:64,z:29000.5}; run(45);
  run(25,()=>{staff.location={...staff.location,z:staff.location.z+0.3}});
  expect(!logs.some(l=>l.includes(staff.name+" failed phase")), "staff are never checked for phase"); staff.location=sv;
  // walking through a 1-block log fast (in and out in 2 ticks)
  setBlock(29030,64,29033,"minecraft:oak_log"); setBlock(29030,65,29033,"minecraft:oak_log");
  const wt=makePlayer("LogPhaser"); join(wt); wt.location={x:29030.5,y:64,z:29031.5}; run(45);
  run(6,()=>{wt.location={...wt.location,z:wt.location.z+0.6}});
  expect(logs.some(l=>l.includes("LogPhaser failed phase (walked through oak log)")), "phase: walking straight through a log in 1-2 ticks is caught");
  // a mine that refills itself: a command block puts the stone back where they mined and walk
  for(const z of [29103,29104]) for(const y of [64,65]){ world.afterEvents.playerBreakBlock.fire({player:wt,block:{typeId:"minecraft:air",location:{x:29100,y,z}},dimension:wt.dimension}); setBlock(29100,y,z,"minecraft:stone"); }
  const mr=makePlayer("MineDigger"); join(mr); mr.location={x:29100.5,y:64,z:29101.5}; run(45);
  run(8,()=>{mr.location={...mr.location,z:mr.location.z+0.3}}); run(5);
  expect(!logs.some(l=>l.includes("MineDigger failed")), "phase: stone a refilling mine puts back where blocks were mined (a command block) isn't walking through stone");
  for(const y of [64,65]) setBlock(29110,y,29104,"minecraft:stone");
  const mp=makePlayer("MinePhaser"); join(mp); mp.location={x:29110.5,y:64,z:29101.5}; run(45);
  run(8,()=>{mp.location={...mp.location,z:mp.location.z+0.6}});
  expect(logs.some(l=>l.includes("MinePhaser failed phase")), "…stone nobody mined is still caught");
  leave(mr); leave(mp);
  // a command block teleports a player into a stone wall (a jail), again and again; they stand still in it
  for(let x=29119;x<=29121;x++) for(const y of [64,65]) setBlock(x,y,29120,"minecraft:stone");
  const jw=makePlayer("StuckInWall"); join(jw); jw.location={x:29120.5,y:64,z:29119.6}; run(45);
  for(let i=0;i<5;i++){ jw.location={x:29120.5,y:64,z:29119.6}; run(3); jw.location={x:29120.5,y:64,z:29120.5}; run(20); }
  expect(!logs.some(l=>l.includes("StuckInWall failed")), "phase: teleported into a stone wall by a command block (and standing still in it) isn't walking through stone");
  leave(jw);
  // walking around it (cutting the corner) is fine
  const ar=makePlayer("CornerCutter"); join(ar); ar.location={x:29029.2,y:64,z:29032.5}; run(45);
  run(4,()=>{ar.location={...ar.location,z:ar.location.z+0.5}});
  run(4,()=>{ar.location={...ar.location,x:ar.location.x+0.5}});
  expect(!logs.some(l=>l.includes("CornerCutter failed")), "walking around a log, cutting its corner, isn't phase");
  // lag: frozen, then catching up past the log isn't counted
  const lg=makePlayer("LaggyPast"); lg.location={x:29028.5,y:64,z:29031.0}; run(45);
  run(4,()=>{lg.location={...lg.location,z:lg.location.z+0.25}}); run(4); lg.location={...lg.location,x:29029.25,z:29034.0}; run(2);
  expect(!logs.some(l=>l.includes("LaggyPast failed phase")), "a lag catch-up near a log isn't phase");
  for(const p of [nc,wk,st,vd,wt,ar,lg]) leave(p);
}
// ── Jesus (walking on water or lava) and GhostHand (hitting through walls)
{
  const { MODULES: M2 } = await import("../scripts/config.js");
  const { MODULE_INFO, moduleCategories } = await import("../scripts/gui/chestgui.js");
  expect(M2.jesus?.action==="kick" && M2.jesus.vl===20 && MODULE_INFO.jesus?.name==="Jesus" && moduleCategories().find(c=>c.id==="movement").modules.includes("jesus"), "Jesus is its own module under Movement checks, kick at 20");
  for(let x=36000;x<=36030;x++) for(let z=36000;z<=36004;z++) setBlock(x,63,z,"minecraft:water");
  const je=makePlayer("WaterWalker"); join(je); je.location={x:36000.5,y:64,z:36002.5}; run(45);
  run(15,()=>{je.location={...je.location,x:je.location.x+0.2}});
  expect(logs.some(l=>l.includes("WaterWalker failed jesus (walking on water for 10 ticks)")) && je.tp>0, "Jesus: walking on water is caught and set back");
  // Horion's Jesus: feet a little under the surface, so the game says "in water"
  const jh=makePlayer("HorionJesus"); join(jh); jh.location={x:36000.5,y:63.9,z:36001.5}; jh.isInWater=true; run(45);
  run(15,()=>{jh.location={...jh.location,x:jh.location.x+0.2}});
  expect(logs.some(l=>l.includes("HorionJesus failed jesus (walking on water")), "Jesus: walking with the feet just under the surface (the game says 'in water') is caught");
  // a real player floating in deep water (feet over a block down, bobbing) isn't
  for(let x=36000;x<=36030;x++) for(let z=36000;z<=36004;z++) setBlock(x,62,z,"minecraft:water");
  const fl=makePlayer("Floater"); join(fl); fl.location={x:36005.5,y:62.6,z:36003.5}; fl.isInWater=true; run(45);
  let bob2=0; run(30,()=>{bob2++; fl.location={...fl.location,x:fl.location.x+0.1,y:62.6+(bob2%4<2?0.05:-0.05)}});
  expect(!logs.some(l=>l.includes("Floater failed")), "a real player floating in deep water isn't Jesus");
  leave(jh); leave(fl);
  for(let x=36100;x<=36130;x++) setBlock(x,63,36002,"minecraft:lava");
  const jl=makePlayer("LavaWalker"); join(jl); jl.location={x:36100.5,y:64,z:36002.5}; run(45);
  run(15,()=>{jl.location={...jl.location,x:jl.location.x+0.2}});
  expect(logs.some(l=>l.includes("LavaWalker failed jesus (walking on lava")), "Jesus: walking on lava is caught");
  // swimming, lily pads and boats are fine
  const sw=makePlayer("Swimmer"); join(sw); sw.location={x:36010.5,y:63.4,z:36000.5}; sw.isInWater=true; sw.isSwimming=true; run(45);
  run(15,()=>{sw.location={...sw.location,x:sw.location.x+0.2}});
  for(let x=36000;x<=36030;x++) setBlock(x,64,36004,"minecraft:waterlily");
  const lp=makePlayer("LilyHopper"); join(lp); lp.location={x:36000.5,y:64.09,z:36004.5}; run(45);
  run(15,()=>{lp.location={...lp.location,x:lp.location.x+0.2}});
  const { entities: ents } = await import("@minecraft/server"); const boat={id:"boat-1",typeId:"minecraft:boat",location:{x:36020.5,y:63.5,z:36001.5},dimension:je.dimension}; ents.push(boat);
  const bt=makePlayer("BoatStander"); join(bt); bt.location={x:36020.5,y:64,z:36001.5}; run(45);
  run(15,()=>{bt.location={...bt.location,x:bt.location.x+0.02}; boat.location={...bt.location,y:63.5}});
  ents.splice(ents.indexOf(boat),1);
  expect(!logs.some(l=>/(Swimmer|LilyHopper|BoatStander) failed/.test(l)), "swimming, standing on lily pads and on a boat aren't Jesus");
  for(const p of [je,jl,sw,lp,bt]) leave(p);

  // GhostHand: hitting a mob through a stone wall
  const gh=makePlayer("GhostHand"); join(gh); gh.location={x:37000.5,y:64,z:37000.5}; gh.view={x:0,y:0,z:1}; run(45);
  for(let x=36998;x<=37003;x++) for(let y=64;y<=67;y++) setBlock(x,y,37002,"minecraft:stone");
  const zb={id:"zomb-gh",typeId:"minecraft:zombie",location:{x:37000.5,y:64,z:37003.5},dimension:gh.dimension,isValid:true};
  const hitZ=(p)=>BETA_MODE?world.beforeEvents.playerItemAttackEntity.fire({player:p,target:zb,cancel:false}):world.beforeEvents.entityHurt.fire({hurtEntity:zb,damageSource:{damagingEntity:p,cause:"entityAttack"},damage:4,cancel:false});
  const g1=hitZ(gh); run(5); hitZ(gh); run(1);
  expect(g1.cancel && logs.some(l=>l.includes("GhostHand failed combat (ghosthand: hit zombie through stone")), "GhostHand: hits through a stone wall are blocked and flagged");
  // a normal hit with nothing in the way, and over a 1-block wall (its head shows)
  const ok=makePlayer("FairFighter"); join(ok); ok.location={x:37100.5,y:64,z:37100.5}; ok.view={x:0,y:0,z:1}; run(45);
  zb.location={x:37100.5,y:64,z:37102.5}; const n1=hitZ(ok); run(5);
  setBlock(37100,64,37101,"minecraft:stone"); const n2=hitZ(ok); run(5);
  expect(!n1.cancel && !n2.cancel && !logs.some(l=>l.includes("FairFighter failed")), "normal hits, and hitting over a 1-block wall, are fine");
  for(const p of [gh,ok]) leave(p);
}
// ── Anti-Grief: explode / break blocks per exploding thing, block lists, regions, explosives for Admins only
{
  const tick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
  const viaMenu=async(who,...sel)=>{ const k=shown.length; responses.push(...sel.map(x=>typeof x==="number"?{selection:x}:x)); cmd("gui",who); await tick(sel.length+4); return shown.slice(k); };
  const { ANTI_GRIEF } = await import("../scripts/config.js");
  const { ItemStack } = await import("@minecraft/server");
  const { resetNerd } = await import("../scripts/core/nerd.js");
  const { createRegion, setRegionExplosionRule, deleteRegion } = await import("../scripts/moderation/region.js");
  const at={x:46000,y:64,z:46000};
  const boom=(typeId,blocks=[{location:{x:46000,y:63,z:46000},typeId:"minecraft:stone"}],loc=at)=>{ const src=typeId?{typeId,location:loc,isValid:true,gone:false,remove(){this.gone=true}}:undefined; let kept="untouched";
    const ev=world.beforeEvents.explosion.fire({dimension:op.dimension,source:src,getImpactedBlocks:()=>blocks,setImpactedBlocks(b){kept=b},cancel:false}); run(2); return {kept,cancel:ev.cancel,gone:src?.gone}; };
  const gm=makePlayer("Griefer"); join(gm); gm.location={x:46000.5,y:64,z:46000.5}; run(45);
  expect(!ANTI_GRIEF.enabled && boom("minecraft:tnt").kept==="untouched", "Anti-Grief is off by default: TNT works like normal");
  gm.inv[0]=new ItemStack("minecraft:tnt"); run(25);
  expect(gm.inv[0]?.typeId==="minecraft:tnt", "…and Members can have TNT");
  let f=await viaMenu(op); const ag=f[0].buttons.findIndex(b=>b.text.includes("Anti-Grief"));
  const staffMain=(await viaMenu(staff))[0];
  expect(ag>=0 && !staffMain.buttons.some(b=>b.text.includes("Anti-Grief")), "Anti-Grief is its own button in Rubedo Settings (Admins and up)");
  f=await viaMenu(op,ag,0);
  const page=f[1];
  expect(ANTI_GRIEF.enabled && page.title==="Anti-Grief" && page.body.includes("[BETA]") && page.buttons.length===14 && page.buttons[1].text.includes("Creepers") && page.buttons[4].text.includes("TNT") && page.buttons[4].icon==="textures/blocks/tnt_side" && page.buttons[7].text.includes("Beds"), "tapping it turns Anti-Grief on; every exploding thing has a button with its picture");
  expect(boom("minecraft:tnt").kept==="untouched" && boom("minecraft:creeper").kept==="untouched", "on, but every switch starts on: explosions are still normal until you change one");
  f=await viaMenu(op,ag,4,1); // TNT → Break blocks off
  expect(f[2].title.startsWith("TNT") && !ANTI_GRIEF.sources.tnt.breakBlocks && boom("minecraft:tnt").kept.length===0 && boom("minecraft:creeper").kept==="untouched", "TNT break blocks off: TNT explodes but breaks nothing; creepers are separate");
  await viaMenu(op,ag,1,0); // Creepers → Explode off
  { const b=boom("minecraft:creeper"); expect(b.cancel && b.gone, "Creepers explode off: the creeper disappears right before it blows up"); }
  await viaMenu(op,ag,7,0); // Beds and anchors → Explode off
  expect(boom(undefined).cancel, "Beds and respawn anchors explode off: they don't blow up");
  // block lists, with pictures
  await viaMenu(op,ag,8,0,{formValues:["obsidian"]});
  f=await viaMenu(op,ag,8);
  expect(ANTI_GRIEF.neverBreak.includes("minecraft:obsidian") && f[2].buttons[2].text.includes("obsidian") && f[2].buttons[2].icon==="textures/blocks/obsidian", "Never destroyed: add a block by typing it; it shows with a block picture");
  await viaMenu(op,ag,4,1); // TNT break blocks back on
  const mixed=[{location:{x:46000,y:63,z:46000},typeId:"minecraft:obsidian"},{location:{x:46001,y:63,z:46000},typeId:"minecraft:dirt"}];
  { const k=boom("minecraft:tnt",mixed).kept; expect(k.length===1 && k[0].typeId==="minecraft:dirt", "blocks on Never destroyed survive even when TNT breaks blocks"); }
  await viaMenu(op,ag,4,1); // TNT break blocks off again
  await viaMenu(op,ag,9,0,{formValues:["dirt"]});
  { const k=boom("minecraft:tnt",mixed).kept; expect(k.length===1 && k[0].typeId==="minecraft:dirt", "blocks on Can still be destroyed break even when TNT can't break blocks"); }
  f=await viaMenu(op,ag,9,2);
  expect(!ANTI_GRIEF.alwaysBreak.includes("dirt"), "tapping a block in the list removes it");
  // a region wins over the world's blacklist
  await viaMenu(op,ag,4,0); // TNT explode off in the world
  expect(boom("minecraft:tnt").cancel, "TNT explode off in the world: lit TNT just disappears");
  const arena=createRegion({x:48000,z:48000},{x:48010,z:48010},"minecraft:overworld","TNT Arena","test");
  const inArena={x:48005,y:64,z:48005}, arenaBlocks=[{location:{x:48005,y:63,z:48005},typeId:"minecraft:stone"}];
  expect(boom("minecraft:tnt",arenaBlocks,inArena).cancel, "a new region is protected: nothing explodes inside");
  setRegionExplosionRule(arena,"tnt","explode",true); setRegionExplosionRule(arena,"tnt","breakBlocks",true); run(1);
  { const b=boom("minecraft:tnt",arenaBlocks,inArena); expect(!b.cancel && b.kept==="untouched", "a region that allows TNT gets it, even though the world blocks TNT"); }
  deleteRegion(arena.key);
  // fire from the blast is put out
  setBlock(46002,64,46000,"minecraft:fire"); boom("minecraft:fireball",undefined,{x:46001,y:64,z:46000}); run(25);
  expect(world.getDimension("overworld").getBlock({x:46002,y:64,z:46000}).typeId==="minecraft:air", "fire an explosion leaves is put out");
  // explosives: taken from Members, Admins keep them
  gm.inv[0]=new ItemStack("minecraft:tnt"); gm.inv[5]=new ItemStack("minecraft:end_crystal"); gm.inv[6]=new ItemStack("minecraft:diamond"); op.inv[0]=new ItemStack("minecraft:tnt"); run(25);
  expect(!gm.inv[0] && !gm.inv[5] && gm.inv[6] && op.inv[0]?.typeId==="minecraft:tnt" && gm.msgs.some(m=>m.includes("Only Admins can have some explosives")), "Members lose TNT and end crystals (and are told); Admins keep theirs");
  const blk={typeId:"minecraft:tnt",location:{x:46001,y:64,z:46000},dimension:gm.dimension,setType(t){this.typeId=t}}; world.afterEvents.playerPlaceBlock.fire({player:gm,block:blk,dimension:gm.dimension});
  expect(blk.typeId==="minecraft:air", "TNT a Member places is removed");
  // Hurt mobs: per exploding thing, plus the Never hurt list
  { const hurt=(mob,cause,by,loc=at)=>{ const e={id:"m"+Math.random(),typeId:mob,location:loc,dimension:op.dimension,isValid:true,getComponent:()=>undefined};
      return world.beforeEvents.entityHurt.fire({hurtEntity:e,damageSource:{cause,damagingEntity:by?{typeId:by,location:loc}:undefined},damage:10,cancel:false}).cancel; };
    expect(!hurt("minecraft:cow","entityExplosion","minecraft:tnt"), "Hurt mobs is on by default: TNT hurts mobs");
    f=await viaMenu(op,ag,4,2); // TNT → Hurt mobs off
    expect(f[2].buttons.length===4 && !ANTI_GRIEF.sources.tnt.hurtMobs && hurt("minecraft:cow","entityExplosion","minecraft:tnt") && !hurt("minecraft:player","entityExplosion","minecraft:tnt") && !hurt("minecraft:cow","entityExplosion","minecraft:creeper") && !hurt("minecraft:cow","entityAttack","minecraft:zombie"), "TNT Hurt mobs off: TNT doesn't hurt mobs (players still, creepers still, normal hits still)");
    await viaMenu(op,ag,10,0,{formValues:["villager"]});
    expect(ANTI_GRIEF.neverHurt.includes("minecraft:villager") && hurt("minecraft:villager","entityExplosion","minecraft:creeper") && !hurt("minecraft:cow","entityExplosion","minecraft:creeper"), "Never hurt list: a villager is safe even from creepers that hurt mobs");
    const { createRegion: cr2, setRegionExplosionRule: sr2, deleteRegion: dr2 } = await import("../scripts/moderation/region.js");
    const pen=cr2({x:51000,z:51000},{x:51010,z:51010},"minecraft:overworld","Farm","test"); run(1);
    const inPen={x:51005,y:64,z:51005};
    expect(hurt("minecraft:cow","entityExplosion","minecraft:creeper",inPen), "regions: Hurt mobs is off by default (protected)");
    sr2(pen,"creeper","hurtMobs",true); run(1);
    expect(!hurt("minecraft:cow","entityExplosion","minecraft:creeper",inPen), "a region can turn Hurt mobs on for its own area");
    dr2(pen.key);
    await viaMenu(op,ag,4,2); }
  // the explosive items blacklist: pick which ones
  f=await viaMenu(op,ag,12);
  expect(f[2].title==="Explosive items" && f[2].buttons.length===7 && f[2].buttons[1].text.includes("TNT") && f[2].buttons[1].icon==="textures/blocks/tnt_side", "Explosive items: a list of explosives with pictures");
  await viaMenu(op,ag,12,1); // TNT → everyone
  gm.inv[0]=new ItemStack("minecraft:tnt"); gm.inv[5]=new ItemStack("minecraft:end_crystal"); run(25);
  expect(gm.inv[0]?.typeId==="minecraft:tnt" && !gm.inv[5] && gm.inv[6]?.typeId==="minecraft:diamond", "TNT taken off the list: Members keep TNT; end crystals are still taken; nothing else is ever taken");
  await viaMenu(op,ag,12,1); // TNT → Admins only again
  // regions follow the list (synced) and can allow some there only
  { const { createRegion, setRegionExplosives, deleteRegion, getRegion } = await import("../scripts/moderation/region.js");
    const park=createRegion({x:50000,z:50000},{x:50010,z:50010},"minecraft:overworld","TNT Park","test"); run(1);
    gm.location={x:50005.5,y:64,z:50005.5}; gm.inv[0]=new ItemStack("minecraft:tnt"); run(25);
    expect(!gm.inv[0], "a region follows the world's explosive list by default (synced)");
    setRegionExplosives(getRegion(park.key),{allow:"minecraft:tnt"}); run(1);
    gm.inv[0]=new ItemStack("minecraft:tnt"); run(25);
    expect(gm.inv[0]?.typeId==="minecraft:tnt" && ANTI_GRIEF.explosiveItems["minecraft:tnt"], "TNT allowed in the region: Members keep it there; the world's list doesn't change");
    gm.location={x:46000.5,y:64,z:46000.5}; run(25);
    expect(!gm.inv[0] && gm.inv[6]?.typeId==="minecraft:diamond", "leaving the region: only the TNT is taken, nothing else");
    setRegionExplosives(getRegion(park.key),{sync:false}); gm.location={x:50005.5,y:64,z:50005.5}; gm.inv[5]=new ItemStack("minecraft:end_crystal"); run(25);
    expect(gm.inv[5]?.typeId==="minecraft:end_crystal", "sync off: everyone can have explosives in that region");
    gm.location={x:46000.5,y:64,z:46000.5}; deleteRegion(park.key); run(25); }
  f=await viaMenu(op,ag,0);
  expect(!ANTI_GRIEF.enabled && boom("minecraft:tnt").kept==="untouched" && !boom("minecraft:creeper").cancel, "turned off: explosions are normal again");
  resetNerd("antigrief"); op.inv[0]=undefined; leave(gm);
}
// ── PvP: knockback (TNT, hits) isn't fly, and PvP combat control (Normal / Relaxed, per region)
{
  const kb=makePlayer("TntLaunched"); join(kb); kb.location={x:44000.5,y:64,z:44000.5}; run(45);
  world.beforeEvents.explosion.fire({dimension:kb.dimension,source:{location:{x:44001,y:64,z:44001}},getImpactedBlocks:()=>[],setImpactedBlocks(){}});
  run(2); kb.isOnGround=false;
  run(30,()=>{kb.location={...kb.location,y:kb.location.y+0.2,x:kb.location.x+0.3}});
  run(50); // flying high for a long time, still going up and floating
  run(60,()=>{kb.location={...kb.location,y:Math.max(64,kb.location.y-0.4)}});
  kb.isOnGround=true; run(10);
  expect(!logs.some(l=>l.includes("TntLaunched failed")), "launched by TNT: not flagged while in the air, however long (until they land)");
  kb.isOnGround=false; run(20,()=>{kb.location={...kb.location,y:kb.location.y+0.5}});
  expect(logs.some(l=>l.includes("TntLaunched failed fly")), "…after landing, flying is caught again");
  leave(kb);
  const mh=makePlayer("HitThenFly"); join(mh); mh.location={x:44100.5,y:64,z:44100.5}; run(45);
  world.afterEvents.entityHurt.fire({hurtEntity:mh,damageSource:{cause:"entityAttack",damagingEntity:{id:"z",typeId:"minecraft:zombie",isValid:true,location:mh.location}},damage:2});
  mh.isOnGround=false; run(10,()=>{mh.location={...mh.location,y:mh.location.y+0.4}}); run(130);
  expect(logs.some(l=>l.includes("HitThenFly failed fly")), "a melee hit only gives 3 seconds: hovering in the air after that is still fly");
  leave(mh);

  const { saveNerd } = await import("../scripts/core/nerd.js");
  const { createRegion, setRegionPvpMode, deleteRegion } = await import("../scripts/moderation/region.js");
  const a=makePlayer("LongArm"); join(a); a.location={x:45000.5,y:64,z:45000.5}; a.view={x:0,y:0,z:1}; run(45);
  const t=makePlayer("Target5"); join(t); t.location={x:45000.5,y:64,z:45005.7}; run(5);
  const hit=(p,tg)=>BETA_MODE?world.beforeEvents.playerItemAttackEntity.fire({player:p,target:tg,cancel:false}):world.beforeEvents.entityHurt.fire({hurtEntity:tg,damageSource:{damagingEntity:p,cause:"entityAttack"},damage:4,cancel:false});
  const n0=logs.length; hit(a,t); run(5);
  expect(logs.slice(n0).some(l=>l.includes("LongArm failed reach")), "Normal: hitting a player 5+ blocks away is reach");
  saveNerd({"general.pvpMode":"relaxed"});
  const n1=logs.length; const h1=hit(a,t); run(5);
  expect(!h1.cancel && !logs.slice(n1).some(l=>l.includes("LongArm failed")), "PvP combat control Relaxed: 5.2 blocks is fine (up to 5.5)");
  const vk=turning(makePlayer("RelaxedNoKb")); join(vk); vk.location={x:45100.5,y:64,z:45100.5}; run(45);
  const zz={id:"zz",typeId:"minecraft:zombie",isValid:true,location:{x:45100.5,y:64,z:45099}};
  for(let i=0;i<4;i++){world.afterEvents.entityHurt.fire({hurtEntity:vk,damageSource:{damagingEntity:zz,cause:"entityAttack"},damage:2}); run(10)}
  expect(!logs.some(l=>l.includes("RelaxedNoKb failed")), "Relaxed: Velocity is off");
  saveNerd({"general.pvpMode":"normal"});
  const r=createRegion({x:44990,z:44990},{x:45010,z:45010},"minecraft:overworld","Arena","test"); setRegionPvpMode(r,"relaxed"); run(1);
  const n2=logs.length; hit(a,t); run(5);
  expect(!logs.slice(n2).some(l=>l.includes("LongArm failed")), "a region set to Relaxed is Relaxed inside, even when Nerd Settings is Normal");
  setRegionPvpMode(r,undefined); run(1);
  const n3=logs.length; hit(a,t); run(5);
  expect(logs.slice(n3).some(l=>l.includes("LongArm failed reach")), "…set back to Nerd Settings: Normal again");
  deleteRegion(r.key);
  for(const p of [a,t,vk]) leave(p);
}
// ── Chat filter: spelled-around words, languages, your own words
{
  const { findBadWord } = await import("../scripts/core/chatfilter.js");
  const { saveNerd, settingsOn } = await import("../scripts/core/nerd.js");
  const bad=["f*ck you","sh1t","$h!t happens","FUUUUCK","you're a motherfucking noob","fuckface","what the fuck!","kys","kill yourself","eres un pendejo","hijo de puta","putain","va te faire enculé","du hurensohn","kurwa","сука блять","cyka blyat","pinche cabrón","tangina mo","vai se foder","cazzo","씨발","傻逼","madarchod","n1gg3r"];
  const missed=bad.filter(m=>!findBadWord(m));
  expect(!missed.length, "chat filter catches spelled-around words, slang and other languages"+(missed.length?": missed "+missed.join(", "):""));
  const fine=["I live in Scunthorpe","class assignment","pass the glass","woop woop","shiitake pizza","Niger is a country","I need assistance","hello there","good game","a cocktail and a peacock","the analyst said","2007 was cool","sussex","assassin","what the heck","therapist","Dick Grayson? no: Richard","grape juice"];
  const flagged=fine.filter(m=>findBadWord(m) && !m.includes("Dick"));
  expect(!flagged.length, "normal messages aren't blocked"+(flagged.length?": "+flagged.map(m=>m+" → "+findBadWord(m)).join(", "):""));
  expect(findBadWord("he said FUUUCK!")==="FUUUCK", "it says the word as they typed it");
  expect(settingsOn("chatfilter").length===4, "Nerd Settings has a Chat filter page");
  saveNerd({"chatFilter.blocked":"noob, ez", "chatFilter.allowed":"crap, bastard"});
  expect(findBadWord("ur a noob")==="noob" && findBadWord("EZ")==="EZ" && !findBadWord("you bastard"), "your own blocked and allowed words work");
  saveNerd({"chatFilter.spelledAround":false});
  expect(!findBadWord("f*ck") && findBadWord("fuck"), "spelled-around catching can be turned off");
  saveNerd({"chatFilter.blocked":"", "chatFilter.allowed":"", "chatFilter.spelledAround":true});
}
// ── ElytraFly, Vehicle (EntityFly/Speed/Jesus) and Velocity (anti-knockback)
{
  const glider=(name,x)=>{const p=makePlayer(name); join(p); p.location={x,y:120,z:41000.5}; p.isOnGround=false; p.isGliding=true; run(45,()=>{p.location={...p.location,x:p.location.x+1,y:p.location.y-0.3}}); return p};
  const ec=glider("ElytraClimber",41000.5); run(45,()=>{ec.location={...ec.location,x:ec.location.x+1,y:ec.location.y+0.2}});
  expect(logs.some(l=>l.includes("ElytraClimber failed fly (elytra fly: climbing for")), "ElytraFly: climbing at the same speed for 2s is caught");
  const eh=glider("ElytraHover",41100.5); run(25,()=>{eh.location={...eh.location,x:eh.location.x+0.05}});
  expect(logs.some(l=>l.includes("ElytraHover failed fly (elytra fly: hovering while gliding")), "ElytraFly: hovering in the air while gliding is caught");
  const ez=glider("ElytraLag",41150.5); run(30); run(45,()=>{ez.location={...ez.location,x:ez.location.x+1,y:ez.location.y-0.3}});
  expect(!logs.some(l=>l.includes("ElytraLag failed")), "ElytraFly: a gliding player whose game freezes for 1.5 seconds (lag) isn't flagged");
  const ezz=glider("ElytraFrozen",41170.5); run(70);
  expect(logs.some(l=>l.includes("ElytraFrozen failed fly (elytra fly: hovering without moving for")), "…but gliding without moving at all for over 3 seconds is caught");
  const ef=glider("ElytraFast",41200.5); run(8,()=>{ef.location={...ef.location,x:ef.location.x+5}});
  expect(logs.some(l=>l.includes("ElytraFast failed fly (elytra fly: 5.00 blocks a tick")), "ElytraFly: going 5 blocks a tick with no firework is caught");
  // real gliding: pulling up out of a dive (slows down), and a firework boost
  const eg=glider("RealGlider",41300.5); let sp=2.5;
  run(45,()=>{sp-=0.05; eg.location={...eg.location,x:eg.location.x+sp,y:eg.location.y+0.3}}); leave(eg);
  const fw=glider("FireworkFlyer",41400.5); world.afterEvents.itemUse.fire({source:fw,itemStack:{typeId:"minecraft:firework_rocket"}});
  run(40,()=>{fw.location={...fw.location,x:fw.location.x+3,y:fw.location.y+0.5}});
  expect(!logs.some(l=>/(RealGlider|FireworkFlyer) failed/.test(l)), "pulling up out of a dive and flying with a firework aren't ElytraFly");
  for(const p of [ec,eh,ez,ezz,ef,fw]) leave(p);

  // Vehicle
  const { MODULES: M3, BETA_CHECKS: BC } = await import("../scripts/config.js");
  const { moduleCategories: mc } = await import("../scripts/gui/chestgui.js");
  expect(M3.vehicle?.action==="kick" && !BC.vehicle && mc().find(c=>c.id==="movement").modules.includes("vehicle"), "Vehicle is a stable module under Movement checks");
  const rider=(name,typeId,loc)=>{const p=makePlayer(name); join(p); p.location={...loc,y:loc.y+0.6};
    const v={id:"v-"+name,typeId,location:{...loc},dimension:p.dimension,isValid:true,tp:0,teleport(l){this.location={...l};this.tp++}};
    const orig=p.getComponent.bind(p); p.getComponent=(c)=>c==="minecraft:riding"?{entityRidingOn:v}:orig(c); run(15); return [p,v]};
  const mv=(p,v,dx,dy=0)=>{v.location={...v.location,x:v.location.x+dx,y:v.location.y+dy}; p.location={...v.location,y:v.location.y+0.6}};
  const [vf,hf]=rider("HorseFlyer","minecraft:horse",{x:42000.5,y:64,z:42000.5}); run(30,()=>mv(vf,hf,0.3,0.2));
  expect(logs.some(l=>l.includes("HorseFlyer failed vehicle (entity fly: horse in the air")) && hf.tp>0, "EntityFly: a horse flying up is caught and put back down");
  const [vs,bs]=rider("BoatSpeeder","minecraft:oak_boat",{x:42100.5,y:64,z:42000.5}); run(20,()=>mv(vs,bs,6));
  expect(logs.some(l=>l.includes("BoatSpeeder failed vehicle (entity speed: boat at 6.00")), "EntitySpeed: a boat going 6 blocks a tick is caught");
  for(let x=42200;x<=42240;x++) for(let z=41999;z<=42001;z++) setBlock(x,63,z,"minecraft:water");
  const [vj,hj]=rider("HorseJesus","minecraft:horse",{x:42200.5,y:64,z:42000.5}); run(25,()=>mv(vj,hj,0.3));
  expect(logs.some(l=>l.includes("HorseJesus failed vehicle (entity jesus: horse walking on water")), "EntityJesus: a horse walking on water is caught");
  // fine: a horse jump, a boat on water, an ice boat at 3.5, a horse galloping
  const [lj,hl]=rider("HorseJumper","minecraft:horse",{x:42300.5,y:64,z:42000.5}); const jump=[0.5,0.4,0.3,0.2,0.1,0,-0.1,-0.2,-0.3,-0.4,-0.5];
  run(40,(i)=>mv(lj,hl,0.5,jump[i%20] ?? 0));
  const [lb,bb]=rider("BoatRower","minecraft:boat",{x:42210.5,y:63.9,z:42001.5}); run(25,()=>mv(lb,bb,0.4));
  const [li,bi]=rider("IceBoater","minecraft:oak_chest_boat",{x:42400.5,y:64,z:42000.5}); run(30,()=>mv(li,bi,3.5));
  expect(!logs.some(l=>/(HorseJumper|BoatRower|IceBoater) failed/.test(l)), "a horse jump, a boat on water and an ice boat at 3.5 blocks a tick are fine");
  for(const p of [vf,vs,vj,lj,lb,li]) leave(p);

  // Velocity
  const atk={id:"atk-vel",typeId:"minecraft:zombie",isValid:true,location:{x:0,y:64,z:0}};
  const hit=(p)=>{atk.location={x:p.location.x,y:64,z:p.location.z-1.5}; world.afterEvents.entityHurt.fire({hurtEntity:p,damageSource:{damagingEntity:atk,cause:"entityAttack"},damage:4})};
  const nk=turning(makePlayer("NoKnockback")); join(nk); nk.location={x:43000.5,y:64,z:43000.5}; run(45);
  for(let i=0;i<3;i++){hit(nk); run(10)}
  expect(!logs.some(l=>l.includes("NoKnockback failed")), "Velocity waits a second before flagging (a lag catch-up may still come)");
  run(20);
  expect(logs.some(l=>l.includes("NoKnockback failed combat (velocity: didn't move after 3 hits")), "Velocity: not moving at all after 3 hits is caught");
  const nt=turning(makePlayer("Netherite")); join(nt); nt.location={x:43100.5,y:64,z:43100.5}; run(45);
  for(let i=0;i<4;i++){hit(nt); run(2,()=>{nt.location={...nt.location,z:nt.location.z+0.03}}); run(8)}
  for(let x=43199;x<=43201;x++) for(let y=64;y<=66;y++) setBlock(x,y,43201,"minecraft:stone");
  const wl=turning(makePlayer("AgainstWall")); join(wl); wl.location={x:43200.5,y:64,z:43200.5}; run(45);
  for(let i=0;i<4;i++){hit(wl); run(10)}
  expect(!logs.some(l=>/(Netherite|AgainstWall) failed/.test(l)), "a little knockback (netherite) and being pushed into a wall aren't Velocity");
  const sf=turning(makePlayer("SafeAtSpawn")); join(sf); sf.location={x:43300.5,y:64,z:43300.5}; sf.effects.resistance={amplifier:255,duration:999999}; run(45);
  for(let i=0;i<4;i++){hit(sf); run(30)}
  const zd=turning(makePlayer("ZeroDamage")); join(zd); zd.location={x:43400.5,y:64,z:43400.5}; run(45);
  for(let i=0;i<4;i++){atk.location={x:zd.location.x,y:64,z:zd.location.z-1.5}; world.afterEvents.entityHurt.fire({hurtEntity:zd,damageSource:{damagingEntity:atk,cause:"entityAttack"},damage:0}); run(30)}
  { const { saveNerd } = await import("../scripts/core/nerd.js"); saveNerd({"general.velocity":false});
    const vo=turning(makePlayer("VelocityOff")); join(vo); vo.location={x:43500.5,y:64,z:43500.5}; run(45);
    for(let i=0;i<4;i++){hit(vo); run(30)}
    saveNerd({"general.velocity":true});
    expect(!logs.some(l=>l.includes("VelocityOff failed")), "Velocity can be switched off on its own (Nerd Settings → General)"); leave(vo); }
  expect(!logs.some(l=>/(SafeAtSpawn|ZeroDamage) failed/.test(l)), "Velocity: hits that can't hurt you (Resistance V+, like a safe spawn or shop, or 0 damage) aren't anti-knockback");
  leave(sf); leave(zd);
  // a game that stopped sending (a phone switched to another app): not moving or turning at all
  const af=makePlayer("AppSwitched"); join(af); af.location={x:43600.5,y:64,z:43600.5}; run(45);
  for(let i=0;i<4;i++){hit(af); run(30)}
  // held in place by a command block (tag @p add rubedo:tp, then a tp every tick)
  const jv=turning(makePlayer("JailedHit")); join(jv); jv.location={x:43700.5,y:64,z:43700.5}; run(45); jv.addTag("rubedo:tp");
  for(let i=0;i<4;i++){hit(jv); run(30)}
  expect(!logs.some(l=>/(AppSwitched|JailedHit) failed/.test(l)), "Velocity: a game that stopped sending (switched to another app) or a player held by a command block (rubedo:tp) isn't anti-knockback");
  leave(af); leave(jv);
  for(const p of [nk,nt,wl]) leave(p);
}
// ── Nuker through walls (Fucker) and kick messages for the world host
{
  const brk=(p,x,y,z,id="minecraft:red_bed")=>world.beforeEvents.playerBreakBlock.fire({player:p,block:{typeId:id,location:{x,y,z},getTags:()=>[]},dimension:p.dimension,cancel:false});
  const fk=makePlayer("BedFucker"); join(fk); fk.location={x:39000.5,y:64,z:39000.5}; run(45);
  // a bed in a room with stone walls all around, 3 blocks away
  for(let x=38999;x<=39001;x++) for(let y=64;y<=66;y++) setBlock(x,y,39002,"minecraft:stone");
  setBlock(39000,64,39003,"minecraft:red_bed"); for(let y=64;y<=66;y++){ setBlock(38999,y,39003,"minecraft:stone"); setBlock(39001,y,39003,"minecraft:stone"); }
  setBlock(39000,65,39003,"minecraft:stone");
  fk.view={x:0,y:-0.3,z:0.95}; const w1=brk(fk,39000,64,39003); run(2); const w2=brk(fk,39000,64,39003); run(2);
  expect(w1.cancel && w2.cancel && logs.some(l=>l.includes("BedFucker failed nuker (through walls: broke red bed hidden behind stone)")), "Nuker through walls: breaking a bed hidden behind stone is cancelled and flagged");
  // the block right in front of you, a block you see over a 1-block wall, and digging down
  const mk=(name,x)=>{ const p=makePlayer(name); join(p); p.location={x:x+0.5,y:64,z:39100.5}; run(45); return p; };
  const m1=mk("HonestMiner",39100); setBlock(39100,64,39101,"minecraft:dirt"); m1.view={x:0,y:-0.5,z:0.85}; const o1=brk(m1,39100,64,39101,"minecraft:dirt");
  const m2=mk("WallLooker",39110); setBlock(39110,64,39102,"minecraft:stone"); setBlock(39110,65,39103,"minecraft:oak_log"); m2.view={x:0,y:0,z:1}; const o2=brk(m2,39110,65,39103,"minecraft:oak_log");
  const m3=mk("DigDown",39120); m3.view={x:0,y:-1,z:0}; const o3=brk(m3,39120,63,39100,"minecraft:stone");
  expect(!o1.cancel && !o2.cancel && !o3.cancel && !logs.some(l=>/(HonestMiner|WallLooker|DigDown) failed/.test(l)), "breaking blocks you can see (in front, over a wall, under your feet) is fine");
  const mn=m1; leave(m2); leave(m3);
  leave(fk); leave(mn);
  // the world host can't be kicked: say so once a minute, never "was kicked", no kick in their history
  const hk=makePlayer("HostKick"); kickFails.add("HostKick"); join(hk); run(45);
  const { flag } = await import("../scripts/core/utils.js");
  for(let i=0;i<5;i++){ flag(hk,"fastBreak","coal ore in 0.05s, needs 4.50s",20); run(2); }
  const kickedMsgs=logs.filter(l=>l.includes("HostKick was kicked for")).length;
  const cant=[...staff.msgs,...logs].filter(m=>m.includes("HostKick§7 couldn't be kicked for fastBreak")).length;
  expect(kickedMsgs===0 && cant===1, "world host over the kick VL: says 'couldn't be kicked' once, never 'was kicked'");
  const { historyOf } = await import("../scripts/moderation/history.js");
  expect(!(historyOf(hk.id)?.punishments??[]).some(x=>x.type==="kick"), "a failed kick isn't added to their history");
  leave(hk);
}
// ── Bunny-hopping up leaves (landing and jumping again between two ticks)
{
  const bh=makePlayer("LeafHopper"); join(bh); bh.location={x:40000.5,y:64,z:40000.5}; run(45);
  const rel=[0.42,0.75,1.0,1.17,1.26,1.18,1.10]; let base=64;
  bh.isOnGround=false;
  for(let hop=0;hop<4;hop++){ setBlock(40000,base,40000,"minecraft:oak_leaves"); for(const r of rel) run(1,()=>{bh.location={...bh.location,y:base+r}}); base+=1; }
  bh.isOnGround=true; run(3);
  expect(!logs.some(l=>l.includes("LeafHopper failed fly")), "bunny-hopping up leaves (the landing tick is skipped) isn't fly (rose 1.42)");
  // a real fly hack rising in the air is still caught
  const fh=makePlayer("AirClimber"); join(fh); fh.location={x:40010.5,y:64,z:40010.5}; run(45); fh.isOnGround=false;
  run(12,()=>{fh.location={...fh.location,y:fh.location.y+0.3}});
  expect(logs.some(l=>l.includes("AirClimber failed fly (rose")), "flying straight up is still caught");
  leave(bh); leave(fh);
}
// ── Anti-Bot (CAPTCHA, never spawned)
{
  const cfg2=await import("../scripts/config.js"); const ui=await import("@minecraft/server-ui");
  const atick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
  cfg2.LIVE.antiBot=true;
  // a bot connects and never spawns in
  world.afterEvents.playerJoin.fire({playerId:"bot-1",playerName:"TannerBot"}); run(90*20+60);
  expect(commands.some(c=>c.startsWith('kick "TannerBot"')) && staff.msgs.some(m=>m.includes("TannerBot") && m.includes("never spawned")), "Anti-Bot: connected but never spawned in for 90 seconds → kicked, staff told");
  // a real player loading in (spawns after 30 s) isn't kicked
  const sl=makePlayer("SlowPhone"); world.afterEvents.playerJoin.fire({playerId:sl.id,playerName:"SlowPhone"}); run(30*20);
  ui.responses.push((c)=>({formValues:["0000"]}));
  joinFresh(sl); await atick(45);
  const code=(sl.msgs.find(m=>m.includes("not a bot"))?.match(/§l(\d{4})/)||[])[1];
  expect(!!code && !commands.some(c=>c.startsWith('kick "SlowPhone"')), "a slow player spawns in after 30 s: not kicked, gets a 4-digit CAPTCHA");
  const be=world.beforeEvents.playerBreakBlock.fire({player:sl,block:{typeId:"minecraft:dirt",location:{x:1,y:63,z:1},getTags:()=>[]},dimension:sl.dimension,cancel:false});
  expect(be.cancel && sl.msgs.some(m=>m.includes("Wrong code")), "until solved they can't break blocks; a wrong code says so");
  ui.responses.push(()=>({formValues:[code]})); await atick(45);
  expect(sl.msgs.some(m=>m.includes("Thanks! Have fun")), "typing the right code lets them play");
  const be2=world.beforeEvents.playerBreakBlock.fire({player:sl,block:{typeId:"minecraft:dirt",location:{x:1,y:63,z:1},getTags:()=>[]},dimension:sl.dimension,cancel:false});
  leave(sl); const sl2=makePlayer("SlowPhone"); sl2.id=sl.id; joinFresh(sl2); run(3);
  expect(!sl2.msgs.some(m=>m.includes("not a bot")), "they only do the CAPTCHA once");
  // wrong 3 times → kicked
  const wr=makePlayer("WrongCode"); for(let i=0;i<3;i++) ui.responses.push(()=>({formValues:["1"]})); joinFresh(wr); await atick(200);
  expect(commands.some(c=>c.startsWith('kick "WrongCode"')), "3 wrong codes → kicked");
  // staff skip it
  const st2=makePlayer("StaffJoin"); st2.addTag(STAFF_TAG); joinFresh(st2); run(3);
  expect(!st2.msgs.some(m=>m.includes("not a bot")), "staff skip the CAPTCHA");
  if (BETA_MODE) {
    world.afterEvents.playerJoin.fire({playerId:"bot-2",playerName:"ChatBot"});
    const cb={id:"bot-2",name:"ChatBot",sendMessage(){},hasTag:()=>false,getTags:()=>[]};
    const ce=world.beforeEvents.chatSend.fire({sender:cb,message:"find all Xbox friends' worlds tpmultiplayer.space",cancel:false}); run(3);
    expect(ce.cancel && commands.some(c=>c.startsWith('kick "ChatBot"')) && staff.msgs.some(m=>m.includes("ChatBot") && m.includes("banned forever")), "beta: chatting without spawning in → message blocked, banned forever");
  }
  cfg2.LIVE.antiBot=false; run(41);
  for(const p of [sl2,wr,st2]) leave(p);
}
// ── NoFall
{
  const fall=(p,{hurt=false,from=75}={})=>{ const bx=Math.floor(p.location.x), bz=Math.floor(p.location.z); setBlock(bx,from-1,bz,"minecraft:stone"); p.location={x:p.location.x,y:from,z:p.location.z}; join(p); run(45); setBlock(bx,from-1,bz,"minecraft:air"); p.isOnGround=false; run(1);
    for(let y=from-1;y>=64;y--){ run(1,()=>{p.location={...p.location,y:Math.max(64,y)}; if(y===64){ p.isOnGround=true; if(hurt) world.afterEvents.entityHurt.fire({hurtEntity:p,damageSource:{cause:"fall"},damage:8}); }}); }
    run(15); };
  const nf=makePlayer("NoFaller"); nf.location={x:38000.5,y:64,z:38000.5}; fall(nf);
  expect(logs.some(l=>l.includes("NoFaller failed fly [BETA] (nofall: fell 11.0 blocks and took no damage)")) && nf.dmg?.some(d=>d.n===8 && d.cause==="fall"), "NoFall: an 11-block fall with no damage is flagged [BETA] and they get the damage they skipped");
  const lg=makePlayer("RealFaller"); lg.location={x:38010.5,y:64,z:38000.5}; fall(lg,{hurt:true});
  const sm=makePlayer("ShortFaller"); sm.location={x:38020.5,y:64,z:38000.5}; fall(sm,{from:70});
  setBlock(38030,63,38000,"minecraft:hay_block"); const hb=makePlayer("HayLander"); hb.location={x:38030.5,y:64,z:38000.5}; fall(hb);
  const ff=makePlayer("FeatherBoots"); ff.location={x:38040.5,y:64,z:38000.5};
  ff.equip={Feet:{typeId:"minecraft:diamond_boots",getComponent:(c)=>c==="minecraft:enchantable"?{getEnchantment:(e)=>e==="feather_falling"?{level:4}:undefined}:undefined}}; fall(ff,{from:73});
  expect(!logs.some(l=>/(RealFaller|ShortFaller|HayLander) failed/.test(l)), "a real fall (hurt), a short fall and landing on hay aren't NoFall");
  expect(ff.dmg?.length===1 && ff.dmg[0].n===3, "Feather Falling IV boots: the skipped damage is reduced like a real fall (9 blocks → 3)");
  for(const p of [nf,lg,sm,hb,ff]) leave(p);
}
// ── Chest stealer / chest aura (Rubedo Settings only)
{
  const cs=(x,id="minecraft:chest")=>({typeId:id,location:{x,y:64,z:30000},dimension:{id:"minecraft:overworld"}});
  const open=(p,b,extra={})=>world.beforeEvents.playerInteractWithBlock.fire({player:p,block:b,isFirstEvent:true,cancel:false,...extra});
  const lookAt=(p,b)=>{ const e=p.getHeadLocation(); const v={x:b.x+0.5-e.x,y:b.y+0.5-e.y,z:b.z+0.5-e.z}; const l=Math.hypot(v.x,v.y,v.z); p.view={x:v.x/l,y:v.y/l,z:v.z/l}; };
  const take=(p,n)=>{ for(let i=0;i<n;i++) world.afterEvents.playerInventoryItemChange.fire({player:p,itemStack:new ItemStack("minecraft:diamond",64),beforeItemStack:undefined,slot:i,inventoryType:"Inventory"}); };
  // legit: look at the chest, take 8 stacks a second
  const lp=makePlayer("LegitLooter"); join(lp); lp.location={x:30000.5,y:64,z:29998.5}; run(2);
  let b=cs(30000); lookAt(lp,b.location); let ev=open(lp,b);
  for(let i=0;i<3;i++){ take(lp,8); run(20); }
  expect(!ev.cancel && !logs.some(l=>l.includes("LegitLooter failed")), "chest stealer: opening a chest you look at and shift-clicking 8 stacks a second is fine");
  // stealer: 27 stacks at once
  const sp=makePlayer("Stealer"); join(sp); sp.location={x:30010.5,y:64,z:29998.5}; run(2);
  b=cs(30010); lookAt(sp,b.location); open(sp,b); take(sp,27); run(2);
  expect(logs.some(l=>l.includes("Stealer failed chestSteal [BETA] (chest stealer: took 16 item stacks in 1 second)")), "taking a whole chest in a moment is flagged");
  // picking items up off the ground doesn't count
  const pk=makePlayer("Picker"); join(pk); pk.location={x:30020.5,y:64,z:29998.5}; run(2);
  b=cs(30020); lookAt(pk,b.location); open(pk,b); world.afterEvents.entityItemPickup.fire({entity:pk,items:[]}); take(pk,30); run(2);
  expect(!logs.some(l=>l.includes("Picker failed")), "picking up items off the ground doesn't count");
  // aura: opening a chest behind you
  const au=makePlayer("ChestAura"); join(au); au.location={x:30030.5,y:64,z:29998.5}; au.view={x:0,y:0,z:-1}; run(2);
  ev=open(au,cs(30030)); run(1);
  expect(ev.cancel && logs.some(l=>l.includes("ChestAura failed chestSteal [BETA] (chest aura: opened a chest") && l.includes("away from where they look")), "chest aura: opening a chest behind you is cancelled and flagged");
  const tp=makePlayer("PhoneLooter"); tp.inputInfo={lastInputModeUsed:"Touch"}; join(tp); tp.location={x:30040.5,y:64,z:29998.5}; tp.view={x:0,y:0,z:-1}; run(2);
  ev=open(tp,cs(30040)); run(1);
  expect(!ev.cancel, "touch players aren't checked for looking");
  // aura: many containers in 1 second
  const mc=makePlayer("ManyChests"); join(mc); mc.location={x:30050.5,y:64,z:29998.5}; run(2);
  let cancels=0; for(let i=0;i<5;i++){ const c=cs(30048+i,"minecraft:barrel"); lookAt(mc,c.location); if(open(mc,c).cancel) cancels++; }
  run(1);
  expect(cancels>=1 && logs.some(l=>l.includes("ManyChests failed chestSteal [BETA] (chest aura: opened 4 containers in 1 second)")), "opening more than 3 containers in 1 second is cancelled and flagged");
  // staff never
  ev=open(staff,cs(30060)); expect(!ev.cancel, "staff are never checked");
  const { MODULES: M3 } = await import("../scripts/config.js");
  expect(M3.chestSteal.action==="kick" && M3.chestSteal.vl===10, "Chest Stealer kicks at 10 (in Rubedo Settings → Auto Mod)");
  for(const p of [lp,sp,pk,au,tp,mc]) leave(p);
}
// ── Long teleports (Click TP) and phase safety
{
  const cfg=await import("../scripts/config.js"); const { noteTeleport } = await import("../scripts/core/utils.js");
  // off by default: a jump over 64 blocks isn't flagged (command blocks); blink still is
  const off=makePlayer("LongOff"); join(off); off.location={x:30500.5,y:64,z:30500.5}; run(45); off.location={x:30700.5,y:64,z:30500.5}; run(3);
  expect(cfg.LIVE.catchLongTeleports===false && !logs.some(l=>l.includes("LongOff failed")), "Catch long teleports is off by default: a 200-block jump isn't flagged");
  { const { settingsOn } = await import("../scripts/core/nerd.js"); const g=settingsOn("general"), se=settingsOn("sensitivity");
    expect(g.some(x=>x.prop==="catchLongTeleports" && x.label.includes("[BETA]")) && g.some(x=>x.key==="general.nukerThroughWalls") && ["maxTickDistance","longTeleport","pearlRadius","staffTpRadius","spawnSeconds","captchaSeconds","tries"].every(pr=>se.some(x=>x.prop===pr)), "Nerd Settings: Catch long teleports and Nuker through walls (General), blink, long teleport, pearl, staff teleport and Anti-Bot numbers (Check sensitivity)"); }
  leave(off);
  cfg.LIVE.catchLongTeleports=true;
  const ct=makePlayer("ClickTP"); join(ct); ct.location={x:31000.5,y:64,z:31000.5}; run(45);
  ct.location={x:31110.5,y:64,z:31090.5}; run(2);
  expect(logs.some(l=>l.includes("ClickTP failed fly [BETA] (teleported 142 blocks in 1 tick)")) && ct.tp>0, "Click TP over 64 blocks: flagged as a long teleport [BETA] and pulled back");
  const sc=makePlayer("ShortTP"); join(sc); sc.location={x:31500.5,y:64,z:31500.5}; run(45); sc.location={x:31520.5,y:64,z:31500.5}; run(2);
  expect(logs.some(l=>l.includes("ShortTP failed fly (blink: moved 20.00 blocks in 1 tick)")), "a short Click TP (20 blocks) is blink (stable)");
  expect(!ct.msgs.some(m=>m.includes("rubedo:tp")) && !staff.msgs.some(m=>m.includes("rubedo:tp")), "no chat warning about command blocks");
  { const { MODULE_INFO } = await import("../scripts/gui/chestgui.js"); expect(MODULE_INFO.fly.tip.join(" ").includes("tag @p add rubedo:tp"), "the command block tip is in the Fly check's description"); }
  const rt=makePlayer("MenuTP"); join(rt); rt.location={x:32000.5,y:64,z:32000.5}; run(45);
  noteTeleport(rt); rt.location={x:32200.5,y:64,z:32000.5}; run(5);
  expect(!logs.some(l=>l.includes("MenuTP failed")), "Rubedo's own teleports (menu buttons, freeze, sky jail) aren't flagged");
  // ender pearls: followed until they land, however long (water, PvP)
  const throwPearl=(p,at)=>{ world.afterEvents.itemUse.fire({source:p,itemStack:new ItemStack("minecraft:ender_pearl")}); const e={id:"pearl-"+Math.random(),typeId:"minecraft:ender_pearl",location:{...at},dimension:p.dimension,isValid:true,getComponent:(c)=>c==="minecraft:projectile"?{owner:p}:undefined}; world.afterEvents.entitySpawn.fire({entity:e}); return e; };
  const pe=makePlayer("Pearler"); join(pe); pe.location={x:33000.5,y:64,z:33000.5}; run(45);
  const pl=throwPearl(pe,{x:33000.5,y:65.5,z:33000.5});
  run(300,()=>{ if(pl.location.x<33090) pl.location={...pl.location,x:pl.location.x+1}; });   // 15 seconds bobbing in water
  pl.isValid=false; pe.location={x:pl.location.x,y:64,z:33000.5}; run(5);
  expect(!logs.some(l=>l.includes("Pearler failed")), "an ender pearl that takes 15 seconds (water) isn't flagged when it lands");
  // a Click TP while a pearl is in the air (somewhere else) is caught
  const pe2=makePlayer("PearlFaker"); join(pe2); pe2.location={x:33500.5,y:64,z:33500.5}; run(45);
  const pl2=throwPearl(pe2,{x:33500.5,y:65.5,z:33500.5}); run(3); pe2.location={x:33700.5,y:64,z:33500.5}; run(3);
  expect(logs.some(l=>l.includes("PearlFaker failed fly [BETA] (teleported 200")), "a Click TP while their pearl is still in the air (somewhere else) is caught");
  pl2.isValid=false;
  // after a pearl, standing still, then a Click TP: the pearl isn't a lag allowance
  run(110); pe.location={x:33300.5,y:64,z:33000.5}; run(3);
  expect(logs.some(l=>l.includes("Pearler failed fly [BETA] (teleported 2")), "after a pearl, standing still, then a Click TP: still caught (the pearl isn't a lag allowance)");
  // a command block teleport: tag rubedo:tp first, then tp, even after lots of lag
  const cb=makePlayer("CmdBlockTP"); join(cb); cb.location={x:34000.5,y:64,z:34000.5}; run(45);
  cb.addTag("rubedo:tp"); cb.location={x:34500.5,y:64,z:34000.5}; run(5);
  expect(!logs.some(l=>l.includes("CmdBlockTP failed")) && !cb.hasTag("rubedo:tp"), "a teleport right after 'tag @p add rubedo:tp' isn't flagged, and the tag is removed on arrival");
  cb.addTag("rubedo:tp"); run(100); cb.location={x:34900.5,y:64,z:34000.5}; run(3);
  expect(!logs.some(l=>l.includes("CmdBlockTP failed")) && !cb.hasTag("rubedo:tp"), "a laggy server: the teleport 5 seconds after the tag still isn't flagged");
  // staff / an operator teleports a Member to themselves
  const tm=makePlayer("TpdMember"); join(tm); tm.location={x:34200.5,y:64,z:34200.5}; run(45);
  const sv2=staff.location; staff.location={x:34600.5,y:64,z:34600.5}; tm.location={x:34601.5,y:64,z:34600.5}; run(5);
  expect(!logs.some(l=>l.includes("TpdMember failed")), "a Member teleported next to a staff member (/tp <player> @s) isn't flagged");
  staff.location=sv2; leave(tm); leave(pe2);
  cfg.LIVE.catchLongTeleports=false;
  { const { settingsOn } = await import("../scripts/core/nerd.js");
    expect(!settingsOn("general").some(x=>x.prop==="allowLongTeleports") && !("allowLongTeleports" in cfg.LIVE), "the 'Allow long teleports' switch is gone"); }
  // a block placed right where a walking player is: being pushed out isn't phase
  const pb=makePlayer("PushedOut"); join(pb); pb.location={x:35000.5,y:64,z:35000.5}; run(45);
  setBlock(35000,64,35001,"minecraft:dirt"); pb.location={x:35000.5,y:64,z:35001.5};
  world.afterEvents.playerPlaceBlock.fire({player:bob,block:{typeId:"minecraft:dirt",location:{x:35000,y:64,z:35001},setType(){}},dimension:pb.dimension});
  run(8,()=>{pb.location={...pb.location,z:pb.location.z+0.1}});
  expect(!logs.some(l=>l.includes("PushedOut failed phase")), "a block placed where a walking player is: being pushed out isn't phase");
  for(const p of [ct,rt,pe,cb,pb]) leave(p);
}
// ── Beta labels
{
  const { isBetaFlag, betaNote } = await import("../scripts/config.js");
  const tick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
  expect(!isBetaFlag("phase","moving inside stone for 3 ticks") && isBetaFlag("chestSteal","chest stealer: x") && isBetaFlag("rubberBand","pulled back 10 times in 30s (movement hack?)") && !isBetaFlag("fly","elytra fly: hovering while gliding") && !isBetaFlag("vehicle","entity fly: x") && !isBetaFlag("combat","velocity: x") && !isBetaFlag("nuker","through walls: x") && !isBetaFlag("fastBreak","stone in 0.10s") && !isBetaFlag("jesus","walking on water") && isBetaFlag("place","scaffold: x") && !isBetaFlag("place","banned block") && !isBetaFlag("fly","rose 1.5 blocks") && !isBetaFlag("fly","blink: moved 20.00 blocks in 1 tick") && isBetaFlag("fly","teleported 100 blocks in 1 tick") && isBetaFlag("fly","nofall: fell 9.0 blocks"), "beta: whole checks (chest stealer, rubber-band) and beta parts (scaffold, long teleports, NoFall); proven checks (phase, jesus, vehicle, velocity, ghosthand, fast break, nuker through walls, elytra fly) and blink are stable");
  expect(logs.some(l=>l.includes("Speedy failed speed (")) && !logs.some(l=>l.includes("failed speed [BETA]")), "stable checks don't say [BETA]");
  expect(betaNote("rubberBand")[0].includes("[BETA]") && betaNote("place")[0].includes("Scaffold") && betaNote("reach").length===0 && betaNote("phase").length===0 && betaNote("speed")[0].includes("B-hop and V-hop"), "beta notes explain it may have bugs; stable checks have none");
  const { db_settings } = await import("../scripts/core/db.js");
  const { moduleCategories } = await import("../scripts/gui/chestgui.js");
  const cats=moduleCategories(); const CS=[20,21,22,23,24];
  const k=shown.length; responses.push({selection:24},{selection:CS[0]}); world.afterEvents.itemUse.fire({source:staff,itemStack:new ItemStack("rubedo:gui")}); await tick(7);
  const mv=shown[k+2]; const lab=(b)=>(b.text?.rawtext??[]).map(t=>t.text).join("");
  const SS=[10,11,12,13,14,15,16];
  const phaseBtn=mv?.buttons[SS[cats[0].modules.indexOf("phase")]], rbBtn=mv?.buttons[SS[cats[0].modules.indexOf("rubberBand")]];
  expect(phaseBtn && lab(phaseBtn).includes("Phase") && !lab(phaseBtn).includes("[BETA]") && !lab(phaseBtn).includes("may have"), "chest GUI: Phase is out of beta (no [BETA] note)");
  expect(rbBtn && lab(rbBtn).includes("Rubber-band §e[BETA]") && lab(rbBtn).includes("may have") && lab(rbBtn).includes("Alert only"), "chest GUI: Rubber-band says [BETA], that it may have bugs, and that it only alerts");
  const flyBtn=mv?.buttons[10];
  expect(flyBtn && !lab(flyBtn).includes("Fly §e[BETA]") && lab(flyBtn).includes("Long teleports and NoFall are new") && !lab(flyBtn).includes("ElytraFly are new") && lab(flyBtn).includes("tag @p add rubedo:tp"), "chest GUI: Fly isn't [BETA]; its long-teleport and NoFall parts and the command block tip are explained (ElytraFly is out of beta)");
}
// ── PvP false flags: respawn, hills, heads, lag, reach, grass
{
  const { entities } = await import("@minecraft/server");
  const failed=(n)=>logs.some(l=>l.includes(n+" failed"));
  // 1. dying and respawning far away
  const dd=makePlayer("Respawner"); join(dd); dd.location={x:37000.5,y:64,z:37000.5}; run(45);
  world.afterEvents.entityDie.fire({deadEntity:dd}); run(3); dd.location={x:37031.5,y:64,z:37000.5}; run(3);
  world.afterEvents.playerSpawn.fire({player:dd,initialSpawn:false}); run(45); dd.location={x:37031.5,y:64,z:37000.8}; run(5);
  expect(!failed("Respawner"), "respawning (moved 31 blocks after dying) isn't blink");
  // 2. hopping up a hill (the game misses the tick you landed)
  const x0=38000, z0=38000;
  for(let c=0;c<4;c++) for(let y=64;y<=64+c;y++) setBlock(x0,y,z0+c+1,"minecraft:stone");
  const hl=makePlayer("HillHopper"); join(hl); hl.location={x:x0+0.5,y:64,z:z0+0.5}; run(45);
  hl.isOnGround=false;
  for(let c=0;c<4;c++){ const base=64+c;
    for(let i=1;i<=6;i++){ hl.location={x:x0+0.5,y:base+i*0.21,z:z0+c+0.5+i*0.1}; run(1); }
    hl.location={x:x0+0.5,y:base+1.1,z:z0+c+1.3}; run(1); hl.location={x:x0+0.5,y:base+1,z:z0+c+1.5}; run(1); }
  hl.isOnGround=true; run(2);
  expect(!failed("HillHopper"), "hopping up a hill isn't fly (rose 2+ blocks)");
  // 3. standing on another player's head
  const hd=makePlayer("HeadStander"); join(hd); hd.location={x:39000.5,y:66,z:39000.5}; run(45);
  const under={id:"id-Under",typeId:"minecraft:player",location:{x:39000.5,y:64.2,z:39000.5}}; entities.push(under);
  run(30);
  expect(!failed("HeadStander"), "standing on another player's head isn't ground spoof");
  entities.splice(entities.indexOf(under),1);
  // 4. lag: walking, frozen for 10 ticks, then catching up
  const lg=makePlayer("LaggyWalker"); lg.location={x:40000.5,y:64,z:40000.5}; run(45);
  run(10,()=>{lg.location={...lg.location,z:lg.location.z+0.28}}); run(10); lg.location={...lg.location,z:lg.location.z+5.5}; run(1);
  run(10,()=>{lg.location={...lg.location,z:lg.location.z+0.28}});
  expect(!failed("LaggyWalker"), "lag: a player who froze while walking can catch up (no blink or speed)");
  const st=makePlayer("StillThenTP"); join(st); st.location={x:41000.5,y:64,z:41000.5}; run(65);
  st.location={...st.location,z:st.location.z+12}; run(1);
  expect(logs.some(l=>l.includes("StillThenTP failed fly (blink")), "…but standing still and then jumping 12 blocks is still blink");
  // 5. player reach
  const { COMBAT } = await import("../scripts/config.js");
  expect(COMBAT.maxEntityReach===4.5, "player hit reach is 4.5 blocks (4.0 blocked real hits in laggy PvP)");
  // 6. grass and flowers break instantly
  const gr=makePlayer("GrassSwinger"); join(gr); gr.location={x:42000.5,y:64,z:42000.5}; run(2);
  let canc=0; for(const id of ["short_grass","poppy","tall_grass","dandelion"]){ const ev=world.beforeEvents.playerBreakBlock.fire({player:gr,block:{typeId:"minecraft:"+id,location:{x:42001,y:64,z:42000},getTags:()=>[]},dimension:gr.dimension,cancel:false}); if(ev.cancel) canc++; }
  expect(canc===0 && !failed("GrassSwinger"), "breaking grass and flowers fast (swinging in a fight) isn't nuker");
  for(const p of [dd,hl,hd,lg,st,gr]) leave(p);
}
// ── Beta testing: "why you aren't checked"
{
  const cfg=await import("../scripts/config.js");
  const told=(p)=>p.msgs.filter(m=>m.includes("[Beta testing]") && m.includes("isn't checking you"));
  const zombie={id:"zb1",typeId:"minecraft:zombie",isValid:true,location:{x:0,y:64,z:0}};
  const hit=(p)=>{ zombie.location={x:p.location.x,y:p.location.y,z:p.location.z+6}; p.view={x:0,y:0,z:1}; world.beforeEvents.entityHurt.fire({hurtEntity:zombie,damageSource:{damagingEntity:p,cause:"entityAttack"},damage:4,cancel:false}); world.afterEvents.entityHitEntity.fire({damagingEntity:p,hitEntity:zombie}); };
  cfg.LIVE.alertsToEveryone=false; const k0=told(staff).length; hit(staff); run(2);
  expect(told(staff).length===k0, "Beta testing off: no 'why you aren't checked' messages");
  cfg.LIVE.alertsToEveryone=true; hit(staff); run(2);
  const m=told(staff).at(-1)??"";
  expect(m.includes("reach, combat") && m.includes("you're Staff") && m.includes("/function rubedo/deop"), "Beta testing on: staff hitting a mob from 6 blocks are told why they aren't checked (and how to test)");
  const k1=told(staff).length; hit(staff); run(2);
  expect(told(staff).length===k1, "…at most once a minute");
  const cr=makePlayer("CreativeTester"); cr.addTag("rubedo:wl:gm"); join(cr); cr.gm="Creative"; cr.location={x:43000.5,y:64,z:43000.5}; run(45);
  cr.isOnGround=false; run(3,()=>{cr.location={...cr.location,y:cr.location.y+0.5}});
  expect((told(cr).at(-1)??"").includes("fly, speed, phase") && told(cr).at(-1).includes("you're in creative"), "a creative player flying is told: you're in creative");
  const nm=makePlayer("NormalGuy"); join(nm); nm.location={x:44000.5,y:64,z:44000.5}; run(45); hit(nm); run(2);
  expect(told(nm).length===0, "players who ARE checked get no such message");
  cfg.LIVE.alertsToEveryone=false;
  for(const p of [cr,nm]) leave(p);
}
// ── CBE: enchantments on items that can't be enchanted
{
  const { illegalReason } = await import("../scripts/modules/cbe.js");
  const steak=new ItemStack("minecraft:cooked_beef"); steak.ench.push({type:{id:"sharpness",maxLevel:5},level:5});
  const wheat=new ItemStack("minecraft:wheat"); wheat.ench.push({type:{id:"protection",maxLevel:4},level:1});
  const sword=new ItemStack("minecraft:diamond_sword"); sword.ench.push({type:{id:"sharpness",maxLevel:5},level:5});
  const book=new ItemStack("minecraft:enchanted_book"); book.ench.push({type:{id:"sharpness",maxLevel:5},level:5});
  expect((illegalReason(steak)??"").includes("enchanted item that can't be enchanted: sharpness on cooked_beef") && !!illegalReason(wheat), "CBE: enchanted steak or wheat (can't normally be enchanted) is removed");
  expect(!illegalReason(sword) && !illegalReason(book) && !illegalReason(new ItemStack("minecraft:cooked_beef")), "…a normal enchanted sword, an enchanted book and plain steak are fine");
}
// ── v2.16.0: Rubber-band [BETA], and false flags fixed (NoFall, lag, happy ghasts, rides, Velocity, scaffolding, chests)
{
  const failed=(n)=>logs.some(l=>l.includes(n+" failed"));
  const { MODULES: M5, BETA_CHECKS: BC5 } = await import("../scripts/config.js");
  const { saveNerd, settingsOn } = await import("../scripts/core/nerd.js");
  const { entities } = await import("@minecraft/server");
  // Rubber-band: walking, then pulled back to where they were a moment ago, again and again
  const band=(p,times)=>{ for(let k=0;k<times;k++){ const from=p.location.z; run(8,()=>{p.location={...p.location,z:p.location.z+0.28}}); p.location={...p.location,z:from+0.56}; run(1); } };
  const rb=makePlayer("RubberBander"); join(rb); rb.location={x:48000.5,y:64,z:48000.5}; run(45);
  band(rb,9);
  expect(!failed("RubberBander"), "Rubber-band: 9 pull-backs aren't flagged, and being pulled back isn't blink, speed or phase");
  band(rb,1);
  expect(logs.some(l=>l.includes("RubberBander failed rubberBand [BETA] (pulled back 10 times in 30s (movement hack?))")) && !kicked("RubberBander") && !rb.tp, "Rubber-band [BETA]: pulled back 10 times in 30 seconds is flagged (alert only: no kick, not put back)");
  expect(M5.rubberBand.action==="none" && BC5.rubberBand===true && !logs.some(l=>l.includes("RubberBander failed") && !l.includes("rubberBand")), "…it's alert only by default and [BETA], and nothing else flagged them");
  const zb={id:"z-rb",typeId:"minecraft:zombie",isValid:true,location:{x:48100.5,y:64,z:48099}};
  const kn=makePlayer("KnockedAround"); join(kn); kn.location={x:48100.5,y:64,z:48100.5}; run(45);
  for(let k=0;k<12;k++){ world.afterEvents.entityHurt.fire({hurtEntity:kn,damageSource:{cause:"entityAttack",damagingEntity:zb},damage:1}); band(kn,1); }
  expect(!failed("KnockedAround"), "Rubber-band: thrown back by hits doesn't count");
  saveNerd({"rubberBand.count":3});
  const rb3=makePlayer("RubberBand3"); join(rb3); rb3.location={x:48200.5,y:64,z:48200.5}; run(45); band(rb3,3);
  saveNerd({"rubberBand.count":10});
  expect(logs.some(l=>l.includes("RubberBand3 failed rubberBand [BETA] (pulled back 3 times in 30s")) && ["rubberBand.distance","rubberBand.count","rubberBand.seconds"].every(k=>settingsOn("sensitivity").some(x=>x.key===k)), "Nerd Settings → Check sensitivity: rubber-band distance, count and seconds");
  for(const p of [rb,kn,rb3]) leave(p);

  // NoFall: falls that aren't NoFall
  const pillar=(p,x,z,top)=>{ setBlock(x,top-1,z,"minecraft:stone"); p.location={x:x+0.5,y:top,z:z+0.5}; join(p); run(45); setBlock(x,top-1,z,"minecraft:air"); p.isOnGround=false; };
  const fallBy=(p,n)=>run(n,()=>{p.location={...p.location,y:p.location.y-1}});
  const fallTo=(p,to,f)=>{ while(p.location.y>to){ run(1,()=>{p.location={...p.location,y:Math.max(to,p.location.y-1)}; f?.(p.location.y); if(p.location.y===to) p.isOnGround=true;}); } run(15); };
  const tm=makePlayer("TpMidFall"); pillar(tm,48300,48300,100); fallBy(tm,10);
  tm.addTag("rubedo:tp"); tm.location={x:48600.5,y:64,z:48300.5}; tm.isOnGround=true; run(20);
  expect(!failed("TpMidFall") && !tm.dmg, "NoFall: teleported down while falling (command block, /tp) isn't a fall");
  const dm=makePlayer("DiedMidFall"); pillar(dm,48310,48300,100); fallBy(dm,5);
  world.afterEvents.entityDie.fire({deadEntity:dm}); run(5);
  dm.location={x:48610.5,y:64,z:48300.5}; dm.isOnGround=true; world.afterEvents.playerSpawn.fire({player:dm,initialSpawn:false}); run(60);
  expect(!failed("DiedMidFall") && !dm.dmg, "NoFall: killed in mid-air and respawned isn't a fall (no flag, not killed again)");
  world.gameRules={fallDamage:false};
  const gr=makePlayer("NoFallRule"); pillar(gr,48320,48300,75); fallTo(gr,64);
  delete world.gameRules;
  expect(!failed("NoFallRule") && !gr.dmg, "NoFall: with /gamerule falldamage false, falls don't hurt and aren't flagged");
  const ms=makePlayer("MaceSmasher"); ms.equip={Mainhand:{typeId:"minecraft:mace"}}; pillar(ms,48330,48300,80); ms.view={x:0,y:-1,z:0};
  fallTo(ms,64,(y)=>{ if(y===66) world.afterEvents.entityHitEntity.fire({damagingEntity:ms,hitEntity:{id:"z-mace",typeId:"minecraft:zombie",isValid:true,location:{x:48330.5,y:64,z:48300.5},dimension:ms.dimension}}); });
  expect(!logs.some(l=>l.includes("MaceSmasher failed fly")) && !ms.dmg, "NoFall: a mace smash attack (the hit takes the fall damage away) isn't NoFall");
  setBlock(48340,63,48300,"minecraft:bedrock"); const br=makePlayer("BedrockLander"); pillar(br,48340,48300,75); fallTo(br,64);
  setBlock(48350,63,48300,"minecraft:red_bed"); const bd=makePlayer("BedLander"); pillar(bd,48350,48300,75); fallTo(bd,64);
  expect(logs.some(l=>l.includes("BedrockLander failed fly [BETA] (nofall: fell")) && !failed("BedLander"), "NoFall: landing on a bed is soft, landing on bedrock isn't");
  setBlock(48360,70,48300,"minecraft:web"); const cw=makePlayer("WebFaller"); pillar(cw,48360,48300,80); fallTo(cw,64);
  const sk={id:"sk-fall",typeId:"minecraft:skeleton",isValid:true,location:{x:48370.5,y:70,z:48295}};
  const kf=makePlayer("HitWhileFalling"); pillar(kf,48370,48300,80);
  fallTo(kf,64,(y)=>{ if(y===70) world.afterEvents.entityHurt.fire({hurtEntity:kf,damageSource:{cause:"entityAttack",damagingEntity:sk},damage:2}); });
  expect(!failed("WebFaller") && !logs.some(l=>l.includes("HitWhileFalling failed fly")), "NoFall: a cobweb on the way down starts the fall over, and so does being knocked back");
  for(const p of [tm,dm,gr,ms,br,bd,cw,kf]) leave(p);

  // Lag: frozen in the middle of a jump
  const fj=makePlayer("FrozenJumper"); join(fj); fj.location={x:48400.5,y:64,z:48400.5}; run(45);
  fj.isOnGround=false; run(3,()=>{fj.location={...fj.location,y:fj.location.y+0.4}}); run(30);
  run(2,()=>{fj.location={...fj.location,y:fj.location.y-0.4}}); fj.location={...fj.location,y:64}; fj.isOnGround=true; run(5);
  expect(!failed("FrozenJumper"), "lag: a game that freezes for 1.5 seconds in the middle of a jump isn't hovering");
  const af=makePlayer("AirFreezer"); join(af); af.location={x:48410.5,y:64,z:48400.5}; run(45);
  af.isOnGround=false; run(3,()=>{af.location={...af.location,y:af.location.y+0.4}}); run(70);
  expect(logs.some(l=>l.includes("AirFreezer failed fly (hovering without moving for")), "…but staying still in mid-air for over 3 seconds is still fly");
  leave(fj); leave(af);

  // Happy ghast: standing on its back while it flies up, stops and comes down
  const gh={id:"ghast-1",typeId:"minecraft:happy_ghast",location:{x:48500.5,y:100,z:48500.5},isValid:true}; entities.push(gh);
  const gs=makePlayer("GhastStander"); join(gs); gs.location={x:48501.2,y:104,z:48500.5}; run(45);
  const lift=(n,dy)=>run(n,()=>{gh.location={...gh.location,y:gh.location.y+dy}; gs.location={...gs.location,y:gs.location.y+dy}});
  lift(40,0.1); gs.isOnGround=false; lift(20,0.1); gs.isOnGround=true; lift(30,0); lift(100,-0.3);
  for(let x=48503;x<=48507;x++) for(let z=48499;z<=48501;z++) setBlock(x,Math.round(gs.location.y)-1,z,"minecraft:stone");
  gs.location={...gs.location,y:Math.round(gs.location.y)}; run(10,()=>{gs.location={...gs.location,x:gs.location.x+0.4}}); run(20);
  expect(!failed("GhastStander"), "happy ghast: standing on its back (going up, stopping, coming down, stepping off) isn't ground spoof, fly or NoFall");
  entities.splice(entities.indexOf(gh),1); leave(gs);

  // Rides: flying a happy ghast, passengers, horses on ice
  const ride=(name,typeId,loc)=>{const p=makePlayer(name); join(p); p.location={...loc,y:loc.y+0.6};
    const v={id:"v-"+name,typeId,location:{...loc},dimension:p.dimension,isValid:true,tp:0,riders:[p],teleport(l){this.location={...l};this.tp++},getComponent(c){return c==="minecraft:rideable"?{getRiders:()=>this.riders}:undefined}};
    const orig=p.getComponent.bind(p); p.getComponent=(c)=>c==="minecraft:riding"?{entityRidingOn:v}:orig(c); run(15); return [p,v]};
  const mv=(p,v,dx,dy=0)=>{v.location={...v.location,x:v.location.x+dx,y:v.location.y+dy}; p.location={...v.location,y:v.location.y+0.6}};
  const [gp,hg]=ride("GhastPilot","minecraft:happy_ghast",{x:48700.5,y:80,z:48700.5}); run(60,()=>mv(gp,hg,0.2,0.15));
  expect(!failed("GhastPilot") && !hg.tp, "Vehicle: flying a happy ghast isn't EntityFly");
  const [dr,bt]=ride("BoatDriver","minecraft:oak_boat",{x:48800.5,y:64,z:48800.5});
  const ps=makePlayer("BoatPassenger"); join(ps); const pso=ps.getComponent.bind(ps); ps.getComponent=(c)=>c==="minecraft:riding"?{entityRidingOn:bt}:pso(c); bt.riders=[dr,ps]; run(15);
  run(20,()=>{mv(dr,bt,6); ps.location={...bt.location,y:bt.location.y+0.6}});
  expect(logs.some(l=>l.includes("BoatDriver failed vehicle (entity speed")) && !failed("BoatPassenger"), "Vehicle: only the one steering is flagged, not passengers");
  for(let x=48900;x<=48960;x++) setBlock(x,63,48900,"minecraft:packed_ice");
  const [hi,hh]=ride("IceHorse","minecraft:horse",{x:48900.5,y:64,z:48900.5}); run(40,()=>mv(hi,hh,1.4));
  expect(!failed("IceHorse"), "Vehicle: a horse galloping on ice (much faster than on grass) isn't EntitySpeed");
  for(const p of [gp,dr,ps,hi]) leave(p);

  // Velocity: lag (no movement, then it all arrives at once) isn't anti-knockback
  const atk2={id:"atk-lag",typeId:"minecraft:zombie",isValid:true,location:{x:0,y:64,z:0}};
  const lk=turning(makePlayer("LaggyFighter")); join(lk); lk.location={x:49000.5,y:64,z:49000.5}; run(45);
  for(let i=0;i<4;i++){ atk2.location={x:lk.location.x,y:64,z:lk.location.z-1.5}; world.afterEvents.entityHurt.fire({hurtEntity:lk,damageSource:{damagingEntity:atk2,cause:"entityAttack"},damage:4}); run(10); lk.location={...lk.location,z:lk.location.z+1.2}; run(16); }
  expect(!failed("LaggyFighter"), "Velocity: lag (no movement, then a catch-up jump) isn't anti-knockback");
  leave(lk);

  // Scaffolding towers: the new one goes on top, wherever they look
  const sf=makePlayer("ScaffoldTower"); join(sf); sf.location={x:49100.5,y:64,z:49100.5}; sf.view={x:0,y:0,z:1}; run(2);
  for(let i=0;i<8;i++){ setBlock(49100,63+i,49100,"minecraft:scaffolding"); const b={typeId:"minecraft:scaffolding",location:{x:49100,y:63+i,z:49100},setType(t){this.typeId=t}}; world.afterEvents.playerPlaceBlock.fire({player:sf,block:b,dimension:sf.dimension}); sf.location={...sf.location,y:sf.location.y+1}; run(3); }
  expect(!logs.some(l=>l.includes("ScaffoldTower failed place")), "Scaffold: towering up fast with scaffolding (not looking at it) isn't flagged");
  leave(sf);

  // Chest Stealer with a chest the script can read
  const dimO=world.getDimension("minecraft:overworld"); const origGB=dimO.getBlock; const slots=new Array(27).fill(undefined);
  dimO.getBlock=(l)=>l.x===49200&&l.y===64&&l.z===49200?{typeId:"minecraft:chest",location:{x:49200,y:64,z:49200},isAir:false,isLiquid:false,getComponent:(c)=>c==="minecraft:inventory"?{container:{size:27,getItem:(i)=>slots[i]}}:undefined}:origGB(l);
  const chest={typeId:"minecraft:chest",location:{x:49200,y:64,z:49200},dimension:{id:"minecraft:overworld"}};
  const opener=(name)=>{ const p=makePlayer(name); join(p); p.location={x:49200.5,y:64,z:49198.5}; run(2); const e=p.getHeadLocation(); const v={x:49200.5-e.x,y:64.5-e.y,z:49200.5-e.z}; const l=Math.hypot(v.x,v.y,v.z); p.view={x:v.x/l,y:v.y/l,z:v.z/l};
    world.beforeEvents.playerInteractWithBlock.fire({player:p,block:chest,isFirstEvent:true,cancel:false}); run(1); return p; };
  const gain=(p,id,slot)=>world.afterEvents.playerInventoryItemChange.fire({player:p,itemStack:new ItemStack(id,64),beforeItemStack:undefined,slot,inventoryType:"Inventory"});
  for(let i=0;i<27;i++) slots[i]=new ItemStack("minecraft:oak_log",64);
  const cf=opener("Crafter"); for(let i=0;i<20;i++) gain(cf,"minecraft:oak_planks",i); run(2);
  expect(!failed("Crafter"), "Chest Stealer: crafting next to an open chest (it doesn't lose anything) isn't stealing");
  for(let i=0;i<27;i++) slots[i]=new ItemStack("minecraft:diamond",64);
  const sl=opener("SplitLooter"); for(let i=0;i<10;i++){ slots[i]=undefined; gain(sl,"minecraft:diamond",i); gain(sl,"minecraft:diamond",20+i); } run(2);
  expect(!failed("SplitLooter"), "Chest Stealer: a stack landing in two inventory slots counts once (10 stacks, not 20)");
  for(let i=0;i<27;i++) slots[i]=new ItemStack("minecraft:diamond",64);
  const wc=opener("WholeChest"); slots.fill(undefined); for(let i=0;i<27;i++) gain(wc,"minecraft:diamond",i); run(2);
  expect(logs.some(l=>l.includes("WholeChest failed chestSteal [BETA] (chest stealer: took 27 item stacks in 1 second)")), "Chest Stealer: a whole chest taken in one tick is still caught (every slot it lost counts)");
  dimO.getBlock=origGB;
  for(const p of [cf,sl,wc]) leave(p);
}
// ── B-hop and V-hop [BETA] (part of Speed)
{
  const failed=(n)=>logs.some(l=>l.includes(n+" failed"));
  const { saveNerd } = await import("../scripts/core/nerd.js");
  // a real sprint-jump: jump boost, then 91% speed each tick (+ a little steering), gravity on the way up and down
  const realJump=(p,dir=1)=>{ let v=0.45, dy=0.42, y=64; p.isOnGround=false;
    for(let t=0;t<12;t++){ y+=dy; const land=y<=64; if(land) y=64; p.location={...p.location,x:p.location.x+v*dir,y}; if(land) p.isOnGround=true; system.step(); if(land) break; v=v*0.91+0.02; dy=(dy-0.08)*0.98; }
    p.isOnGround=true; run(1,()=>{p.location={...p.location,x:p.location.x+0.28*dir}}); };
  const lh=makePlayer("LegitHopper"); join(lh); lh.location={x:50000.5,y:64,z:50000.5}; run(45);
  for(let i=0;i<8;i++) realJump(lh);
  expect(!failed("LegitHopper"), "B-hop: real sprint-jumping (bunny hopping) isn't flagged");
  // B-hop hack: keeps 0.5 blocks a tick in the air, no slowdown
  const hackJump=(p,f)=>{ let dy=0.42, y=64; p.isOnGround=false;
    for(let t=0;t<12;t++){ y+=dy; const land=y<=64; if(land) y=64; p.location={...p.location,...f(t),y}; if(land) p.isOnGround=true; system.step(); if(land) break; dy=(dy-0.08)*0.98; }
    p.isOnGround=true; run(1); };
  const bh=makePlayer("BHopper"); join(bh); bh.location={x:50100.5,y:64,z:50100.5}; run(45);
  for(let i=0;i<4;i++) hackJump(bh,()=>({x:bh.location.x+0.5}));
  expect(logs.some(l=>l.includes("BHopper failed speed [BETA] (bhop: no air slowdown in 3 jumps")) && bh.tp>0, "B-hop [BETA]: keeping full speed in the air jump after jump is flagged and set back");
  // circle B-hop: turning 20° every tick in the air at full speed
  const ch=makePlayer("CircleHopper"); join(ch); ch.location={x:50200.5,y:64,z:50200.5}; run(45); let ang=0;
  for(let i=0;i<4;i++) hackJump(ch,()=>{ ang+=0.35; return {x:ch.location.x+0.35*Math.cos(ang),z:ch.location.z+0.35*Math.sin(ang)}; });
  expect(logs.some(l=>l.includes("CircleHopper failed speed [BETA] (bhop:")), "B-hop [BETA]: hopping in circles with no slowdown is flagged");
  // V-hop: up, then straight back down
  const vhop=(p)=>{ p.isOnGround=false; run(1,()=>{p.location={...p.location,y:64.42,x:p.location.x+0.2}}); run(1,()=>{p.location={...p.location,y:64,x:p.location.x+0.2}; p.isOnGround=true}); run(3,()=>{p.location={...p.location,x:p.location.x+0.2}}); };
  const vh=makePlayer("VHopper"); join(vh); vh.location={x:50300.5,y:64,z:50300.5}; run(45);
  for(let i=0;i<3;i++) vhop(vh);
  expect(logs.some(l=>l.includes("VHopper failed speed [BETA] (vhop: went up and straight back down 3 times in 5s)")), "V-hop [BETA]: going up and straight back down 3 times in 5 seconds is flagged");
  // a ceiling right over your head stops a jump short: fine
  for(let x=50400;x<=50420;x++) for(let z=50399;z<=50401;z++) setBlock(x,66,z,"minecraft:stone");
  const hh=makePlayer("HeadHitter"); join(hh); hh.location={x:50400.5,y:64,z:50400.5}; run(45);
  for(let i=0;i<4;i++) vhop(hh);
  expect(!failed("HeadHitter"), "V-hop: a jump stopped by a ceiling right over your head isn't flagged");
  // switched off in Nerd Settings → General
  saveNerd({"general.hopChecks":false});
  const off=makePlayer("HopOff"); join(off); off.location={x:50500.5,y:64,z:50500.5}; run(45);
  for(let i=0;i<4;i++) hackJump(off,()=>({x:off.location.x+0.4}));
  for(let i=0;i<3;i++) vhop(off);
  saveNerd({"general.hopChecks":true});
  expect(!failed("HopOff"), "B-hop and V-hop can be turned off (Nerd Settings → General)");
  for(const p of [lh,bh,ch,vh,hh,off]) leave(p);
}
// ── Owner tag on join: "handed over" only when someone else is Owner
{
  const { db_settings } = await import("../scripts/core/db.js");
  const { OWNER_TAG, CO_OWNER_TAG } = await import("../scripts/config.js");
  const saved=db_settings.get("roles.owner");
  const tick=async(n=1)=>{for(let i=0;i<n;i++){system.step(); await new Promise(r=>setImmediate(r));}};
  db_settings.set("roles.owner", undefined);
  const fresh=makePlayer("OldOwner"); fresh.addTag(OWNER_TAG); joinFresh(fresh); await tick(2);
  expect(fresh.hasTag(OWNER_TAG) && !fresh.hasTag(CO_OWNER_TAG) && !fresh.msgs.some(m=>m.includes("handed over")), "nobody is Owner (new Rubedo data): an Owner tag isn't 'handed over' to Co-Owner");
  db_settings.set("roles.owner", {id:"someone-else",name:"NewOwner"});
  const stray=makePlayer("StrayOwner"); stray.addTag(OWNER_TAG); joinFresh(stray); await tick(2);
  expect(!stray.hasTag(OWNER_TAG) && stray.hasTag(CO_OWNER_TAG) && stray.msgs.some(m=>m.includes("handed over")), "someone else is Owner: a stray Owner tag becomes Co-Owner and they're told");
  db_settings.set("roles.owner", saved);
  leave(fresh); leave(stray);
}
// ── Command block jail: teleported to the same spot every tick (with the rubedo:tp tag)
{
  const failed=(n)=>logs.some(l=>l.includes(n+" failed"));
  const jl=makePlayer("Jailed"); join(jl); jl.location={x:51000.5,y:64,z:51000.5}; run(45);
  jl.addTag("rubedo:tp"); jl.location={x:0.5,y:400,z:0.5}; jl.isOnGround=false; run(1);
  run(200,()=>{ jl.addTag("rubedo:tp"); jl.location={x:0.5,y:400,z:0.5}; });
  expect(!failed("Jailed"), "a command block holding a player in the air (tp every tick, after tag @p add rubedo:tp) isn't hovering");
  jl.location={x:51000.5,y:64,z:51000.5}; jl.addTag("rubedo:tp"); jl.isOnGround=true; run(3); run(5,()=>{jl.location={...jl.location,z:jl.location.z+0.2}});
  expect(!jl.hasTag("rubedo:tp") && !failed("Jailed"), "…let out: the tag goes once they're back on the ground");
  jl.isOnGround=false; run(3,()=>{jl.location={...jl.location,y:jl.location.y+0.4}}); run(70);
  expect(logs.some(l=>l.includes("Jailed failed fly (hovering without moving")), "…and hovering without the tag is caught again");
  leave(jl);
}
// ── Server freeze: a 2 second tick, players' movement arrives all at once
{
  const failed=(n)=>logs.some(l=>l.includes(n+" failed"));
  const fr=makePlayer("FrozenServer"); join(fr); fr.location={x:52000.5,y:64,z:52000.5}; fr.isOnGround=true; run(45);
  run(10,()=>{fr.location={...fr.location,x:fr.location.x+0.2}});
  const realNow=Date.now; const skew=2000; Date.now=()=>realNow()+skew;
  fr.location={...fr.location,x:fr.location.x+28}; run(1);
  run(10,()=>{fr.location={...fr.location,x:fr.location.x+0.2}});
  expect(!failed("FrozenServer"), "a server freeze (one 2 s tick): 28 blocks of catch-up isn't blink or speed");
  run(10); fr.location={...fr.location,x:fr.location.x+25}; run(2);
  expect(logs.some(l=>l.includes("FrozenServer failed fly (blink")), "…and blink is caught again once the server runs normally");
  Date.now=realNow; leave(fr);
}
// ── Lunge spear: each jab throws the player forward
{ const { ItemStack: IS, world: W2 } = await import("@minecraft/server");
  const failed=(n)=>logs.some(l=>l.includes(n+" failed speed"));
  const lg=makePlayer("Lunger"); join(lg); lg.location={x:53000.5,y:64,z:53000.5}; lg.isOnGround=true; run(45);
  const spear=new IS("minecraft:iron_spear"); spear.ench=[{type:{id:"lunge",maxLevel:3},level:3}];
  for(let j=0;j<3;j++){ W2.afterEvents.playerSwingStart.fire({player:lg,heldItemStack:spear,swingSource:"Attack"}); run(8,()=>{lg.location={...lg.location,x:lg.location.x+1.0}}); run(4); }
  expect(!failed("Lunger"), "a jab with a Lunge spear throws them forward: not speed");
  const plain=makePlayer("PlainSpear"); join(plain); plain.location={x:53500.5,y:64,z:53500.5}; plain.isOnGround=true; run(45);
  for(let j=0;j<3;j++){ W2.afterEvents.playerSwingStart.fire({player:plain,heldItemStack:new IS("minecraft:iron_spear"),swingSource:"Attack"}); run(8,()=>{plain.location={...plain.location,x:plain.location.x+1.0}}); run(4); }
  expect(failed("PlainSpear"), "…a spear without Lunge doesn't excuse speed");
  run(40); W2.afterEvents.playerSwingStart.fire({player:lg,heldItemStack:spear,swingSource:"Attack"}); run(40);
  run(20,()=>{lg.location={...lg.location,x:lg.location.x+1.0}});
  expect(failed("Lunger"), "…and it only lasts 1.5 s after the jab");
  leave(lg); leave(plain); }
// ── False-flag audit: things real players do that looked like cheats
{
  const failed=(n)=>logs.some(l=>l.includes(n+" failed"));
  const { ItemStack: IS, world: W3 } = await import("@minecraft/server");
  const cfgA=await import("../scripts/config.js");
  // Sprint-jumping in a 2-high tunnel: every jump hits the ceiling, so you jump 3x as often (about 0.49 blocks a tick)
  for(let x=60000;x<=60080;x++) for(let z=59999;z<=60001;z++) setBlock(x,66,z,"minecraft:stone");
  const tunnel=(p)=>{ let u=0; for(let c=0;c<16;c++){ const m0=u+0.33; p.isOnGround=false; run(1,()=>{p.location={...p.location,x:p.location.x+m0,y:64.2}});
    const m1=m0*0.546+0.026; run(1,()=>{p.location={...p.location,x:p.location.x+m1,y:64.12}});
    const m2=m1*0.91+0.026; run(1,()=>{p.location={...p.location,x:p.location.x+m2,y:64}; p.isOnGround=true}); u=m2*0.91; } };
  const tj=makePlayer("TunnelJumper"); join(tj); tj.location={x:60000.5,y:64,z:60000.5}; run(45); tunnel(tj);
  expect(!failed("TunnelJumper"), "Speed: sprint-jumping in a 2-high tunnel (faster than normal) isn't flagged");
  const oj=makePlayer("OpenJumper"); join(oj); oj.location={x:60200.5,y:64,z:60200.5}; run(45); tunnel(oj);
  expect(logs.some(l=>l.includes("OpenJumper failed speed")), "…the same speed with no ceiling is still flagged");
  // Soul Speed III on soul sand
  for(let x=60300;x<=60360;x++) setBlock(x,63,60300,"minecraft:soul_sand");
  const boots=new IS("minecraft:netherite_boots"); boots.ench=[{type:{id:"soul_speed",maxLevel:3},level:3}];
  const ss=makePlayer("SoulRunner"); ss.equip={Feet:boots}; join(ss); ss.location={x:60300.5,y:64,z:60300.5}; run(45);
  run(40,()=>{ss.location={...ss.location,x:ss.location.x+0.55}});
  expect(!failed("SoulRunner"), "Speed: Soul Speed boots on soul sand aren't speed");
  const sn=makePlayer("SoulNoBoots"); join(sn); sn.location={x:60300.5,y:64,z:60300.5}; run(45);
  run(40,()=>{sn.location={...sn.location,x:sn.location.x+0.55}});
  expect(logs.some(l=>l.includes("SoulNoBoots failed speed")), "…without the boots it's still speed");
  leave(ss); leave(sn);
  // Dolphin's Grace: swimming fast, then leaping out of the water (the speed carries on in the air)
  const dg=makePlayer("DolphinLeap"); join(dg); dg.location={x:60400.5,y:64,z:60400.5}; run(45);
  dg.isInWater=true; dg.isSwimming=true; run(10,()=>{dg.location={...dg.location,x:dg.location.x+0.9}});
  dg.isInWater=false; dg.isSwimming=false; dg.isOnGround=false; let dv=0.9, dyv=0.3;
  run(14,()=>{ dv*=0.91; dyv=(dyv-0.08)*0.98; dg.location={...dg.location,x:dg.location.x+dv,y:Math.max(64,dg.location.y+dyv)}; });
  dg.isOnGround=true; run(5);
  expect(!failed("DolphinLeap"), "Speed: leaping out of the water after swimming fast isn't speed");
  // Standing on a boat being pushed fast (not riding it)
  const boat=W3.getDimension("overworld").spawnEntity("minecraft:boat",{x:60500.5,y:64,z:60500.5});
  const bs=makePlayer("BoatSurfer"); join(bs); bs.location={x:60500.5,y:64.6,z:60500.5}; run(45);
  run(30,()=>{ boat.location={...boat.location,x:boat.location.x+1}; bs.location={...bs.location,x:bs.location.x+1}; });
  expect(!failed("BoatSurfer"), "Speed: standing on top of a moving boat isn't speed");
  boat.remove();
  // Jump Boost VI: jumps over 6 blocks high
  const jump=(p,v0)=>{ let v=v0, y=64; p.isOnGround=false; for(let i=0;i<200;i++){ y+=v; v=(v-0.08)*0.98; if(y<=64){ y=64; p.location={...p.location,y}; p.isOnGround=true; system.step(); break; } p.location={...p.location,y,x:p.location.x+0.1}; system.step(); } run(3); };
  const jb=makePlayer("HighJumper"); jb.effects.jump_boost={amplifier:5,duration:99999}; join(jb); jb.location={x:60600.5,y:64,z:60600.5}; run(45); jump(jb,1.02);
  expect(!failed("HighJumper"), "Fly: Jump Boost VI (a 6-block jump) isn't flying");
  const jf=makePlayer("BoostFaker"); jf.effects.jump_boost={amplifier:5,duration:99999}; join(jf); jf.location={x:60700.5,y:64,z:60700.5}; run(45); jump(jf,1.3);
  expect(logs.some(l=>l.includes("BoostFaker failed fly (rose")), "…jumping far higher than Jump Boost VI allows is still flying");
  // A bubble column throws you out of the top
  for(let y=64;y<=70;y++) setBlock(60800,y,60800,"minecraft:bubble_column");
  const bc=makePlayer("BubbleRider"); join(bc); bc.location={x:60800.5,y:64,z:60800.5}; run(45);
  bc.isInWater=true; bc.isOnGround=false; run(10,()=>{bc.location={...bc.location,y:bc.location.y+0.6}});
  bc.isInWater=false; let bv=0.8; run(30,()=>{ bc.location={...bc.location,y:Math.max(71,bc.location.y+bv)}; bv=(bv-0.08)*0.98; });
  bc.isOnGround=true; run(5);
  expect(!failed("BubbleRider"), "Fly: popping out of the top of a bubble column (thrown up a few blocks) isn't flying");
  // Mace with Wind Burst: a smash throws the attacker high up
  const mace=new IS("minecraft:mace"); mace.ench=[{type:{id:"wind_burst",maxLevel:3},level:3}];
  const mw=makePlayer("WindBurst"); mw.equip={Mainhand:mace}; join(mw); mw.location={x:60900.5,y:64,z:60900.5}; run(45);
  const zm={id:"zm-wb",typeId:"minecraft:zombie",isValid:true,location:{x:60900.5,y:64,z:60901.5},dimension:mw.dimension};
  W3.afterEvents.entityHitEntity.fire({damagingEntity:mw,hitEntity:zm}); jump(mw,1.0);
  expect(!failed("WindBurst"), "Fly: a mace with Wind Burst throwing you up after a smash isn't flying");
  // A snowball pushes you (no damage)
  const sb=makePlayer("Snowballed"); join(sb); sb.location={x:61000.5,y:64,z:61000.5}; run(45);
  W3.afterEvents.projectileHitEntity.fire({projectile:{typeId:"minecraft:snowball"},dimension:sb.dimension,location:sb.location,getEntityHit:()=>({entity:sb})});
  jump(sb,0.65);
  expect(!failed("Snowballed"), "Fly: being knocked up by a snowball or egg isn't flying");
  // NoFall: chorus fruit on the way down (it resets the fall)
  const fall=(p,from,to,f)=>{ p.isOnGround=false; let y=from, v=0; while(y>to){ v=Math.min(3.9,(v+0.08)*0.98); y=Math.max(to,y-v); f?.(y); p.location={...p.location,y}; system.step(); } p.isOnGround=true; run(15); };
  const ch=makePlayer("ChorusFaller"); join(ch); ch.location={x:61100.5,y:90,z:61100.5}; ch.isOnGround=false; run(45);
  let ate=false; fall(ch,90,64,(y)=>{ if(!ate && y<72){ ate=true; W3.afterEvents.itemCompleteUse.fire({source:ch,itemStack:new IS("minecraft:chorus_fruit")}); ch.location={...ch.location,x:ch.location.x+3}; } });
  expect(!failed("ChorusFaller"), "NoFall: eating a chorus fruit on the way down (it resets the fall) isn't NoFall");
  // NoFall: sliding down a honey block wall
  for(let y=64;y<=90;y++) setBlock(61201,y,61200,"minecraft:honey_block");
  const hs=makePlayer("HoneySlider"); join(hs); hs.location={x:61200.7,y:90,z:61200.5}; hs.isOnGround=false; run(45);
  hs.isOnGround=false; while(hs.location.y>64){ hs.location={...hs.location,y:Math.max(64,hs.location.y-0.1)}; system.step(); } hs.isOnGround=true; run(15);
  expect(!failed("HoneySlider"), "NoFall: sliding down a honey block (no fall damage) isn't NoFall");
  // NoFall: another add-on cancels the fall damage (spawn protection)
  const sp=makePlayer("SpawnProtected"); join(sp); sp.location={x:61300.5,y:80,z:61300.5}; sp.isOnGround=false; run(45);
  fall(sp,80,64,(y)=>{ if(y<64.5) W3.beforeEvents.entityHurt.fire({hurtEntity:sp,damageSource:{cause:"fall"},damage:12,cancel:false}); });
  expect(!failed("SpawnProtected"), "NoFall: fall damage another add-on cancels (spawn protection) isn't NoFall");
  const nf=makePlayer("RealNoFall"); join(nf); nf.location={x:61400.5,y:80,z:61400.5}; nf.isOnGround=false; run(45); fall(nf,80,64);
  expect(logs.some(l=>l.includes("RealNoFall failed fly [BETA] (nofall:")), "…a fall with no damage at all is still NoFall");
  // End gateway: it sends you far away, in the same dimension
  cfgA.LIVE.catchLongTeleports=true;
  setBlock(61500,65,61500,"minecraft:end_gateway");
  const eg=makePlayer("GatewayUser"); join(eg); eg.location={x:61500.5,y:64,z:61500.5}; run(45); eg.location={x:62500.5,y:64,z:61500.5}; run(3);
  cfgA.LIVE.catchLongTeleports=false;
  expect(!failed("GatewayUser"), "Fly: an end gateway teleport isn't a long teleport (with Catch long teleports on)");
  // B-hop: bumping into another player or a mob in the air
  const crowdHop=(p,mob)=>{ let dy=0.42, y=64; p.isOnGround=false; for(let t=0;t<12;t++){ y+=dy; const land=y<=64; if(land) y=64; p.location={...p.location,x:p.location.x+0.5,y}; mob.location={...p.location}; if(land) p.isOnGround=true; system.step(); if(land) break; dy=(dy-0.08)*0.98; } p.isOnGround=true; run(1); };
  const ch2=makePlayer("CrowdHopper"); join(ch2); ch2.location={x:61600.5,y:64,z:61600.5}; run(45);
  const mob=W3.getDimension("overworld").spawnEntity("minecraft:zombie",{...ch2.location});
  for(let i=0;i<4;i++) crowdHop(ch2,mob);
  mob.remove();
  expect(!logs.some(l=>l.includes("CrowdHopper failed speed [BETA] (bhop")), "B-hop: being pushed by a player or mob you bump into in the air isn't B-hop");
  for(const p of [tj,oj,dg,bs,jb,jf,bc,mw,sb,ch,hs,sp,nf,eg,ch2]) leave(p);
}
{
  const failed=(n)=>logs.some(l=>l.includes(n+" failed"));
  const { ItemStack: IS, world: W3 } = await import("@minecraft/server");
  const atkFire=(p,tg)=>BETA_MODE?W3.beforeEvents.playerItemAttackEntity.fire({player:p,target:tg,cancel:false}):W3.beforeEvents.entityHurt.fire({hurtEntity:tg,damageSource:{damagingEntity:p,cause:"entityAttack"},damage:4,cancel:false});
  const mobAt=(id,x,y,z)=>({id,typeId:"minecraft:zombie",isValid:true,location:{x,y,z},dimension:W3.getDimension("overworld")});
  // Killaura multi-target: 3 mobs bunched up in front (a mob farm) vs 3 all around you
  const mf=makePlayer("MobFarmer"); join(mf); mf.location={x:62000.5,y:64,z:62000.5}; mf.view={x:0,y:0,z:1}; run(45);
  const front=[mobAt("f1",62000.2,64,62002.5),mobAt("f2",62000.8,64,62002.6),mobAt("f3",62000.5,64,62003.0)];
  for(const m of front){ atkFire(mf,m); run(1); }
  expect(!failed("MobFarmer"), "Killaura: hitting 3 mobs bunched up in front of you (a mob farm, a crowd) isn't killaura");
  const ka=makePlayer("AuraUser"); join(ka); ka.location={x:62100.5,y:64,z:62100.5}; ka.view={x:0,y:0,z:1}; run(45);
  for(const [i,[dx,dz]] of [[0,2],[1.7,-1],[-1.7,-1]].entries()){ const m=mobAt("ar"+i,62100.5+dx,64,62100.5+dz); ka.view={x:dx/2,y:0,z:dz/2}; atkFire(ka,m); run(1); }
  expect(logs.some(l=>l.includes("AuraUser failed combat (killaura: 3 targets")), "…hitting 3 targets all around you in a few ticks is still killaura");
  // GhostHand: only a corner of the target sticks out past a wall
  for(let y=64;y<=67;y++) setBlock(62200,y,62203,"minecraft:stone");
  const cn=makePlayer("CornerHitter"); join(cn); cn.location={x:62200.5,y:64,z:62200.5}; cn.view={x:0,y:0,z:1}; run(45);
  const cz=mobAt("corner",62201.25,64,62203.5);
  atkFire(cn,cz); run(5); atkFire(cn,cz); run(5);
  expect(!failed("CornerHitter"), "GhostHand: hitting the edge of a mob that sticks out past a wall isn't GhostHand");
  // GhostHand + reach with lag: the target just stepped behind a wall / away
  for(let x=62298;x<=62302;x++) for(let y=64;y<=67;y++) setBlock(x,y,62302,"minecraft:stone");
  const lt=makePlayer("LagTarget"); join(lt); lt.location={x:62303.5,y:64,z:62301.0}; run(45);
  const la=makePlayer("LagHitter"); join(la); la.location={x:62300.5,y:64,z:62299.5}; la.view={x:0,y:0,z:1}; run(45);
  run(2,()=>{lt.location={...lt.location,x:lt.location.x-0.9}}); lt.location={x:62300.5,y:64,z:62303.5}; run(1);
  atkFire(la,lt); run(3); atkFire(la,lt); run(3);
  expect(!failed("LagHitter"), "GhostHand: a player who stepped behind a wall a moment ago can still be hit (lag)");
  // Reach: a spear reaches further (4.5 blocks instead of 3)
  const spear=new IS("minecraft:iron_spear");
  const sr=makePlayer("SpearUser"); sr.equip={Mainhand:spear}; join(sr); sr.location={x:62400.5,y:64,z:62400.5}; sr.view={x:0,y:0,z:1}; run(45);
  atkFire(sr,mobAt("sp",62400.5,64,62406.3)); run(3);
  expect(!failed("SpearUser"), "Reach: hitting with a spear from 5.5 blocks isn't reach");
  const nr=makePlayer("NoSpear"); join(nr); nr.location={x:62500.5,y:64,z:62500.5}; nr.view={x:0,y:0,z:1}; run(45);
  atkFire(nr,mobAt("ns",62500.5,64,62506.3)); run(3);
  expect(logs.some(l=>l.includes("NoSpear failed reach")), "…without a spear it's still reach");
  // Reach: a painting (or item frame) isn't checked
  const pt=makePlayer("ArtLover"); join(pt); pt.location={x:62600.5,y:64,z:62600.5}; run(45);
  atkFire(pt,{id:"paint",typeId:"minecraft:painting",isValid:true,location:{x:62600.5,y:65,z:62606},dimension:pt.dimension}); run(3);
  expect(!failed("ArtLover"), "Reach: breaking a big painting by its edge isn't reach");
  for(const p of [mf,ka,cn,lt,la,sr,nr,pt]) leave(p);
}
{
  const failed=(n)=>logs.some(l=>l.includes(n+" failed"));
  const { ItemStack: IS, world: W3 } = await import("@minecraft/server");
  const { illegalReason } = await import("../scripts/modules/cbe.js");
  // Mining while the server freezes: everything mined meanwhile arrives at once
  const realNow=Date.now; const blkS=(x)=>({typeId:"minecraft:stone",location:{x,y:63,z:63000},getTags:()=>["minecraft:is_pickaxe_item_destructible","stone"]});
  const fm=makePlayer("FreezeMiner"); join(fm); fm.location={x:63000.5,y:64,z:63000.5}; fm.view={x:0,y:-1,z:0}; run(2);
  const wood=new IS("minecraft:wooden_pickaxe"); let canc=0;
  run(1); Date.now=()=>realNow()+3000;
  for(let i=0;i<4;i++){ W3.afterEvents.entityHitBlock.fire({damagingEntity:fm,hitBlock:blkS(63000+i)}); if(W3.beforeEvents.playerBreakBlock.fire({player:fm,block:blkS(63000+i),itemStack:wood,dimension:fm.dimension,cancel:false}).cancel) canc++; }
  run(1); Date.now=realNow; run(5);
  expect(canc===0 && !failed("FreezeMiner"), "Fast break / nuker: blocks mined during a server freeze (arriving all at once) aren't flagged");
  // A tool from an add-on (unknown speed)
  const am=makePlayer("AddonMiner"); join(am); am.location={x:63100.5,y:64,z:63100.5}; am.view={x:0,y:-1,z:0}; run(2);
  const ruby=new IS("coolmod:ruby_pickaxe");
  for(let i=0;i<3;i++){ const b={typeId:"minecraft:stone",location:{x:63100+i,y:63,z:63100},getTags:()=>["minecraft:is_pickaxe_item_destructible"]}; W3.afterEvents.entityHitBlock.fire({damagingEntity:am,hitBlock:b}); run(1); W3.beforeEvents.playerBreakBlock.fire({player:am,block:b,itemStack:ruby,dimension:am.dimension,cancel:false}); run(4); }
  expect(!logs.some(l=>l.includes("AddonMiner failed fastBreak")), "Fast break: a pickaxe from an add-on (it can be faster than netherite) isn't judged");
  // Riding while the server freezes
  const rider=(name,typeId,loc)=>{ const p=makePlayer(name); join(p); p.location={...loc}; run(45);
    const v={id:"v-"+name,typeId,location:{...loc},dimension:p.dimension,isValid:true,tp:0,teleport(l){this.location={...l};this.tp++}};
    const orig=p.getComponent.bind(p); p.getComponent=(c)=>c==="minecraft:riding"?{entityRidingOn:v}:orig(c); run(15); return [p,v]; };
  const [fr,fh]=rider("FreezeRider","minecraft:horse",{x:63200.5,y:64,z:63200.5});
  run(5,()=>{fh.location={...fh.location,x:fh.location.x+0.6}}); Date.now=()=>realNow()+3000; fh.location={...fh.location,x:fh.location.x+15}; run(1); Date.now=realNow;
  run(10,()=>{fh.location={...fh.location,x:fh.location.x+0.6}});
  expect(!failed("FreezeRider"), "Vehicle: a horse's movement arriving all at once after a server freeze isn't entity speed");
  const [nr2,nn]=rider("NautilusRider","minecraft:nautilus",{x:63300.5,y:60,z:63300.5});
  run(30,()=>{nn.location={...nn.location,x:nn.location.x+2.5}});
  expect(!failed("NautilusRider"), "Vehicle: a nautilus dashing underwater (2.5 blocks a tick) isn't entity speed");
  leave(fr); leave(nr2);
  // Items: colour codes in a server's own item names, and curses
  const key=new IS("minecraft:tripwire_hook"); key.nameTag="§l§6§k|§r §l§dLegendary Crate Key §l§6§k|§r";
  const long=new IS("minecraft:stick"); long.nameTag="This name is way too long to be typed in an anvil!";
  const curse=new IS("minecraft:stick"); curse.ench=[{type:{id:"vanishing_curse",maxLevel:1},level:1}];
  expect(!illegalReason(key) && (illegalReason(long)??"").includes("nametag length"), "CBE: colour codes don't count toward the name length (a server's crate key is fine); a really long name is still removed");
  expect(!illegalReason(curse), "CBE: an item with only a curse (Curse of Vanishing on a pumpkin or head) isn't a hacked enchant");
  // Towering with Jump Boost (higher jumps: more blocks a jump)
  const place=(p,x,y,z)=>{ const b={typeId:"minecraft:cobblestone",location:{x,y,z},setType(t){this.typeId=t}}; W3.afterEvents.playerPlaceBlock.fire({player:p,block:b,dimension:p.dimension}); return b; };
  const jt=makePlayer("BoostTower"); jt.effects.jump_boost={amplifier:2,duration:99999}; join(jt); jt.location={x:63400.5,y:64,z:63400.5}; jt.view={x:0,y:-1,z:0}; run(2);
  for(let i=0;i<6;i++){ setBlock(63400,63+i,63400,"minecraft:cobblestone"); place(jt,63400,63+i,63400); jt.location={...jt.location,y:jt.location.y+1}; run(3); }
  expect(!logs.some(l=>l.includes("BoostTower failed place")), "Scaffold: towering fast with Jump Boost III isn't scaffold");
  leave(jt);
}
W(logs.filter(l=>/Bob failed|Miner failed/.test(l)).slice(0,4).join("\n")); W(ok?"\nALL PASSED":"\nSOME FAILED");
