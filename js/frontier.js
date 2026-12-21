'use strict';

// Projects expand a station in place. A completed forge builds a single hull
// at a time and reserves supply from the moment construction starts.
const projects={
  tier2:['Station II',180,60,0,32,'+25% base hull, +12% production and weapon speed'],
  tier3:['Station III',370,150,4,55,'+50% total base hull, +24% production and weapon speed'],
  swarm:['Dyson Swarm',1300,650,12,120,'Sun collector · +5 crystal/s and +20 supply'],
  forge:['Stellar Forge',1500,900,18,145,'Shipyard · experimental hulls and +35% assembly'],
  gate:['Quantum Gateway',850,450,8,95,'Build two gates. Send nearby ships to the next gate.'],
  fort:['Planetary Fortress',1700,850,20,160,'Armored planetoid · heavy battery, flak and +4000 hull'],
  converter:['Matter Converter',1100,600,10,110,'Convert 60 ore and 20 crystal into 1 iridium every 12s'],
  titan:['Experimental hull',2200,1250,42,175,'14 supply · twin batteries and a faction superweapon']
};
const doctrines={
  charter:['Leviathan dreadnought','Orbital particle cannon','Redirect power','Linked yards accelerate while grid shields recharge more slowly.'],
  caravan:['Rift mothership','Artificial singularity','Phase jump','Teleport the selected fleet up to 900 units.'],
  marrow:['Abyss organism','World devourer','Evolve','Spend 80 crystal per ship for +25% hull and regeneration.']
};
const fittings={
  flak:['Point defense','Intercept missiles within 225'],
  rail:['Rail battery','Anti-hull cannon · range 330'],
  salvo:['Rocket rack','Splash missiles · range 285'],
  repair:['Drone bay','Repair 16 nearby hull/s'],
  assembly:['Assembly line','+25% production'],
  radar:['Sensor array','Long sight and stealth detection'],
  jam:['Jammer','Disrupt enemy sensors within 390'],
  industry:['Automation','Meridian · 1.3 ore/s while linked']
};
const fittingCost={ore:160,crystal:65};
function initFrontier(){
  const rand=makeRng(G.seed^721941);
  G.front={rand,next:G.ev.rate?.hazardsFrom??Infinity,hazard:null,cycle:0,tick:0,gravity:[],batteries:[],sites:[],belts:[]};
  for(const p of G.players){
    p.pattern='Box';p.templates={};
    if(!p.isAI)continue;
    const ai=p.ai;
    ai.personality=['Raider','Bastion','Admiral'][(p.id+G.seed)%3];
    if(ai.personality==='Raider'){ai.wave=Math.max(4,Math.round(ai.wave*.7));}
    if(ai.personality==='Bastion'){ai.wave+=5;}
    if(ai.personality==='Admiral')p.pattern='Wedge';
  }
  for(const e of G.ents){
    if(e.debris){e.restore=true;G.front.sites.push(e);}
  }
  // Orbit groups of neutral rocks around their own field, never a home seam.
  const used=new Set();
  for(const a of G.ents){
    if(a.type!=='ore'||used.has(a)||!farFromStarts(a.x,a.y,1050))continue;
    const rocks=near(a.x,a.y,220).filter(b=>!used.has(b)&&['ore','crystal'].includes(b.type)&&!b.ember&&dist(a,b)<210&&farFromStarts(b.x,b.y,900));
    if(rocks.length<3)continue;
    const x=rocks.reduce((v,b)=>v+b.x,0)/rocks.length,y=rocks.reduce((v,b)=>v+b.y,0)/rocks.length;
    for(const b of rocks){used.add(b);G.front.belts.push({b,x,y});}
  }
}
// Tier projects use the same paid slot, pause rules and refund as megastructures.
const stationPaths={
  charter:['Relay bastion','Tempest platform','Chain lightning strikes up to three targets.','Launches interceptor drones during raids.'],
  caravan:['Mirage veil','Prism harbor','Conceals nearby silent ships from distant sensors.','Projects decoy ships and slows hostile ships.'],
  marrow:['Feeding cyst','Brood heart','Digests wrecks to regenerate and releases corrosive spores.','Grows defending Mites and opens a tunnel to another Brood heart.']
};
function applyTier(b){
  const base=BUILDINGS[b.type],n=(b.tier||1)-1;
  b.maxHp=Math.round(base.hp*(1+.25*n))+hullExtra(b.mega);
  if(base.shield){
    const s=base.shield;
    const citadel=b.mega==='citadel';
    b.def={...base,shield:{...s,radius:s.radius+30*n+(citadel?300:0),
      hp:s.hp+(citadel?1800:0),regen:s.regen+6*n+(citadel?18:0)}};
  }
}
function tierDefense(b,p,dt){
  const advanced=b.tier===3;
  if(advanced&&b.linked){
    // Dock a stationary ship for repairs. A ship can use only one berth per tick.
    let ship=null;
    for(const u of near(b.x,b.y,125)){
      if(u.owner!==p.id||u.kind!=='unit'||u.moving||u.hp>=u.maxHp||u.dockedAt===G.time||dist(u,b)>125)continue;
      if(!ship||u.hp/u.maxHp<ship.hp/ship.maxHp)ship=u;
    }
    b.berth=ship?.id;
    if(ship){ship.dockedAt=G.time;ship.hp=Math.min(ship.maxHp,ship.hp+24*dt);}
  }else b.berth=null;
  if(b.ion||b.offUntil>G.time)return;
  const radius=advanced?245:190,foes=[];
  for(const e of near(b.x,b.y,radius)){
    if(dist(e,b)>radius)continue;
    if(e.kind==='unit'){
      if(e.owner===p.id){
        if(p.faction==='caravan')e.veiledUntil=G.time+.4;
      }else if(e.owner>=0&&!hiddenFrom(e,b))foes.push(e);
    }else if(p.faction==='marrow'&&e.type==='wreck'&&b.hp<b.maxHp){
      const eaten=Math.min(e.amount,dt*6);
      b.hp=Math.min(b.maxHp,b.hp+eaten*3);e.amount-=eaten;
      if(e.amount<=0)kill(e);
    }
  }
  if(!foes.length)return;
  foes.sort((a,c)=>dist(a,b)-dist(c,b));
  if(p.faction==='charter'&&!(b.arcAt>G.time)){
    let from=b,hit=advanced?50:32;
    for(const target of foes.slice(0,3)){
      if(from!==b&&dist(from,target)>145)continue;
      addFx('laser',from.x,from.y,{x2:target.x,y2:target.y,color:'#9deaff',life:.22});
      damage(target,hit,b);hit*=.65;from=target;
    }
    b.arcAt=G.time+2.6;
  }else if(p.faction==='marrow'){
    for(const t of foes.slice(0,6))damage(t,dt*(advanced?11:7),b);
    b.sporeUntil=G.time+.42;
  }else if(advanced&&p.faction==='caravan'){
    for(const t of foes)t.slowUntil=Math.max(t.slowUntil||0,G.time+.4);
  }
  if(!advanced||b.wingAt>G.time||!b.linked||foes[0].dead)return;
  b.wingAt=G.time+48;
  const decoy=p.faction==='caravan';
  for(const side of [-1,1]){
    const type=decoy?'cutter':FACTIONS[p.faction].roles.light;
    const drone=spawn('unit',type,p.id,b.x+side*(b.r+26),b.y);
    drone.def={...drone.def,name:decoy?'Mirage echo':p.faction==='marrow'?'Brood guard':'Interceptor drone',
      cost:{},supply:0,dmg:decoy?0:drone.def.dmg,desc:'Temporary defense wing · expires after 18 seconds'};
    drone.wingUntil=G.time+18;drone.echo=decoy;
    drone.hp=drone.maxHp=decoy?85:drone.hp;
    cmdMove([drone],foes[0].x+side*38,foes[0].y,!decoy);
  }
}
function broodTunnel(b){
  if(!b||b.type==='bore'||b.tier!==3||b.def.faction!=='marrow'||!stationOnline(b))return 'Select an online Brood heart';
  if(b.tunnelAt>G.time)return 'Tunnel recovering';
  const exit=G.ents.find(o=>o!==b&&o.owner===b.owner&&o.tier===3&&stationOnline(o));
  if(!exit)return 'Grow a second Brood heart';
  const ships=near(b.x,b.y,165).filter(u=>u.kind==='unit'&&u.owner===b.owner&&!u.braced&&!u.switchT&&!u.armT&&dist(b,u)<=165);
  if(!ships.length)return 'Bring ships within 165';
  jumpFleet(ships,exit.x-b.x,exit.y-b.y);b.tunnelAt=G.time+35;
}

function projectError(b,key){
  const p=G.players[b.owner],r=FACTIONS[p.faction].roles;
  if(b.type==='bore')return 'Select a permanent station';
  if(!stationOnline(b)||b.job)return 'Needs an online, idle project slot';
  if(!Object.hasOwn(projects,key))return 'Unknown project';
  if(key==='tier2'||key==='tier3'){
    if((b.tier||1)!==(key==='tier2'?1:2))return 'Upgrade in sequence';
    if(key==='tier3'&&!b.linked)return 'Link this station first';
  }else if(!p.tech.has('network'))return 'Unlock the Infrastructure network upgrade first';
  const reason=fleetProjectError(b,key);if(reason)return reason;
  if(key==='titan'){
    if(b.mega!=='forge')return 'Requires Stellar Forge';
    const lock=trainLock(r.supreme);if(lock)return lock;
    const s=supply(p.id);if(s.used+14>s.cap)return 'Needs 14 free supply';
  }else if(b.mega&&!fleetHulls[key]&&key!=='tier2'&&key!=='tier3')return 'Station already expanded';
  if(key==='swarm'&&b.type!==r.sun)return 'Select a sun collector';
  if(key==='forge'&&b.type!==r.yard)return 'Select a shipyard';
  const [,ore,crystal,iridium]=projects[key];
  if(!canAfford(p,{ore,crystal,iridium}))return 'Insufficient resources';
}
function beginProject(b,key){
  const error=projectError(b,key);if(error)return error;
  const [,ore,crystal,iridium,duration]=projects[key];
  const cost={ore,crystal,iridium};
  pay(G.players[b.owner],cost);b.job={key,cost,duration,left:duration};
}
function fitStation(b,key){
  const p=G.players[b.owner];
  if(b.type==='bore')return 'Select a permanent station';
  if(!stationOnline(b)||!fittings[key]||key==='industry'&&p.faction!=='charter')return 'Unavailable';
  if(b.fit===key)return 'Already installed';
  if(!canAfford(p,fittingCost))return 'Insufficient resources';
  pay(p,fittingCost);b.fit=key;
}
function finishProject(b){
  const p=G.players[b.owner],key=b.job.key;b.job=null;
  if(key==='tier2'||key==='tier3'){
    const old=b.maxHp;b.tier=key==='tier2'?2:3;
    applyTier(b);b.hp+=b.maxHp-old;
  }else if(key==='carrier'||key==='hive'){
    launchFleetHull(b,key);
  }else if(key==='titan'){
    const u=spawn('unit',FACTIONS[p.faction].roles.supreme,p.id,b.x,b.y);
    u.x=clamp(b.x+(b.x>G.size/2?-1:1)*(b.r+90),80,G.size-80);
    u.titan=true;u.r*=1.38;u.hp=u.maxHp=Math.round(u.hp*1.65);
    u.def={...u.def,name:doctrines[p.faction][0],desc:'Experimental · '+doctrines[p.faction][1]+' available through Operations.',radius:u.r,hp:u.hp,supply:14,dmg:u.def.dmg*1.28};
  }else{
    b.mega=key;
    const bonus=hullExtra(key);b.hp+=bonus;b.maxHp+=bonus;
    if(key==='citadel'){applyTier(b);if(b.shieldHp>0)b.shieldHp=Math.min(b.def.shield.hp,b.shieldHp+1800);}
  }
  if(b.owner===G.human)say(projects[key][0]+' complete');
  addFx('ring',b.x,b.y,{size:145,color:p.color,life:1.2});
}
function jumpFleet(units,x,y){
  for(const u of units){
    addFx('ring',u.x,u.y,{size:45,color:'#8bfbff',life:.55});
    u.x=clamp(u.x+x,20,G.size-20);u.y=clamp(u.y+y,20,G.size-20);
    setOrder(u,null);addFx('ring',u.x,u.y,{size:65,color:'#8bfbff',life:.55});
  }
}
function useGate(b){
  const gates=G.ents.filter(e=>e.owner===b.owner&&e.mega==='gate'&&stationOnline(e));
  if(gates.length<2||!gates.includes(b))return 'Two online gateways required';
  if(b.gateAt>G.time)return 'Gate charging';
  const end=gates[(gates.indexOf(b)+1)%gates.length];
  const ships=near(b.x,b.y,165).filter(u=>u.kind==='unit'&&u.owner===b.owner&&!(u.switchT>0)&&dist(u,b)<165);
  if(!ships.length)return 'Bring ships within 165';
  jumpFleet(ships,end.x-b.x,end.y-b.y);b.gateAt=G.time+24;
}
function superweapon(u,x,y){
  if(!u.titan||u.dead||u.specialAt>G.time)return 'Weapon unavailable';
  if(Math.hypot(x-u.x,y-u.y)>1250)return 'Out of range · 1250 maximum';
  const f=u.def.faction;
  u.specialAt=G.time+90;
  if(f==='caravan')G.front.gravity.push({x,y,until:G.time+5,owner:u.owner});
  addBlast({x,y,owner:u.owner,t:f==='caravan'?5:3,r:f==='charter'?210:310,dmg:f==='charter'?1250:750,kind:'meteor',origin:u,weapon:f});
}
function recoverSite(u,w){
  if(!w||w.dead||!w.restore||dist(u,w)>165)return 'Move within 165 of a derelict';
  const p=G.players[u.owner],type=FACTIONS[p.faction].roles.mid,d=UNITS[type],s=supply(p.id);
  if(s.used+d.supply>s.cap)return 'Needs free supply';
  if(p.res.crystal<35)return 'Needs 35 crystal';
  p.res.crystal-=35;kill(w);
  const ship=spawn('unit',type,p.id,w.x,w.y);ship.hp*=.45;
}
function fieldHazards(dt){
  const f=G.front;
  if(!f.hazard&&G.time>=f.next&&!G.over&&(G.ev.rate.overlap||!G.events.length)){
    const kinds=Object.keys(cosmic);
    f.hazard=forecastHazard(kinds[f.cycle++%kinds.length]);
    say(f.hazard.name+' forecast · F2 to locate');
  }
  const h=f.hazard;
  if(h&&G.time>=h.at){
    // Old instantaneous blasts still resolve when loading a legacy scenario.
    if(!h.kind&&h.nova)applyBlast({...h,dmg:1100,owner:-1});
    const ended=h.kind?advanceHazard(h,dt):h.nova||G.time>=h.at+24;
    if(ended){f.hazard=null;f.next=G.time+(G.ev.rate?.gap[1]??Infinity);}
  }
  f.gravity=f.gravity.filter(a=>a.until>G.time);
  const wells=f.gravity.concat(G.events.filter(e=>e.type==='blackhole'&&e.state==='active'));
  for(const a of wells){
    if(a.until)for(const e of near(a.x,a.y,420)){
      if(e.kind!=='unit'||e.owner===a.owner||dist(e,a)>420)continue;
      e.x+=(a.x-e.x)*dt*.83;e.y+=(a.y-e.y)*dt*.83;
    }
    for(const s of G.shots){
      const d=dist(a,s);if(d>EVENTS.blackhole.pull)continue;
      if(d<35)s.done=true;
      else{const k=dt*240*(1-d/EVENTS.blackhole.pull)/d;s.x+=(a.x-s.x)*k;s.y+=(a.y-s.y)*k;}
    }
  }
}
function battery(b,slot,range,rocket){
  if(b[slot]>G.time||b.gunOut>G.time||b.offUntil>G.time||b.boarding)return;
  const t=acquire(b,range);
  b[slot]=G.time+(t?(rocket?2.6:1.45):.35);
  if(!t)return;
  b[slot+'Aim']=t.id;
  if(rocket)addFx('muzzle',b.x,b.y,{slot,source:b.type,srcId:b.id,weapon:'missile',faction:b.def.faction,life:.13});
  if(rocket)G.shots.push({slot,source:b.type,faction:b.def.faction,ox:b.x,oy:b.y,x:b.x,y:b.y,tid:t.id,speed:430,dmg:48,owner:b.owner,srcId:b.id,kind:'missile',tx:t.x,ty:t.y,splash:62});
  else{
    addFx('laser',b.x,b.y,{slot,srcId:b.id,source:b.type,target:t.id,faction:b.def.faction,x2:t.x,y2:t.y,color:G.players[b.owner].color,life:.19});
    damage(t,range>400?85:32,b);
  }
}
function updateStationOps(b,p,dt){
  if(b.job&&(b.job.left-=dt)<=0)finishProject(b);
  if(b.tier)tierDefense(b,p,dt);
  if(b.mega==='swarm')p.res.crystal+=dt*(b.eclipsed?1:5);
  if(b.mega)updateAura(b,dt);
  if(b.mega==='converter'&&!b.converterOff&&!(b.refineAt>G.time)&&p.res.ore>=60&&p.res.crystal>=20){
    p.res.ore-=60;p.res.crystal-=20;p.res.iridium++;b.refineAt=G.time+12;
  }
  if(b.fit==='industry'&&b.linked)p.res.ore+=dt*1.3;
  if(b.fit==='rail'||b.fit==='salvo')battery(b,'gun',b.fit==='rail'?330:285,b.fit==='salvo');
  if(b.mega==='fort')battery(b,'heavyGun',510,false);
  if(b.fit==='repair'){
    const t=near(b.x,b.y,245).filter(e=>e.owner===p.id&&e.hp<e.maxHp&&!e.dead&&e.built!==false&&dist(b,e)<245).sort((a,c)=>a.hp/a.maxHp-c.hp/c.maxHp)[0];
    b.drone=t?.id;if(t)t.hp=Math.min(t.maxHp,t.hp+16*dt);
  }
  if(b.loop?.length&&b.queue.length<MAX_QUEUE){
    if(!cmdTrain(b,b.loop[0]))b.loop.push(b.loop.shift());
  }
}
function frontierTick(dt){
  const f=G.front;fieldHazards(dt);
  f.elapsed=(f.elapsed||0)+dt;
  if((f.tick-=dt)>0)return;
  const elapsed=f.elapsed;f.elapsed=0;f.tick=.25;
  for(const orb of f.belts){
    const {b,x,y}=orb;if(b.dead||orb.stop)continue;
    if(b.held||b.host){orb.stop=true;continue;}
    const a=.012*elapsed,dx=b.x-x,dy=b.y-y;
    const nx=x+dx*Math.cos(a)-dy*Math.sin(a),ny=y+dy*Math.cos(a)+dx*Math.sin(a);
    if(!inMap(nx,ny,50)||near(nx,ny,100).some(o=>o.kind==='building'&&Math.hypot(nx-o.x,ny-o.y)<o.r+b.r+6))continue;
    b.x=nx;b.y=ny;
  }
  f.screens=G.links.filter(({a,b})=>a.tier&&b.tier);f.batteries=[];f.radar=[];f.swarms=new Map();
  const h=f.hazard;
  for(const e of G.ents){
    if(e.dead||e.owner<0)continue;
    const p=G.players[e.owner];
    e.ion=!!(h&&(h.kind==='ion'||!h.kind&&!h.nova)&&G.time>=h.at&&dist(e,h)<h.r);
    e.eclipsed=!!(h?.kind==='eclipse'&&G.time>=h.at&&dist(e,h)<h.r);
    e.jammed=e.ion||!!(e.jamUntil>G.time);
    if(e.kind==='building'){
      if(!stationOnline(e))continue;
      if(e.fit==='radar'&&e.owner===G.human)f.radar.push(e);
      if(e.fit==='flak'||e.mega==='fort')f.batteries.push(e);
      if(e.fit==='jam'&&!e.ion)for(const o of near(e.x,e.y,390))if(o.owner>=0&&o.owner!==e.owner&&dist(e,o)<390)o.jamUntil=G.time+.55;
      updateStationOps(e,p,elapsed);
      if(e.mega==='swarm'){
        const star=sunAt(e.x,e.y);
        if(star){if(!f.swarms.has(star))f.swarms.set(star,[]);f.swarms.get(star).push(e);}
      }
      continue;
    }
    if(e.infected>G.time)infectionTick(e,elapsed);
    if(!e.dead)combatSystems(e,elapsed);
    if(e.dead)continue;
    if(e.wingUntil && G.time>=e.wingUntil){kill(e,'quiet');continue;}
    if(e.titan){battery(e,'gun',360,true);battery(e,'heavyGun',430,false);}
    if(e.evolved)e.hp=Math.min(e.maxHp,e.hp+elapsed*3);
    if(e.route&&!e.order){
      const r=e.route;
      if(dist(e,r.to)<45) [r.to,r.from]=[r.from,r.to];
      e.order={type:'amove',x:r.to.x,y:r.to.y};
    }
    if(p.faction==='caravan'&&e.def.deploysTo&&e.moving){
      const a=near(e.x,e.y,140).find(a=>a.type==='ore'&&!a.host&&dist(e,a)<140);
      if(a){const n=Math.min(a.amount,elapsed*2);p.res.ore+=n;a.amount-=n;if(a.amount<=0)kill(a);}
    }
    if(p.faction==='marrow'&&e.def.dmg&&e.hp<e.maxHp){
      const w=near(e.x,e.y,100).find(w=>w.type==='wreck'&&!w.dead&&dist(w,e)<100);
      if(w){const n=Math.min(w.amount,elapsed*12);w.amount-=n;e.hp=Math.min(e.maxHp,e.hp+2*n);if(w.amount<=0)kill(w);}
    }
  }
}
function intercept(s,dt=0){
  if(s.kind!=='missile')return false;
  if(screenShot(s,dt))return true;
  for(const b of G.front.batteries){
    if(b.owner===s.owner||b.pdAt>G.time||b.ion||!stationOnline(b)||dist(b,s)>225)continue;
    b.pdAt=G.time+1.3;b.gunAim=s.tid;
    addFx('laser',b.x,b.y,{x2:s.x,y2:s.y,color:'#91ffec',life:.12});
    addFx('explosion',s.x,s.y,{size:14,life:.25});return true;
  }
  return false;
}
function autonomousOps(p,stations,own){
  if(G.time<200||!p.ai.diff.abilities)return;
  fleetAI(p,stations,own);
  const style=p.ai.personality;
  const lab=FACTIONS[p.faction].roles.lab;
  if(p.res.ore>850&&p.res.crystal>300&&!(p.fitAt>G.time)){
    const target=stations.find(b=>stationOnline(b)&&!b.fit&&(b.def.produces||b.def.shield||b.def.dmg));
    if(target){
      fitStation(target,target.def.shield?'flak':style==='Bastion'?'repair':style==='Raider'?'salvo':target.def.produces?'assembly':'radar');
      p.fitAt=G.time+90;
    }
  }
  if(p.res.ore>750&&p.res.crystal>260&&!(p.tierAt>G.time)){
    const host=stations.find(b=>stationOnline(b)&&b.linked&&!b.job&&b.tier!==3&&(b.def.produces||b.def.shield||b.def.dmg));
    if(host&&!beginProject(host,host.tier?'tier3':'tier2'))p.tierAt=G.time+105;
  }
  if(!p.tech.has('network')||!hasBuilding(p.id,lab))return;
  const yard=stations.find(b=>b.type===FACTIONS[p.faction].roles.yard&&stationOnline(b));
  if(yard&&!yard.job&&G.time>p.ai.diff.supremeAt)beginProject(yard,yard.mega?'titan':'forge');
  for(const u of own)if(u.titan&&!(u.specialAt>G.time)){
    const t=acquire(u,1000);if(t)superweapon(u,t.x,t.y);
  }
}
function routeFleet(units,x,y,guard){
  const slots=formation(units,x,y);
  units.forEach((u,i)=>{
    const to={x:clamp(slots[i].x,15,G.size-15),y:clamp(slots[i].y,15,G.size-15)};
    setOrder(u,{type:'amove',...to});
    u.route={from:guard?to:{x:u.x,y:u.y},to,guard};
  });
}
function evolveFleet(p,units){
  const list=units.filter(e=>!e.evolved);
  if(!list.length)return 'Already evolved';
  if(p.res.crystal<80*list.length)return 'Need '+80*list.length+' crystal';
  for(const u of list){u.evolved=true;p.res.crystal-=80;u.hp+=u.maxHp*.25;u.maxHp*=1.25;}
}

// Active tier links act as one-way missile screens. The two endpoints share
// a recharge timer with their neighboring links, even after a network rebuild.
function screenReady(a,b){
  return a.tier>=2&&b.tier>=2&&!a.ion&&!b.ion&&stationOnline(a)&&stationOnline(b)&&
    !(a.screenAt>G.time||b.screenAt>G.time);
}
function screenShot(s,dt){
  const step=s.speed*dt+2;
  for(const {a,b} of G.front.screens||[]){
    if(a.owner===s.owner||!screenReady(a,b)||segDist(s.x,s.y,a.x,a.y,b.x,b.y)>step)continue;
    a.screenAt=b.screenAt=G.time+2;
    addFx('laser',a.x,a.y,{x2:b.x,y2:b.y,color:'#96edff',life:.25});
    addFx('explosion',s.x,s.y,{size:17,life:.3});return true;
  }
  return false;
}
// The missile finishes its run at the last lock. No teleport through obstacles.
function evadeMissile(u,s){
  if(!u.moving||u.kind!=='unit'||u.r>12||!u.def.dmg||u.def.weapon==='fuse'||
     u.evadeAt>G.time||u.offUntil>G.time||dist(u,s)>95||dist(u,s)<38)return;
  const a=Math.atan2(u.y-s.y,u.x-s.x)+(u.id%2?1:-1)*Math.PI/2;
  const x=u.x+Math.cos(a)*28,y=u.y+Math.sin(a)*28;
  if(!inMap(x,y,u.r)||near(x,y,110).some(o=>o!==u&&!isScrap(o)&&Math.hypot(o.x-x,o.y-y)<u.r+o.r))return;
  u.evadeAt=G.time+12;u.dodge={x,y,until:G.time+.19};
  s.tx=u.x;s.ty=u.y;s.tid=null;
}
