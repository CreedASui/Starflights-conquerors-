'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const THREE=require('../lib/three.min.js');
const ctx=vm.createContext({assert,THREE,console,UI:{sel:[]},ping(){},selUnits(){return ctx.UI.sel;}});
for(const file of ['config','research','game','features','events','ai','production','frontier','warfare','battle-art','operations'])
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',file+'.js'),'utf8'),ctx,{filename:file+'.js'});
function check(name,run){
  test(name,()=>vm.runInContext(`(()=>{
    function station(type,x=1200,y=1200){
      const b=spawn('building',type,0,x,y);setBuildingFields(b,true);b.linked=true;return b;
    }
    function reset(faction='charter'){
      newGame({map:'small',ai:1,seed:98,difficulty:'normal',faction,aiFaction:'marrow',gen:{events:'off'}});
      G.ents=[];G.byId.clear();G.time=800;G.shields=[];rebuildGrid();
      const p=G.players[0];p.res={ore:50000,crystal:50000,iridium:500};p.tech.add('network');
      for(let i=0;i<5;i++)station(FACTIONS[faction].roles.supply,700,i*70+600);
      return p;
    }
    const p=reset();
    (${run.toString()})();
  })()`,ctx));
}
check('shield arcs, sharing, surcharge, piercing damage and capped recovery',()=>{
  const s=station('aegis'),t=station('shipyard'),a=spawn('unit','maw',1,1540,1200);
  updateShields(0);s.focus=0;damage(t,100,a);assert.equal(s.shieldHp,948);
  a.x=800;damage(t,100,a);assert.equal(s.shieldHp,829);
  a.refit='lance';const hp=t.hp;damage(t,100,a);assert.equal(t.hp,hp-40);
  p.tech.add('reclaim');const bank=p.res.crystal;damage(t,200,a);damage(t,200,a);
  assert.equal(p.res.crystal,bank+3);
  const donor=station('aegis',1510);s.share=true;s.shieldHp=100;updateShields(0);shareShield(s,1);
  assert.equal(s.shieldHp,185);assert.equal(donor.shieldHp,915);
  p.tech.add('signature');assert.equal(chargeShield(s),undefined);assert.equal(s.shieldHp,685);
  assert.equal(s.overShield,G.time+18);assert.ok(chargeShield(s));assert.equal(p.res.crystal,bank+3-65);
  s.ion=true;assert.ok(!shieldUp(s));s.ion=false;
  p.tech.add('restart');damage(s,5000,null);assert.equal(s.shieldDownUntil,G.time+22*.7);
});
check('projects enforce faction, station type, supply, tier and power constraints',()=>{
  const s=station('aegis'),b=station('shipyard');
  assert.ok(beginProject(b,'citadel'));assert.ok(beginProject(s,'vortex'));
  assert.equal(beginProject(s,'citadel'),undefined);finishProject(s);
  assert.equal(s.def.shield.radius,580);assert.equal(s.def.shield.hp,2800);
  s.tier=3;applyTier(s);assert.equal(s.def.shield.radius,640);
  assert.equal(BUILDINGS.aegis.shield.radius,280);
  assert.equal(beginProject(b,'massdriver'),undefined);finishProject(b);
  assert.ok(activateStructure(b,4000,1200));b.powered=false;assert.ok(activateStructure(b,1200,1300));
  b.powered=true;assert.equal(activateStructure(b,1500,1400),undefined);
  assert.ok(activateStructure(b,1500,1400));assert.equal(G.blasts.length,1);
  const foe=spawn('unit','maw',1,1500,1400);rebuildGrid();updateBlasts(4);assert.ok(foe.dead);
});
check('carriers reserve supply once, launch, recall and clean up with their parent',()=>{
  for(const f of Object.keys(FACTIONS)){
    const owner=reset(f),yard=station(FACTIONS[f].roles.yard);
    const before=supply(0).used;
    assert.equal(beginProject(yard,'carrier'),undefined);assert.equal(supply(0).used,before+8);
    finishProject(yard);assert.equal(supply(0).used,before+8);
    const u=G.ents.find(e=>e.carrier);owner.tech.add('deck');
    spawn('unit','cruiser',1,u.x+240,u.y);rebuildGrid();
    for(let i=0;i<6;i++){G.time++;carrierTick(u,1);}
    assert.equal(u.wing.length,6);assert.equal(supply(0).used,before+8);
    u.recall=true;carrierTick(u,.2);assert.ok(u.wing.every(id=>!getEnt(id)));
    u.recall=false;G.time+=13;carrierTick(u,.2);assert.equal(u.wing.length,1);
    kill(u);assert.ok(u.wing.every(id=>!getEnt(id)));
  }
});
check('subsystem failures affect movement and firing, repairs restore both',()=>{
  const u=spawn('unit','cruiser',0,1200,1200),foe=spawn('unit','maw',1,960,1200);
  u.angle=0;p.tech.add('teams');damage(u,190,foe);
  assert.equal(speedOf(u),u.def.speed*.45);assert.equal(u.driveOut,G.time+4.5);
  foe.x=1400;damage(u,80,foe);assert.equal(u.gunOut,G.time+3);
  fire(u,foe);assert.equal(G.shots.length,0);u.hp=u.maxHp;combatSystems(u,.25);
  assert.equal(speedOf(u),u.def.speed);fire(u,foe);assert.equal(G.shots.length,1);
  kill(u);const parts=G.ents.filter(e=>e.type==='wreck');assert.equal(parts.length,3);
  assert.equal(parts.reduce((n,w)=>n+w.amount,0),Math.round(UNITS.cruiser.cost.ore*WRECK_VALUE));
  assert.ok(G.blasts.some(b=>b.kind==='rupture'));assert.ok(G.fx.some(f=>f.type==='escape'));
});
check('boarding checks range through completion and clears friendly targeting',()=>{
  const u=spawn('unit','cruiser',0,1200,1200),t=spawn('unit','cutter',1,1310,1200);
  station('shipyard',1150);rebuildGrid();
  assert.equal(refitShip(u,'marines'),undefined);assert.ok(boardShip(u,t));t.hp=20;
  assert.equal(boardShip(u,t),undefined);t.x+=300;updateBoarding(u);assert.equal(u.boarding,null);
  t.x=1320;assert.equal(boardShip(u,t),undefined);
  const v=spawn('unit','fighter',0,1200,1210);cmdAttack([v],t);
  G.shots.push({tid:t.id,owner:0});G.time+=4;updateBoarding(u);
  assert.equal(t.owner,0);assert.equal(v.order,null);assert.ok(G.shots[0].done);assert.ok(boardShip(u,t));
});
check('Caravan arrays and Marrow adaptations provide distinct non-stacking effects',()=>{
  reset('caravan');const b=station('chartroom'),v=spawn('unit','cutter',0,1210,1200),t=spawn('unit','maw',1,1300,1200);
  rebuildGrid();b.mega='chrono';updateAura(b,.25);assert.ok(speedOf(v)>v.def.speed);assert.ok(t.delayed>G.time);
  b.mega='mantle';updateAura(b,.25);assert.ok(hidden(v));
  b.mega='vortex';assert.equal(activateStructure(b,1300,1200),undefined);assert.equal(G.front.gravity.length,1);
  reset('marrow');const c=station('cradle'),u=spawn('unit','maw',0,1200,1310),foe=spawn('unit','fighter',1,1310,1200);
  rebuildGrid();c.mega='evolution';updateAura(c,.25);const health=u.hp;updateAura(c,.25);assert.equal(u.hp,health);
  c.mega='infestation';updateAura(c,.25);infectionTick(foe,.25);assert.equal(foe.hp,foe.maxHp-3);
  c.mega='planet';u.hp-=30;updateAura(c,1);assert.equal(u.hp,health-16);
  const yard=station('cradle',1510);assert.equal(beginProject(yard,'hive'),undefined);finishProject(yard);
  assert.ok(G.ents.some(e=>e.hive&&e.carrier));assert.ok(beginProject(yard,'hive'));
});
check('ordered formations rotate and spread without changing who receives each slot',()=>{
  const us=Array.from({length:8},(_,i)=>spawn('unit','fighter',0,300+i*20,300));
  p.pattern='Ring';const nearSlots=formation(us,900,900);
  p.spacing=2;p.facing=Math.PI/2;
  const slots=formation(us,900,900);assert.ok(Math.abs(slots[0].x-900)<.01);
  assert.ok(Math.abs(dist(slots[0],slots[1])-2*dist(nearSlots[0],nearSlots[1]))<.001);
  p.pattern='Column';cmdMove(us,900,900,false);assert.ok(us.every(u=>Math.abs(u.order.y-900)<.01));
});
check('all seven hazards warn, resolve and respect disabled events',()=>{
  G.suns=[{x:1200,y:1200}];G.time=5000;fieldHazards(.25);assert.equal(G.front.hazard,null);
  for(const kind of Object.keys(cosmic)){
    const h=forecastHazard(kind);assert.ok(h.at>G.time);assert.equal(h.kind,kind);
    const u=spawn('unit','sovereign',0,kind==='rogue'?G.size*.5:h.x+12,h.y+8);
    rebuildGrid();const hp=u.hp;advanceHazard(h,.1);assert.equal(u.hp,hp);
    G.time=h.at+h.duration*.25;advanceHazard(h,.2);
    if(kind==='nova'){assert.ok(u.hp<hp);const once=u.hp;advanceHazard(h,.2);assert.equal(u.hp,once);}
    if(kind==='neutron'){
      combatSystems(u,.25);assert.ok(u.offUntil>G.time);assert.equal(speedOf(u),0);
      const late=spawn('unit','fighter',0,h.x,h.y);rebuildGrid();
      G.time+=.25;advanceHazard(h,.25);assert.ok(late.offUntil<=G.time);
      G.time=h.at+6;advanceHazard(h,.25);assert.ok(u.hp<hp);
    }
    G.time=h.at+h.duration+.01;assert.ok(advanceHazard(h,.1));
  }
  assert.equal(G.ents.filter(e=>e.type==='wreck').length,3);
});
check('assembly and breakup partition every triangle exactly once without duplicating vertices',()=>{
  const m=new THREE.Mesh(new THREE.BoxGeometry(2,1,1,12,1,1),new THREE.MeshStandardMaterial());
  const groups=cutSections(m),parts=groups.flatMap(g=>g.children);
  assert.equal(groups.length,6);assert.ok(groups.every(g=>g.children.length));
  assert.equal(parts.reduce((n,s)=>n+s.geometry.index.count,0),m.geometry.index.count);
  assert.ok(parts.every(s=>s.geometry.attributes.position===m.geometry.attributes.position));
});

check('Slipstream relays increase jump range and shorten the next recharge',()=>{
  const owner=reset('caravan'),u=spawn('unit','cutter',0,1200,1200);
  UI.sel=[u];
  const jump=x=>{UI.mode={action:'jump'};targetOperation(x,1200);};
  jump(2400);assert.equal(u.x,1200);
  owner.tech.add('signature');jump(2400);
  assert.equal(u.x,2400);assert.equal(owner.jumpAt,G.time+40);
  jump(1200);assert.equal(u.x,2400);
  G.time+=40;jump(1200);assert.equal(u.x,1200);
});
check('Living armor heals permanent Marrow warships only after combat',()=>{
  const owner=reset('marrow'),u=spawn('unit','maw',0,1200,1200);
  u.hp-=40;u.lastHit=G.time;
  const damaged=u.hp;owner.tech.add('signature');
  G.time+=5;combatSystems(u,1);assert.equal(u.hp,damaged);
  G.time+=2;combatSystems(u,1);assert.equal(u.hp,damaged+.006*u.maxHp);
  u.def={...u.def,temp:true};u.hp=damaged;combatSystems(u,1);assert.equal(u.hp,damaged);
});
