'use strict';
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const ctx = vm.createContext({assert:require('node:assert/strict'), console});
for (const file of ['config','research','game','features','events','ai']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',file+'.js'),'utf8'),ctx,{filename:file+'.js'});
}
vm.runInContext('('+checks.toString()+')()',ctx);
function checks() {
  newGame({map:'small',seed:418,ai:1,faction:'charter',aiFaction:'marrow',difficulty:'normal',gen:{events:'off',suns:'none'}});
  const impl=EVENT_IMPL.flare, ev={type:'flare',state:'warn',t:1};
  assert.equal(impl.place(ev,()=>0),false);
  G.suns=[{x:800,y:800},{x:2400,y:2400}];
  assert.ok(impl.place(ev,()=>.75));
  assert.equal(ev.star,G.suns[1]);
  const unit=(x,y)=>spawn('unit','fighter',0,x,y);
  const safe=unit(1100,800), edge=unit(2400+EVENTS.flare.radius+1,2400), hot=unit(2700,2400);
  G.events=[ev];rebuildGrid();
  updateEvents(1);
  assert.equal(coronaRadius(ev.star),SUN.corona);
  for(let i=0;i<EVENTS.flare.pulses;i++){
    updateEvents(EVENTS.flare.period/2);
    assert.equal(coronaRadius(ev.star),EVENTS.flare.radius);
    const hp=hot.hp;
    updateCoronas(1/30);
    assert.ok(hot.hp<hp);
    assert.equal(safe.hp,safe.maxHp);
    assert.equal(edge.hp,edge.maxHp);
    updateEvents(EVENTS.flare.period/2);
    assert.equal(coronaRadius(ev.star),SUN.corona);
  }
  assert.equal(G.events.length,0);
  assert.equal(ev.star.pulse,undefined);
  for(const type of ['fighter','frigate','cruiser','cutter','harpooner','shard','leech']){
    const source=spawn('unit',type,0,1510,1600);
    const target=spawn('unit','cruiser',1,1610,1600);
    fire(source,target,1);
    assert.equal(source.firedAt,G.time);
    if(source.def.weapon==='laser'){
      assert.ok(G.fx.some(f=>f.source===type&&f.target===target.id));
      assert.ok(target.hp<target.maxHp);
    }else{
      assert.equal(G.shots.length,1);
      assert.equal(target.hp,target.maxHp);
      assert.equal(G.shots[0].source,type);
      updateShots(1);
      assert.equal(G.shots.length,0);
      assert.equal(target.hp,target.maxHp-source.def.dmg);
    }
  }
}
