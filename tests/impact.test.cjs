'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const THREE=require('../lib/three.min.js');
const ctx=vm.createContext({assert,THREE,console,modelScale:()=>1.6,finishSurface(){},objs:new Map(),reducedMotion:{matches:false}});
for(const file of ['config','research','game','features','events','ai','production','frontier','warfare','operations','impact','audio'])
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',file+'.js'),'utf8'),ctx,{filename:file+'.js'});
function run(name,body){
  test(name,()=>vm.runInContext('('+body.toString()+')()',ctx));
}
vm.runInContext(`
function battle(){
  newGame({map:'small',ai:1,faction:'charter',aiFaction:'charter',seed:418,difficulty:'normal',gen:{events:'off'}});
  G.ents=[];G.byId.clear();G.fx=[];G.time=30;rebuildGrid();
  const p=G.players[1],s=p.ai;
  const base=(owner,x,y)=>{const b=spawn('building','command',owner,x,y);setBuildingFields(b,true);return b;};
  const home=base(1,800,800),t=base(0,3300,3300);
  const fleet=Array.from({length:14},(_,i)=>spawn('unit','fighter',1,976+i,976));
  const think=()=>{rebuildGrid();aiFleet(p,home,fleet,[home]);};
  return {home,t,p,s,fleet,think,base};
}
`,ctx);
run('fleets need a real local force, not a fixed grace timer or one capital ship',()=>{
  const {fleet,s,think}=battle();
  fleet[0].x=2020;G.time=1500;think();assert.equal(s.attacking,false);
  fleet[0].x=970;G.time=30;think();assert.ok(s.attacking);
  assert.equal(s.sortie.ids.size,12);
  assert.equal(fleet.filter(u=>u.order?.type==='amove').length,12);
  const b=battle();b.fleet.length=0;
  b.fleet.push(spawn('unit','sovereign',1,880,880));b.s.wave=5;b.think();
  assert.ok(!b.s.attacking);
});
run('reinforcements stage at home and depleted sorties regroup',()=>{
  const {fleet,s,think,home}=battle();
  fleet[13]=spawn('unit','frigate',1,998,980);think();
  const squad=fleet.filter(u=>s.sortie.ids.has(u.id));
  assert.ok(squad.every(u=>speedOf(u)===UNITS.frigate.speed));
  const next=spawn('unit','fighter',1,home.x,home.y);fleet.push(next);think();
  assert.ok(!s.sortie.ids.has(next.id));assert.equal(next.order.type,'move');
  assert.ok(dist(next.order,home)<400);
  for(const u of squad.slice(0,9))fleet.splice(fleet.indexOf(u),1);
  think();assert.ok(!s.attacking);
  for(const u of squad.slice(9)){
    assert.equal(u.order.type,'move');assert.equal(speedOf(u),u.def.speed);
  }
});
run('a raid calls the fleet home and a scouted defense changes the target',()=>{
  const {p,s,home,t,fleet,base,think}=battle();
  const other=base(0,3400,3300);think();
  assert.equal(s.target,t.id);p.alert={time:G.time,x:820,y:820};think();
  assert.ok(!s.attacking);
  other.y=1780;other.x=4150;
  fleet[0].x=t.x;fleet[0].y=t.y;
  spawn('unit','sovereign',0,t.x,t.y);rebuildGrid();aiIntel(p,fleet,[home]);
  assert.equal(aiPickTarget(p,home).id,other.id);
});
run('moving cannon rim follows its joint and Marrow ports alternate on the animated jaws',()=>{
  battle();
  const model=new THREE.Group(),joint=new THREE.Mesh(new THREE.BoxGeometry(2,.1,.1));
  joint.name='slide';model.add(joint);measureGun('sovereign',model);
  model.userData.slide=joint;model.position.set(80,17,10);model.rotation.y=-Math.PI/2;
  joint.position.x=-.15;model.updateMatrixWorld(true);
  const ship=spawn('unit','sovereign',1,80,10);objs.set(ship.id,model);
  const m=muzzlePoint(ship);
  assert.ok(Math.abs(m.y-10.85)<1e-5);assert.equal(m.h,17);
  const maw=spawn('unit','maw',1,80,10),o=new THREE.Group();objs.set(maw.id,o);
  o.position.set(80,21,10);poseMounts(o,maw);o.updateMatrixWorld(true);
  const left=muzzlePoint(maw,0),right=muzzlePoint(maw,1);
  assert.ok(left.x>maw.x&&left.y<maw.y&&right.y>maw.y);
  maw.firedAt=G.time;poseMounts(o,maw);o.updateMatrixWorld(true);
  assert.notEqual(muzzlePoint(maw,0).x,left.x);
});
run('rock fracture is visual only, emitted once, and skips quiet removals',()=>{
  battle();const before=G.rand;let calls=0;
  for(const type of ['ore','crystal','iridium','basalt']){
    const a=spawn('asteroid',type,-1,1440,1210);
    G.rand=()=>{calls++;return before();};kill(a);kill(a);G.rand=before;
    assert.equal(G.fx.filter(f=>f.type==='shatter'&&f.rock===type).length,1);
  }
  kill(spawn('asteroid','ore',-1,500,500),'quiet');
  assert.equal(G.fx.length,4);assert.equal(calls,0);
  assert.equal(G.blasts.length,0);
});
run('Sovereign arrival, gun and impact have distinct finite bass-rich sounds',()=>{
  const {t}=battle(),u=spawn('unit','sovereign',1,t.x-300,t.y);
  fire(u,t);updateShots(1.2);prepareCues();
  const cues=G.fx.map(effectSound);
  for(const name of ['arrival','cannon','siege'])assert.ok(cues.includes(name));
  for(const data of samples.values())assert.ok(data.every(v=>Number.isFinite(v)&&Math.abs(v)<=1));
  function bass(name){
    let low=0,energy=0;
    for(const x of samples.get(name)){low+=(x-low)*.019;energy+=low*low;}
    return energy;
  }
  assert.ok(bass('siege')>bass('explosion')*3);
  assert.ok(bass('arrival')>bass('launch')*3);
  assert.ok(bass('cannon')>bass('plasma')*2);
});

run('an intact group exploits a nearby breach without calling in new ships',()=>{
  const {p,t,s,base,think,fleet}=battle(),other=base(0,3540,3380);
  think();assert.equal(s.target,t.id);
  const ids=s.sortie.ids;
  for(const u of fleet)if(ids.has(u.id)){u.x=t.x-160;u.y=t.y;}
  kill(t,'quiet');const next=spawn('unit','fighter',p.id,800,800);fleet.push(next);think();
  assert.equal(s.target,other.id);assert.equal(s.sortie.ids,ids);assert.ok(!ids.has(next.id));
});
