'use strict';

// The same project queue, costs, supply reservations and power rules apply to
// the player and AI. The original shared projects remain available to all.
const fleetHulls={carrier:8,titan:14,hive:12};
const carrierNames={charter:'Vanguard carrier',caravan:'Zephyr carrier',marrow:'Nursery carrier'};
const signatureProjects={
  charter:['swarm','fort','massdriver','citadel'],
  caravan:['vortex','gate','chrono','mantle'],
  marrow:['planet','hive','evolution','infestation']
};
Object.assign(projects,{
  carrier:['Fleet carrier',780,360,9,72,'Shipyard · 8 supply · four renewable fighters, launch or recall from Orders'],
  massdriver:['Planetary railgun',1800,930,24,145,'Designate a strike within 1800. After 4s, 950 damage in a 135 radius. 75s recharge.'],
  citadel:['Fortress shield network',1450,710,18,130,'Shield station · +300 radius, +1800 capacity, +18 recharge/s and automatic sharing'],
  vortex:['Artificial singularity',1650,820,18,125,'Pull hostile ships into a gravity well for 6s, then detonate. Range 1400 · 70s recharge'],
  chrono:['Time distortion array',1300,680,14,110,'Within 440, allied ships move faster and hostile ships fire more slowly.'],
  mantle:['Phase cloaking network',1250,690,16,105,'Conceal silent friendly ships within 480. Firing or enemy sensors reveal them.'],
  planet:['Living planet',1600,720,16,140,'+3200 hull · feeds on nearby wrecks and repairs allied ships within 380'],
  hive:['Hive Leviathan',2050,1100,32,160,'Cradle · grows one mobile siege organism with a regenerative brood escort · 12 supply'],
  evolution:['Evolution chamber',1250,610,14,105,'Grants passing permanent combat ships +15% maximum hull once within 330'],
  infestation:['Biological infestation',1500,740,18,125,'Infect nearby enemies. Spores spread to adjacent targets, dealing 12 damage/s for 5s.']
});
const specialOwner={};
for(const [f,keys] of Object.entries(signatureProjects))for(const key of keys){
  if(!['swarm','fort','gate'].includes(key))specialOwner[key]=f;
}
const hullExtra=key=>key==='fort'?4000:key==='planet'?3200:0;
function fleetProjectError(b,key){
  const p=G.players[b.owner];
  if(specialOwner[key]&&specialOwner[key]!==p.faction)return 'Faction exclusive';
  if(key==='citadel'&&!b.def.shield)return 'Select a shield station';
  if(key==='carrier'||key==='hive'){
    if(b.type!==FACTIONS[p.faction].roles.yard||b.mega&&b.mega!=='forge')return 'Requires an available shipyard';
    if(key==='hive'){
      const lock=trainLock('worldeater');if(lock)return lock;
      if(G.ents.some(e=>e.owner===p.id&&!e.dead&&(e.hive||e.job?.key==='hive')))return 'One Hive Leviathan at a time';
    }
    const s=supply(p.id);
    if(s.used+fleetHulls[key]>s.cap)return 'Needs '+fleetHulls[key]+' free supply';
  }
}
function launchFleetHull(b,key){
  const p=G.players[b.owner],hive=key==='hive',type=FACTIONS[p.faction].roles[hive?'supreme':'heavy'];
  const u=spawn('unit',type,p.id,clamp(b.x+(b.x>G.size/2?-1:1)*(b.r+95),75,G.size-75),b.y);
  u.carrier=true;u.hive=hive;u.launchedAt=G.time;u.wing=[];u.r=hive?69:37;
  u.hp=u.maxHp=hive?10800:1850;
  u.def={...u.def,name:hive?'Hive Leviathan':carrierNames[p.faction],radius:u.r,hp:u.hp,
    ability:[],supply:fleetHulls[key],speed:hive?44:64,dmg:hive?115:19,range:hive?365:310,
    weapon:'laser',cooldown:hive?2.1:1.6,cost:{ore:projects[key][1]},
    desc:'Launches a fighter wing automatically. Use F2 Orders to recall or relaunch.'};
  return u;
}

// Reserve cannot be manufactured by cycling focus or packing the generator.
function chargeShield(b){
  const p=G.players[b.owner];
  if(!b.def.shield||!stationOnline(b)||!shieldUp(b)||b.pulseReady>G.time)return 'Shield unavailable';
  if(p.res.crystal<65)return 'Need 65 crystal';
  const reserve=p.faction==='charter'&&p.tech.has('signature');
  p.res.crystal-=65;b.pulseReady=G.time+65;b.overShield=G.time+(reserve?18:12);
  b.shieldHp=Math.min(b.def.shield.hp,b.shieldHp+(reserve?.5:.32)*b.def.shield.hp);
  addFx('ring',b.x,b.y,{size:b.def.shield.radius,color:'#54fff2',life:.75});
}
function shareShield(s,dt){
  if(!s.linked||!shieldUp(s)||!(s.share||s.mega==='citadel')||s.shieldHp>=s.def.shield.hp*.65)return;
  let best=null;
  for(const donor of G.shields){
    if(donor===s||donor.owner!==s.owner||!donor.linked||!shieldUp(donor)||
      dist(s,donor)>Math.min(600,s.def.shield.radius+donor.def.shield.radius))continue;
    if(donor.shieldHp>donor.def.shield.hp*.7&&(!best||donor.shieldHp>best.shieldHp))best=donor;
  }
  if(!best)return;
  const n=Math.min(85*dt,best.shieldHp-best.def.shield.hp*.7,s.def.shield.hp*.65-s.shieldHp);
  best.shieldHp-=n;s.shieldHp+=n;s.donor=best.id;s.transferUntil=G.time+.24;
}
function shieldFactor(s){
  const arc=s.focus==null?1:Math.cos(Math.atan2(s.impact[1],s.impact[0])-s.focus)>=.5?.52:1.19;
  return arc*(s.overShield>G.time?.62:1);
}
function componentHit(e,damage){
  if(e.kind!=='unit'||e.def.supply<2||!e.def.dmg||e.hp<=0||e.hp>.72*e.maxHp)return;
  const drive=Math.cos(e.wound)<-.32,slot=drive?'driveWear':'gunWear',timer=drive?'driveOut':'gunOut';
  if(e[timer]>G.time||e[timer]+5>G.time)return;
  e[slot]=(e[slot]||0)+damage/e.maxHp;
  if(e[slot]<.12)return;
  e[slot]=0;e[timer]=G.time+(drive?9:6)*(G.players[e.owner].tech.has('teams')?.5:1);
  addFx('spark',e.x,e.y,{color:drive?'#ff9336':'#ff5544',life:.45});
}
const refits={
  lance:['Shield lance','40% of direct weapon damage bypasses shields'],
  siege:['Siege artillery','+320 range · 35% slower firing · 25% slower movement'],
  jammer:['Electronic warfare','Jams enemy targeting and radar within 330'],
  marines:['Boarding bay','Capture an unshielded warship below 35% hull within 160']
};
function refitShip(u,key){
  if(!Object.hasOwn(refits,key)||u.kind!=='unit'||u.dead||u.def.supply<4||!u.def.dmg||u.refit===key)return 'Select a capital ship';
  const p=G.players[u.owner],cost={ore:220,crystal:95,iridium:2};
  if(!near(u.x,u.y,220).some(b=>b.owner===u.owner&&stationOnline(b)&&b.type===FACTIONS[p.faction].roles.yard&&dist(b,u)<=220))return 'Move within 220 of an online shipyard';
  if(!canAfford(p,cost))return 'Insufficient resources';
  pay(p,cost);u.refit=key;u.boarding=null;
}
function boardingError(u,t){
  if(u.refit!=='marines'||u.dead||u.boardAt>G.time||u.offUntil>G.time)return 'Boarding bay unavailable';
  if(!t||t.dead||t.owner<0||t.owner===u.owner||t.kind!=='unit'||!t.def.dmg||t.def.supreme||
    t.carrier||t.wingUntil||t.mothership||t.def.temp||t.def.mine||t.def.weapon==='fuse'||t.def.deploysTo||
    t.def.supply<1||t.hp>t.maxHp*.35||hiddenFrom(t,u)||dist(u,t)>160||shieldFor(t))return 'Need a visible, unshielded regular warship at 35% hull or less within 160';
  const s=supply(u.owner);if(s.used+t.def.supply>s.cap)return 'Insufficient supply';
}
function boardShip(u,t){
  const err=boardingError(u,t);if(err)return err;
  setOrder(u,null);u.boarding={id:t.id,until:G.time+4};
}
function updateBoarding(u){
  const t=getEnt(u.boarding.id),err=boardingError(u,t);
  if(err){u.boarding=null;if(u.owner===G.human)say('Boarding interrupted');return;}
  if(G.time<u.boarding.until)return;
  u.boarding=null;u.boardAt=G.time+50;
  const old=t.owner;
  setOrder(t,null);delete t.marchSpeed;t.owner=u.owner;t.boarding=null;t.aim=null;t.braced=false;t.switchT=0;
  t.offUntil=G.time+2;t.revealUntil=G.time+5;
  // A captured ship cannot stay a friendly target of an order or homing shot.
  for(const a of G.ents)if(a.owner===t.owner){
    if(a.order?.type==='attack'&&a.order.target===t.id)setOrder(a,null);
    if(a.order?.tid===t.id)a.order.tid=0;
    if(a.aim===t.id)a.aim=null;
  }
  for(const shot of G.shots)if(shot.owner===t.owner&&shot.tid===t.id)shot.done=true;
  if(old===G.human||u.owner===G.human)say(t.def.name+(old===G.human?' lost to boarding':' captured'));
  addFx('ring',t.x,t.y,{size:82,color:G.players[t.owner].color,life:.85});
}
function carrierTick(u,dt){
  const deck=G.players[u.owner].tech.has('deck');
  const count=(u.hive?6:4)+(deck?2:0);
  if(u.hive)u.hp=Math.min(u.maxHp,u.hp+dt*8);
  u.wing=u.wing.filter(id=>getEnt(id)?.mothership===u.id);
  const target=!u.recall&&u.offUntil<=G.time&&!u.boarding&&acquire(u,570);
  if(target&&u.wing.length<count&&!(u.launchAt>G.time)){
    const f=FACTIONS[u.def.faction].roles.light,side=u.wing.length%2?1:-1;
    const v=spawn('unit',f,u.owner,clamp(u.x-side*Math.sin(u.angle)*u.r,10,G.size-10),
      clamp(u.y+side*Math.cos(u.angle)*u.r,10,G.size-10));
    v.def={...v.def,temp:true,name:'Wing · '+v.def.name,cost:{},supply:0,count:1};
    v.mothership=u.id;v.launchedAt=G.time;v.angle=u.angle;
    u.lastLaunch=G.time;u.wing.push(v.id);u.launchAt=G.time+(u.wing.length===count?(deck?12:18):.8);
  }
  for(const id of u.wing){
    const v=getEnt(id),d=dist(v,u);
    if(!target||d>760){
      if(d<u.r+19){kill(v,'quiet');continue;}
      setOrder(v,{type:'move',x:u.x,y:u.y});
    }else if(v.order?.target!==target.id)setOrder(v,{type:'attack',target:target.id});
  }
}
function combatSystems(e,dt){
  if(e.mothership&&!getEnt(e.mothership)){kill(e,'quiet');return;}
  if(e.hp>=e.maxHp*.85&&(e.gunOut||e.driveOut||e.gunWear||e.driveWear)){
    e.gunOut=e.driveOut=e.gunWear=e.driveWear=0;
  }
  const p=G.players[e.owner];
  if(p.faction==='marrow'&&e.def.dmg&&!e.def.temp&&!e.wingUntil&&p.tech.has('signature')&&G.time-e.lastHit>6)
    e.hp=Math.min(e.maxHp,e.hp+dt*e.maxHp*.006);
  if(e.boarding)updateBoarding(e);
  if(e.carrier)carrierTick(e,dt);
  if(e.refit==='jammer'&&e.offUntil<=G.time)for(const o of near(e.x,e.y,330))
    if(o.owner>=0&&o.owner!==e.owner&&dist(o,e)<330)o.jamUntil=G.time+.55;
}
function activateStructure(b,x,y){
  if(!b||!stationOnline(b)||b.ion||b.strikeAt>G.time||!['massdriver','vortex'].includes(b.mega))return 'Weapon unavailable';
  const rail=b.mega==='massdriver',range=rail?1800:1400;
  if(!inMap(x,y,0)||Math.hypot(x-b.x,y-b.y)>range)return 'Out of range · '+range;
  b.strikeAt=G.time+(rail?75:70);
  if(!rail)G.front.gravity.push({owner:b.owner,x,y,until:G.time+6});
  addBlast({x,y,owner:b.owner,t:rail?4:6,r:rail?135:270,dmg:rail?950:580,origin:b,kind:'meteor',weapon:rail?'charter':'caravan'});
}
const auraRadius={planet:380,chrono:440,mantle:480,infestation:345,evolution:330};
function updateAura(b,dt){
  const r=auraRadius[b.mega];if(!r||b.ion)return;
  for(const u of near(b.x,b.y,r)){
    if(dist(u,b)>r)continue;
    if(b.mega==='planet'&&u.type==='wreck'&&b.hp<b.maxHp){
      const food=Math.min(u.amount,dt*8);u.amount-=food;b.hp=Math.min(b.maxHp,b.hp+food*5);if(!u.amount)kill(u);
    }
    if(u.kind!=='unit'||u.owner<0)continue;
    const ally=b.owner===u.owner;
    if(b.mega==='chrono')u[ally?'accelerated':'delayed']=G.time+.45;
    if(b.mega==='mantle'&&ally)u.veiledUntil=G.time+.45;
    if(b.mega==='planet'&&ally&&u.healedAt!==G.time){u.hp=Math.min(u.maxHp,u.hp+dt*14);u.healedAt=G.time;}
    if(b.mega==='evolution'&&ally&&!u.adapted&&u.def.dmg&&!u.def.temp&&!u.wingUntil){
      u.adapted=true;u.hp+=u.maxHp*.15;u.maxHp*=1.15;
      addFx('ring',u.x,u.y,{size:50,color:'#b3ff73',life:.8});
    }
    if(b.mega==='infestation'&&!ally&&!hiddenFrom(u,b)&&!(u.immuneUntil>G.time)){
      u.infected=G.time+5;u.immuneUntil=G.time+15;u.contagious=true;
    }
  }
}
function infectionTick(e,dt){
  if(e.contagious){
    e.contagious=false;
    const other=near(e.x,e.y,95).find(o=>o!==e&&o.owner===e.owner&&o.kind==='unit'&&dist(o,e)<95&&!(o.immuneUntil>G.time));
    if(other){other.infected=G.time+5;other.immuneUntil=G.time+15;}
  }
  damage(e,12*dt,null);
}
function fleetAI(p,stations,own){
  const roles=FACTIONS[p.faction].roles;
  for(const s of stations)if(s.def.shield&&stationOnline(s)){
    s.share=true;
    if(s.impact)s.focus=Math.atan2(s.impact[1],s.impact[0]);
    if(s.shieldHp<s.def.shield.hp*.35&&p.res.crystal>200)chargeShield(s);
  }
  if(!p.tech.has('network'))return;
  for(const s of stations)if((s.mega==='massdriver'||s.mega==='vortex')&&!(s.strikeAt>G.time)&&stationOnline(s)){
    const t=acquire(s,1000);if(t)activateStructure(s,t.x,t.y);
  }
  if(p.fleetAt>G.time||p.res.ore<1050||p.res.crystal<500)return;
  const yard=stations.find(b=>b.type===roles.yard&&stationOnline(b)&&!b.job);
  if(yard&&!own.some(u=>u.carrier)&&!beginProject(yard,'carrier')){p.fleetAt=G.time+90;return;}
  const ship=own.find(u=>u.kind==='unit'&&u.def.supply>=4&&!u.refit&&yard&&dist(u,yard)<220);
  if(ship&&!refitShip(ship,p.ai.personality==='Raider'?'jammer':'lance')){p.fleetAt=G.time+65;return;}
  for(const key of signatureProjects[p.faction]){
    if(own.some(e=>e.mega===key||e.job?.key===key))continue;
    const b=key==='hive'?yard:stations.find(e=>e.type!==roles.yard&&!projectError(e,key));
    if(b&&!beginProject(b,key)){p.fleetAt=G.time+120;return;}
  }
}

// Each cycle uses the event director's independent sector RNG. An expanding
// front hits an entity once, including when it crosses between simulation steps.
const cosmic={
  ion:['Ion storm',430,18,24,'Shields and sensors go offline inside the storm.'],
  nova:['Supernova',1750,38,12,'An expanding shockwave damages each hull once. Leave the ring.'],
  fracture:['Space-time fracture',595,20,15,'Ships on opposite sides slide apart. Move away from the fault.'],
  eclipse:['Solar eclipse',690,18,38,'Solar collection falls by 80%. Shield recharge slows by half.'],
  rogue:['Rogue planet',300,26,32,'A passing planet deflects ships. Its core damages hulls once.'],
  neutron:['Neutron star collision',1080,32,10,'Two pulses disable engines and guns, then strike hulls.'],
  ancient:['Ancient fleet',640,24,40,'Three sentinels patrol the marked zone and fire on intruders. Salvage their wrecks afterwards.']
};
function forecastHazard(kind){
  const f=G.front,R=f.rand,n=G.size;
  if(!G.suns.length&&['nova','eclipse'].includes(kind))kind=kind==='nova'?'neutron':'fracture';
  const [name,r,warn,duration,tip]=cosmic[kind];
  const star=['nova','eclipse'].includes(kind)?G.suns[Math.floor(R()*G.suns.length)]:null;
  const x=star?.x??n*(.3+.4*R()),y=star?.y??n*(.3+.4*R());
  const h={kind,name,tip,r,x,y,at:G.time+warn,duration,theta:R()*Math.PI*2,hits:new Set(),nova:kind==='nova'};
  if(kind==='rogue'){h.startX=-r;h.endX=n+r;h.x=h.startX;}
  if(kind==='ancient')h.ships=[0,1,2].map(i=>({x,y,phase:i*Math.PI*2/3,fireAt:0}));
  return h;
}
function advanceHazard(h,dt){
  const age=G.time-h.at,k=h.kind;
  if(age<0)return;
  const phase=clamp(age/h.duration,0,1);
  if(k==='rogue')h.x=h.startX+(h.endX-h.startX)*phase;
  if(k==='nova'||k==='neutron'){
    const second=k==='neutron'&&phase>=.5;
    const wave=second?phase*2-1:k==='neutron'?phase*2:phase;
    const inner=second===h.second?h.front:0;
    h.second=second;h.front=h.r*wave;
    for(const u of near(h.x,h.y,h.front+90)){
      const d=dist(h,u);
      if(u.owner<0||d>h.front+u.r||d+u.r<inner)continue;
      const id=second?-u.id:u.id;
      if(h.hits.has(id))continue;
      h.hits.add(id);
      if(k==='neutron'&&!second){u.offUntil=Math.max(u.offUntil,G.time+5);u.pulseUntil=G.time+5;}
      else damage(u,k==='nova'?Math.max(180,850-650*wave):350,null,false,h);
    }
  }else if(k==='rogue'||k==='fracture'){
    const nx=Math.cos(h.theta),ny=Math.sin(h.theta);
    for(const u of near(h.x,h.y,h.r+80)){
      const d=dist(h,u);
      if(u.owner<0||d>h.r)continue;
      if(k==='rogue'&&d<128+u.r&&!h.hits.has(u.id)){h.hits.add(u.id);damage(u,390,null,false,h);}
      if(u.kind!=='unit'||u.dead)continue;
      const a=(u.x-h.x)*nx+(u.y-h.y)*ny;
      const force=k==='rogue'?dt*330*(1-d/h.r):dt*Math.sign(a||1)*160*Math.max(0,1-Math.abs(a)/210);
      u.x=clamp(u.x+force*(k==='rogue'?(u.x-h.x)/(d||1):nx),10,G.size-10);
      u.y=clamp(u.y+force*(k==='rogue'?(u.y-h.y)/(d||1):ny),10,G.size-10);
    }
  }else if(k==='ancient'){
    for(const ship of h.ships){
      const a=ship.phase+age*.19;
      ship.x=h.x+Math.cos(a)*245;ship.y=h.y+Math.sin(a)*245;
      if(phase>=1){
        const w=spawn('asteroid','wreck',-1,ship.x,ship.y);w.amount=w.maxAmount=120;w.decayAt=G.time+WRECK_LIFE;
      }else if(ship.fireAt<=G.time){
        ship.fireAt=G.time+1.6;
        const t=near(ship.x,ship.y,395).find(u=>u.owner>=0&&dist(ship,u)<=395&&!hidden(u));
        if(t){damage(t,55,null,false,ship);addFx('laser',ship.x,ship.y,{x2:t.x,y2:t.y,life:.44,color:'#ffbb55',wide:true});}
      }
    }
  }
  return phase>=1;
}
