'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {test}=require('node:test');
const ctx=vm.createContext({assert:require('node:assert/strict'),console});
for(const f of ['config','research','game','features','events','ai','production']){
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
scenario('production forecasts track active work, bonuses and power interruptions',()=>{
  b.queue=['fighter','frigate'];b.prodT=3;
  const work=UNITS.fighter.buildTime-3;
  assert.deepEqual(queueTimes(b),[work,work+UNITS.frigate.buildTime]);
  b.boost=b.oc=b.linked=true;p.tech.add('network');
  const speed=1.2*ABILITIES.overcharge.rate*1.25;
  const eta=queueTimes(b)[0];assert.equal(eta,work/speed);
  updateBuilding(b,1);
  assert.ok(Math.abs(queueTimes(b)[0]-eta+1)<1e-8);
  b.powered=false;const paused=b.prodT;updateBuilding(b,2);assert.equal(b.prodT,paused);
  assert.match(trainBlocker(b,'fighter'),/power/);
  b.powered=true;updateBuilding(b,eta-1+.001);
  assert.equal(b.queue[0],'frigate');assert.equal(b.prodT,0);
  assert.equal(buildClock(59.2),'1:00');assert.equal(buildClock(121),'2:01');
});
scenario('moving an order preserves progress, cancellation returns exact resources and supply',()=>{
  const start={...p.res},used=supply(0).used;
  for(const key of ['fighter','frigate','cruiser'])assert.equal(cmdTrain(b,key),null);
  b.prodT=5;cmdMakeNext(b,2);
  assert.deepEqual(b.queue,['fighter','cruiser','frigate']);assert.equal(b.prodT,5);
  cmdCancelAt(b,1);
  assert.equal(p.res.iridium,start.iridium);assert.equal(b.prodT,5);
  assert.equal(supply(0).used,used+3);
  cmdCancelAt(b,0);assert.equal(b.prodT,0);assert.deepEqual(b.queue,['frigate']);
  cmdCancelAt(b,-1);cmdCancelAt(b,1);assert.equal(b.queue.length,1);
  cmdCancelLast(b);assert.deepEqual(p.res,start);assert.equal(supply(0).used,used);
});
scenario('queue limits and requirements match command validation without spending on preview',()=>{
  const credits=p.res.ore;
  assert.equal(trainBlocker(b,'fighter'),null);assert.equal(p.res.ore,credits);
  b.built=false;assert.match(trainBlocker(b,'fighter'),/construction/);b.built=true;
  b.queue=Array(MAX_QUEUE).fill('fighter');
  assert.match(trainBlocker(b,'fighter'),/full/);
  assert.equal(productionTarget([b,lab]),lab);
  lab.powered=false;assert.equal(productionTarget([b,lab]),b);
  b.queue=[];p.res.iridium=0;assert.match(trainBlocker(b,'cruiser'),/iridium/);
  assert.match(trainBlocker(b,'fighter',{used:10,cap:10}),/supply/);
});
