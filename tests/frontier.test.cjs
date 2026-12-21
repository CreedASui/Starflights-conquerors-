'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {test}=require('node:test');
const ctx=vm.createContext({assert:require('node:assert/strict'),console});
for(const f of ['config','research','game','features','events','ai','production','frontier','warfare']){
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',f+'.js'),'utf8'),ctx);
}
function scenario(name,check){
  test(name,()=>vm.runInContext(`(()=>{
    newGame({map:'small',ai:1,seed:418,difficulty:'normal',faction:'charter',aiFaction:'marrow',gen:{events:'off'}});
    const b=spawn('building','shipyard',0,200,200),p=G.players[0];
    setBuildingFields(b,true);p.res={ore:3000,crystal:2000,iridium:100};
    const lab=spawn('building','lab',0,260,200);setBuildingFields(lab,true);
    const reactor=spawn('building','reactor',0,280,200);setBuildingFields(reactor,true);
    (${check.toString()})();
  })()`,ctx));
}
scenario('projects require network, pause without power and reserve supply until launch',()=>{
  assert.ok(beginProject(b,'forge'));p.tech.add('network');assert.equal(beginProject(b,'forge'),undefined);
  b.powered=false;frontierTick(.1);assert.equal(b.job.left,145);
  b.powered=true;b.job.left=.01;G.front.tick=0;frontierTick(.1);assert.equal(b.mega,'forge');
  p.res={ore:3000,crystal:2000,iridium:100};const used=supply(0).used;
  assert.match(beginProject(b,'titan'),/unlock/);
  G.time=SUPREME_UNLOCK;assert.match(beginProject(b,'titan'),/supply/);
  setBuildingFields(spawn('building','reactor',0,300,150),true);
  assert.equal(beginProject(b,'titan'),undefined);assert.equal(supply(0).used,used+14);
  finishProject(b);assert.equal(supply(0).used,used+14);
  const u=G.ents.find(e=>e.titan);assert.equal(superweapon(u,220,220),undefined);
  assert.ok(superweapon(u,220,220));assert.equal(G.blasts.length,1);
});
scenario('flak, repairs, templates, conversion and gate cooldowns',()=>{
  fitStation(b,'flak');rebuildGrid();frontierTick(.1);
  const s={kind:'missile',x:210,y:230,owner:1};
  assert.equal(intercept(s),true);assert.equal(intercept(s),false);
  fitStation(b,'repair');lab.hp-=100;b.loop=['fighter'];updateStationOps(b,p,1);
  assert.equal(lab.hp,lab.maxHp-84);assert.equal(b.queue.length,1);
  lab.mega='converter';updateStationOps(lab,p,1);assert.equal(p.res.iridium,101);
  b.mega=reactor.mega='gate';
  const u=spawn('unit','fighter',0,200,250);rebuildGrid();
  assert.equal(useGate(b),undefined);assert.equal(u.x,280);assert.ok(useGate(b));
});
scenario('overlap reduces damage and ion storms disrupt shields and radar',()=>{
  const a=spawn('building','aegis',0,200,200),c=spawn('building','aegis',0,260,210);
  for(const q of [a,c])setBuildingFields(q,true);
  updateShields(0);damage(b,100,{x:500,y:200,owner:1});
  assert.ok(a.shieldHp>a.def.shield.hp-100);assert.equal(a.impact[0],1);
  G.front.hazard={x:200,y:200,r:400,nova:false,at:0};frontierTick(.1);
  assert.ok(b.jammed);assert.equal(shieldFor(b),null);
});
scenario('stationary defense, patrol, stop, veteran ranks and cloud reveal',()=>{
  const u=spawn('unit','fighter',0,200,200);routeFleet([u],240,250,true);assert.ok(u.route.guard);
  cmdStop([u]);assert.equal(u.route,null);
  G.clouds=[{x:200,y:200,r:50}];assert.ok(hidden(u));
  for(let i=0;i<3;i++)damage(spawn('unit','mite',1,240,210),500,u);
  assert.equal(u.rank,1);
  const e=spawn('unit','mite',1,240,210);fire(u,e);assert.ok(!hidden(u));
});
scenario('derelicts recover once, and disabled events stay off',()=>{
  const u=spawn('unit','fighter',0,200,210),w=spawn('asteroid','wreck',-1,220,210);w.restore=true;
  assert.equal(recoverSite(u,w),undefined);assert.ok(recoverSite(u,w));
  G.time=900;fieldHazards(.1);assert.equal(G.front.hazard,null);
});
scenario('timed stellar blast and gravity bend incoming projectiles',()=>{
  G.ev.rate=EVENT_RATES.normal;
  G.front.hazard={nova:true,x:200,y:200,r:300,at:0};rebuildGrid();fieldHazards(.1);
  assert.equal(b.hp,300);assert.equal(G.front.hazard,null);
  G.front.gravity.push({owner:0,x:300,y:200,until:2});G.shots.push({x:200,y:200});
  fieldHazards(.1);assert.ok(G.shots[0].x>200);
});
scenario('all doctrines commission their own hulls and resolve a telegraphed strike',()=>{
  for(const faction of Object.keys(FACTIONS)){
    newGame({map:'small',ai:1,seed:42,difficulty:'normal',faction,aiFaction:'caravan',gen:{events:'off'}});
    const owner=G.players[0],r=FACTIONS[faction].roles;
    owner.res={ore:20000,crystal:20000,iridium:200};owner.tech.add('network');
    const yard=spawn('building',r.yard,0,900,900);setBuildingFields(yard,true);
    for(let i=0;i<5;i++)setBuildingFields(spawn('building',r.supply,0,1000+i*50,980),true);
    assert.equal(beginProject(yard,'forge'),undefined);finishProject(yard);
    G.time=SUPREME_UNLOCK;assert.equal(beginProject(yard,'titan'),undefined);finishProject(yard);
    const u=G.ents.find(e=>e.titan),target=spawn('unit','fighter',1,1150,900);
    assert.equal(u.def.name,doctrines[faction][0]);rebuildGrid();
    assert.equal(superweapon(u,1150,900),undefined);assert.ok(!target.dead);
    if(faction==='caravan')assert.equal(G.front.gravity.length,1);
    if(faction==='marrow'){const hp=u.maxHp;evolveFleet(owner,[u]);assert.equal(u.maxHp,hp*1.25);}
    updateBlasts(6);assert.ok(target.dead);
  }
});
scenario('neutral belts rotate, occupied rocks stay anchored',()=>{
  assert.ok(G.front.belts.length>=2);
  const [a,c]=G.front.belts;
  const old={x:a.b.x,y:a.b.y},fixed={x:c.b.x,y:c.b.y};c.b.host=b.id;
  for(let i=0;i<200;i++){G.time+=.25;frontierTick(.25);}
  assert.ok(dist(old,a.b)>0);assert.equal(dist(fixed,c.b),0);
});
scenario('Dyson requires a collector, fortress gains hull and reactors cascade',()=>{
  p.tech.add('network');assert.ok(beginProject(b,'swarm'));
  const solar=spawn('building','solar',0,330,240);setBuildingFields(solar,true);
  assert.equal(beginProject(solar,'swarm'),undefined);finishProject(solar);
  const before=p.res.crystal;updateStationOps(solar,p,1);assert.equal(p.res.crystal,before+5);
  p.res.crystal+=1000;const hp=b.hp;assert.equal(beginProject(b,'fort'),undefined);finishProject(b);assert.equal(b.hp,hp+4000);
  const second=spawn('building','reactor',0,310,200);setBuildingFields(second,true);
  rebuildGrid();reactor.boostUntil=second.boostUntil=20;kill(reactor);updateBlasts(1.3);assert.ok(second.dead);
});
scenario('tier upgrades use the project slot, preserve damage, pause and stack with fittings',()=>{
  b.hp-=120;
  assert.match(beginProject(b,'tier3'),/sequence/);
  assert.equal(beginProject(b,'tier2'),undefined);
  assert.equal(p.res.ore,2820);assert.equal(p.res.crystal,1940);
  assert.ok(beginProject(b,'tier2'));b.powered=false;frontierTick(.25);
  assert.equal(b.job.left,32);b.powered=true;finishProject(b);
  assert.equal(b.tier,2);assert.equal(b.maxHp-b.hp,120);
  assert.match(beginProject(b,'tier3'),/Link/);
  b.linked=true;beginProject(b,'tier3');finishProject(b);
  assert.equal(p.res.iridium,96);assert.equal(b.maxHp,b.def.hp*1.5);
  assert.equal(stationRate(b),1.24);fitStation(b,'assembly');assert.equal(b.fit,'assembly');
  assert.ok(beginProject(b,'tier3'));assert.ok(beginProject(b,'forge'));
});
scenario('Caravan shield growth survives packing without buffing other stations',()=>{
  p.faction='caravan';
  const v=spawn('building','veil',0,500,500);setBuildingFields(v,true);
  const radius=v.def.shield.radius;
  beginProject(v,'tier2');finishProject(v);v.hp/=2;
  assert.equal(v.def.shield.radius,radius+30);assert.equal(BUILDINGS.veil.shield.radius,radius);
  morph(v,'unit','veil_p');morph(v,'building','veil');
  assert.equal(v.hp,v.maxHp/2);assert.equal(v.def.shield.radius,radius+30);
  assert.equal(v.maxHp,Math.round(BUILDINGS.veil.hp*1.25));
});
scenario('linked screens intercept enemy missiles, share cooldown, and fail without power',()=>{
  b.tier=lab.tier=2;G.front.screens=[{a:b,b:lab}];
  const s={x:230,y:201,owner:0,speed:290,kind:'missile'};
  assert(!screenShot(s,.033));s.owner=1;assert(screenShot(s,.033));
  assert(!screenShot(s,.033));G.time+=3;lab.powered=false;assert(!screenShot(s,.033));
});
scenario('faction defenses hit, conceal, dock, spawn temporary escorts and digest salvage',()=>{
  for(const faction of ['charter','caravan','marrow']){
    p.faction=faction;
    const base=spawn('building',FACTIONS[faction].hq,0,1550,1700);
    setBuildingFields(base,true);base.linked=true;base.tier=3;base.hp-=100;
    const foe=spawn('unit','cruiser',1,1650,1700),ally=spawn('unit','fighter',0,1600,1700);
    const scrap=spawn('asteroid','wreck',-1,1550,1700);scrap.amount=20;
    ally.hp-=40;rebuildGrid();tierDefense(base,p,.25);
    assert.equal(base.berth,ally.id);assert.equal(ally.maxHp-ally.hp,34);
    const wing=G.ents.filter(u=>u.wingUntil&&!u.dead);assert.equal(wing.length,2);
    if(faction==='caravan'){assert(hidden(ally));assert(wing.every(u=>u.echo));assert(foe.slowUntil>G.time);}
    else assert(foe.hp<foe.maxHp);
    if(faction==='marrow')assert(scrap.amount<20);
    for(const e of [base,foe,ally,scrap,...wing])kill(e,'quiet');
  }
});
scenario('Brood tunnels transport only friendly ships and require a second heart',()=>{
  p.faction='marrow';
  const a=spawn('building','cradle',0,1700,1750);setBuildingFields(a,true);a.tier=3;
  assert.match(broodTunnel(a),/second/);
  const z=spawn('building','spine',0,2600,2500);setBuildingFields(z,true);z.tier=3;
  const u=spawn('unit','mite',0,1800,1750),enemy=spawn('unit','fighter',1,1800,1760);
  rebuildGrid();assert.equal(broodTunnel(a),undefined);assert.equal(u.x,2700);
  assert.equal(enemy.x,1800);assert.match(broodTunnel(a),/recovering/);
});
scenario('a moving interceptor dodges one missile then waits for cooldown',()=>{
  const u=spawn('unit','fighter',0,2100,2100);u.moving=true;
  G.ents=G.ents.filter(x=>x===u);rebuildGrid();
  const shot={x:2040,y:2100,tid:u.id,kind:'missile',speed:400,owner:1};
  G.shots.push(shot);updateShots(.033);assert.equal(shot.tid,null);
  for(let i=0;i<8;i++){G.time+=.033;updateUnit(u,.033);}
  assert(Math.abs(u.y-2100)>25);u.moving=true;
  const second={...shot,tid:u.id};evadeMissile(u,second);assert.equal(second.tid,u.id);
});
