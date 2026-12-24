const ev=()=>{const subs=[];return{subs,subscribe(f){subs.push(f);return f},unsubscribe(){},fire(e){subs.forEach(f=>f(e));return e}}};
let queued=[]; const intervals=[];
export let readOnly=false;
export const system={currentTick:0,
  runInterval(f,n){const it={f,n,id:intervals.length+1};intervals.push(it);return it.id}, clearRun(id){const k=intervals.findIndex(i=>i.id===id);if(k>=0)intervals.splice(k,1)}, sendScriptEvent(id,message){queued.push(()=>this.afterEvents.scriptEventReceive.fire({id,message}))}, run(f){queued.push(f)}, runTimeout(f){queued.push(f)},
  beforeEvents:Object.assign({startup:ev()}, process.env.MOCK_BETA?{watchdogTerminate:ev()}:{}), afterEvents:{scriptEventReceive:ev()},
  step(){this.currentTick++;for(const i of [...intervals])if(this.currentTick%i.n===0)i.f();const q=queued;queued=[];q.forEach(f=>f())}};
export const commands=[]; export const kickFails=new Set(); export const mockFlags={noAbility:false,cantDeop:new Set()};
const props=new Map();
const blocks=new Map(); export function setBlock(x,y,z,id){blocks.set(`${x},${y},${z}`,id)}
export function mkBlock(x,y,z,dim){const id=blocks.get(`${x},${y},${z}`)??(y<64?"minecraft:stone":"minecraft:air");
  return {typeId:id,isAir:id==="minecraft:air",isLiquid:/^minecraft:(flowing_)?(water|lava)$/.test(id),location:{x,y,z},dimension:dim,getTags:()=>id.includes("wheat")?["minecraft:crop"]:[],
   setType(t){blocks.set(`${x},${y},${z}`,t);this.typeId=t}}}
export const entities=[]; let entN=0;
function mkContainer(size){const a=new Array(size).fill(undefined);return{size,get emptySlotsCount(){return a.filter(x=>!x).length},getItem:i=>a[i],setItem:(i,v)=>{a[i]=v},addItem:(it)=>{const k=a.findIndex(x=>!x);if(k<0)return it;a[k]=it;return undefined},_a:a}}
const dimension={id:"minecraft:overworld",heightRange:{min:-64,max:320},getBlock:(l)=>l.y<-64?undefined:mkBlock(l.x,l.y,l.z,dimension),getEntities:(o)=>entities.filter(e=>(!o?.type||e.typeId===o.type)&&!(o?.excludeTypes??[]).includes(e.typeId)&&(!o?.location||o.maxDistance===undefined||Math.hypot(e.location.x-o.location.x,e.location.y-o.location.y,e.location.z-o.location.z)<=o.maxDistance)),
  spawnItem(item,l){guard("spawnItem");},particles:0,spawnParticle(){this.particles++},
  spawnEntity(type,l){guard("spawnEntity");const inv=mkContainer(54);let owner;const e={id:"ent-"+(++entN),typeId:type,location:{...l},dimension,isValid:true,nameTag:"",tags:new Set(),
    addTag(t){this.tags.add(t)},hasTag(t){return this.tags.has(t)},getTags(){return [...this.tags]},removeTag(t){return this.tags.delete(t)},triggerEvent(n){this.events=[...(this.events??[]),n]},teleport(loc){this.location={...loc}},remove(){this.isValid=false;entities.splice(entities.indexOf(this),1)},
    get owner(){return owner},getComponent(c){if(c==="minecraft:inventory")return{container:inv};if(c==="minecraft:tameable")return{tame(p){owner=p;return true},get isTamed(){return !!owner},get tamedToPlayer(){return owner}};return undefined}};
    entities.push(e);return e},
  runCommand(c){ if(readOnly) throw new Error("read-only"); if(/^ability /.test(c)&&mockFlags.noAbility) throw new Error("Unknown command: ability. Please check that the command exists"); commands.push(c); { const d=c.match(/^deop "([^"]+)"/); if(d&&!mockFlags.cantDeop.has(d[1])){ const t=players.find(x=>x.name===d[1]); if(t) t.playerPermissionLevel=1; } } const m=c.match(/^kick "([^"]+)"/); if(m&&kickFails.has(m[1])) return {successCount:0}; return {successCount:1}}};
export const players=[];
const guard=(name)=>{ if(readOnly) throw new Error(`${name} not allowed in read-only mode`); };
export const world={sendMessage(m){for(const p of players)p.sendMessage(m)},
  getPlayers:(o)=>o?.name?players.filter(p=>p.name===o.name):[...players], getAllPlayers:()=>[...players], getDimension:()=>dimension,
  getDynamicProperty:(k)=>props.get(k), setDynamicProperty(k,v){guard("setDynamicProperty"); v===undefined?props.delete(k):props.set(k,v)}, getDynamicPropertyIds:()=>[...props.keys()],
  afterEvents:{playerJoin:ev(),playerBreakBlock:ev(),entityDie:ev(),entityHitBlock:ev(),pistonActivate:ev(),entityItemPickup:ev(),playerGameModeChange:ev(),playerSpawn:ev(),playerLeave:ev(),entityHurt:ev(),itemUse:ev(),itemCompleteUse:ev(),itemReleaseUse:ev(),entityHitEntity:ev(),playerPlaceBlock:ev(),playerInventoryItemChange:ev(),entitySpawn:ev(),entityLoad:ev(),playerInteractWithBlock:ev(),playerInteractWithEntity:ev(),playerSwingStart:ev(),projectileHitEntity:ev(),projectileHitBlock:ev()},
  beforeEvents:Object.assign({playerBreakBlock:ev(),playerInteractWithBlock:ev(),explosion:ev(),playerGameModeChange:ev(),entityHurt:ev(),entityItemPickup:ev()},
    process.env.MOCK_BETA?{chatSend:ev(),playerPlaceBlock:ev(),playerItemAttackEntity:ev()}:{})};
export const EquipmentSlot={Head:"Head",Chest:"Chest",Legs:"Legs",Feet:"Feet",Offhand:"Offhand"};
export const GameMode={Adventure:"Adventure",Creative:"Creative",Spectator:"Spectator",Survival:"Survival"};
export const InputPermissionCategory={Camera:1,Movement:2};
export const PlayerPermissionLevel={Visitor:0,Member:1,Operator:2,Custom:3};
export const CommandPermissionLevel={Any:0,GameDirectors:1,Admin:2};
export const CustomCommandParamType={Boolean:"Boolean",Integer:"Integer",Float:"Float",String:"String",Enum:"Enum",PlayerSelector:"PlayerSelector"};
/** items a clean copy of which can't be enchanted (like the real game) */
const NO_ENCH=new Set(["minecraft:cooked_beef","minecraft:wheat","minecraft:bread","minecraft:stick","minecraft:diamond","minecraft:dirt","minecraft:stone","minecraft:cobblestone","minecraft:carrot"]);
export class EnchantmentType{constructor(id){this.id=id;this.maxLevel=5}}
export class ItemStack{constructor(typeId,amount=1){this.nameTag=undefined;this.typeId=typeId;this.amount=amount;this.maxAmount=64;this.keepOnDeath=false;this.lore=[];this.ench=[];this.cd=[];this.cp=[];
  const self=this; this._ench={getEnchantments:()=>self.ench,addEnchantment:(e)=>self.ench.push(e)}}
  getLore(){return this.lore} setLore(l){this.lore=l} getCanDestroy(){return this.cd} setCanDestroy(v){this.cd=v} getCanPlaceOn(){return this.cp} setCanPlaceOn(v){this.cp=v}
  getComponent(c){if(c!=="minecraft:enchantable")return undefined; if(NO_ENCH.has(this.typeId)&&!this.ench.length)return undefined; return this._ench}
  clone(){const c=new ItemStack(this.typeId,this.amount);c.nameTag=this.nameTag;c.lore=[...this.lore];return c}}
export const CustomCommandStatus={Success:0,Failure:1}; export const CustomCommandSource={Entity:"Entity",Server:"Server"};
export class Player{}
export function makePlayer(name,opts={}){const inv=new Array(36).fill(undefined); const ender=new Array(27).fill(undefined); const pprops=new Map(); const perms={2:true};
  const p=Object.assign(Object.create(Player.prototype),{id:"id-"+name,name,typeId:"minecraft:player",isValid:true,location:{x:0.5,y:64,z:0.5},dimension,
   isOnGround:true,isFlying:false,isGliding:false,isInWater:false,isSwimming:false,isClimbing:false,isSneaking:false,
   tags:new Set(),gm:"Survival",playerPermissionLevel:0,msgs:[],effects:{},inv,ender,health:{currentValue:20,effectiveMax:20,setCurrentValue(v){this.currentValue=v}},
   hasTag(t){return this.tags.has(t)},getTags(){return [...this.tags]},removeTag(t){return this.tags.delete(t)},addTag(t){this.tags.add(t)},removeTag(t){this.tags.delete(t)},
   get onScreenDisplay(){const p=this;return{setTitle(t,o){p.titles.push({title:t,subtitle:o?.subtitle})},setActionBar(a){p.actionbars.push(a)}}},titles:[],actionbars:[],getGameMode(){return this.gm},addEffect(id,d,o){this.effects[id]={amplifier:o?.amplifier??0,duration:d}},removeEffect(id){delete this.effects[id]},setGameMode(g){guard("setGameMode");this.gm=g},getEffect(id){return this.effects[id]},
   sendMessage(m){this.msgs.push(m)},teleport(l){guard("teleport");this.location={...l};this.tp=(this.tp||0)+1},applyDamage(n,o){this.dmg=[...(this.dmg??[]),{n,cause:o?.cause}]},
   getHeadLocation(){return{x:this.location.x,y:this.location.y+1.62,z:this.location.z}},view:{x:0,y:0,z:1},getViewDirection(){return this.view},
   getDynamicProperty:(k)=>pprops.get(k),setDynamicProperty(k,v){v===undefined?pprops.delete(k):pprops.set(k,v)},
   inputPermissions:{setPermissionCategory(c,v){perms[c]=v},isPermissionCategoryEnabled:(c)=>perms[c]},
   selectedSlotIndex:0, getComponent(c){ if(c==="minecraft:inventory")return{container:{size:36,getItem:i=>inv[i],setItem:(i,v)=>{inv[i]=v},addItem:(it)=>{const k=inv.findIndex(x=>!x);if(k<0)return it;inv[k]=it;return undefined}}};
     if(c==="minecraft:ender_inventory")return{container:{size:27,clearAll:()=>{ender.fill(undefined)},getItem:i=>ender[i],setItem:(i,v)=>{ender[i]=v},addItem:(it)=>{const k=ender.findIndex(x=>!x);if(k<0)return it;ender[k]=it;return undefined}}};
     if(c==="minecraft:equippable")return{getEquipment:(sl)=>this.equip?.[sl],setEquipment:(sl,v)=>{this.equip={...(this.equip??{}),[sl]:v}}};
     if(c==="minecraft:health")return this.health; return undefined}},opts);
  players.push(p); return p}
export function leave(p){players.splice(players.indexOf(p),1); world.afterEvents.playerLeave.fire({playerId:p.id,playerName:p.name})}
export function setReadOnly(v){readOnly=v}
export class Container{}
export const ItemTypes={get(id){return id==="rubedo:gui"||id.startsWith("minecraft:")?{id}:undefined}};
export const BlockTypes={get(id){return /(block|stone|dirt|planks|brick|tnt|_ore|glass|wool|log|sand)$/.test(String(id).replace("minecraft:",""))?{id}:undefined}};
