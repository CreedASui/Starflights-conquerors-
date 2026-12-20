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

  /* ---- orders and dead ends ---- */
  const game=(faction,aiFaction='charter')=>{
    newGame({map:'medium',seed:3,ai:1,faction,aiFaction,difficulty:'normal',gen:{events:'off'}});
    G.players[1].isAI=false;G.revealAll=true;
    const p=G.players[0];p.res={ore:5000,crystal:5000,iridium:100};
    return p;
  };
  const run=sec=>{for(let i=0;i<Math.round(sec*30);i++)stepGame(1/30);};
  const mine=(pid,type)=>G.ents.filter(e=>e.owner===pid&&!e.dead&&(!type||e.type===type));
  const station=(type,owner,x,y)=>{const b=spawn('building',type,owner,x,y);setBuildingFields(b,true);b.powered=true;return b;};

  // over the supply cap: station-ships (0 supply) and a first worker can still be ordered, warships cannot
  let p=game('caravan'), hq=mine(0,'ark')[0];
  for(let i=0;i<12;i++)spawn('unit','cutter',0,hq.x+300+i*30,hq.y+300);
  const yard=station('foundry',0,hq.x+200,hq.y-200);
  run(1);
  assert.ok(supply(0).used>supply(0).cap);
  assert.equal(cmdTrain(hq,'hauler_p'),null);
  assert.match(cmdTrain(hq,'tug'),/supply/);          // it still has Tugs
  assert.match(cmdTrain(yard,'cutter'),/supply/);
  kill(hq);run(2);                                   // the Ark is gone: the Foundry can replace it even at 0 cap
  assert.equal(supply(0).cap,0);
  assert.equal(cmdTrain(yard,'ark_p'),null);
  p=game('marrow');hq=mine(0,'heartrock')[0];
  run(30);
  for(let i=0;i<20;i++)spawn('unit','leech',0,hq.x+300+i*30,hq.y+300);
  run(1);
  assert.ok(supply(0).used>supply(0).cap);assert.equal(mine(0,'grub').length,0);
  assert.equal(cmdTrain(hq,'grub'),null);             // one Grub to grow the next station...
  assert.match(cmdTrain(hq,'grub'),/supply/);         // ...but no second one
  p=game('charter');hq=mine(0,'command')[0];
  for(let i=0;i<12;i++)spawn('unit','frigate',0,hq.x+300+i*30,hq.y+300);
  run(1);
  assert.match(cmdTrain(hq,'miner'),/supply/);
  for(const u of mine(0,'miner'))kill(u,'quiet');
  run(.1);
  assert.equal(cmdTrain(hq,'miner'),null);

  // no harvester, none on order and too poor for one: the headquarters hands out one free miner, and no more
  cmdCancelLast(hq);p.res.ore=10;
  run(1.1);
  let miners=mine(0,'miner');
  assert.equal(miners.length,1);assert.equal(p.res.ore,10);assert.equal(miners[0].order.type,'harvest');
  run(3);assert.equal(mine(0,'miner').length,1);
  kill(miners[0],'quiet');p.res.ore=60;run(1.1);assert.equal(mine(0,'miner').length,0);       // it can pay for one itself
  p.res.ore=50;assert.equal(cmdTrain(hq,'miner'),null);run(1.1);assert.equal(mine(0,'miner').length,0);   // one is on order
  cmdCancelLast(hq);assert.equal(p.res.ore,50);

  // a braced ship obeys an attack-move or attack order given afterwards, and holds if it braced under the order
  const fr=spawn('unit','frigate',0,hq.x+900,hq.y);
  run(.1);cmdAbility([fr],'brace');run(3);assert.ok(fr.braced);
  let x0=fr.x;cmdMove([fr],fr.x+600,fr.y,true);run(10);
  assert.ok(!fr.braced);assert.ok(fr.x-x0>400);
  cmdStop([fr]);run(.1);
  cmdMove([fr],fr.x+900,fr.y,true);run(1);cmdAbility([fr],'brace');run(3);
  x0=fr.x;run(4);assert.ok(fr.braced);assert.equal(fr.x,x0);assert.equal(fr.order.type,'amove');
  const prey=station('refinery',1,fr.x+700,fr.y);
  cmdStop([fr]);cmdAttack([fr],prey);run(8);
  assert.ok(!fr.braced);assert.ok(prey.hp<prey.maxHp);

  // a heavy hull sent through the notch between two touching rocks works its way round instead of wedging
  p=game('caravan');
  const cx=G.size/2, cy=G.size/2;
  for(const e of G.ents)if(e.kind==='asteroid'&&Math.hypot(e.x-cx,e.y-cy)<700)kill(e);
  run(.1);
  const rockA=spawn('asteroid','ore',-1,cx,cy-35), rockB=spawn('asteroid','ore',-1,cx,cy+35);
  assert.ok(rockA.r*2+22*2>70&&70>rockA.r*2);         // the gap is narrower than the hull
  const wj=spawn('unit','windjammer',0,cx-300,cy);
  run(.1);cmdMove([wj],cx+400,cy,false);
  run(14);
  assert.equal(wj.order,null);assert.ok(Math.hypot(wj.x-(cx+400),wj.y-cy)<6);
  // a spot it cannot reach (the notch itself) ends the order instead of holding it forever
  cmdMove([wj],cx,cy,false);
  run(25);
  assert.equal(wj.order,null);

  // a rival left with nothing but a spent Bore husk (and a Grub) is out; with no Grub or hive even a live Bore is
  game('charter','marrow');
  run(40);
  for(const e of mine(1))if(e.type!=='bore')kill(e,'quiet');
  const bores=mine(1,'bore');assert.ok(bores.length>0);
  for(const b of bores.slice(1))kill(b,'quiet');
  const grub=spawn('unit','grub',1,bores[0].x+200,bores[0].y);
  run(2);assert.ok(G.players[1].alive);
  kill(getEnt(bores[0].host));
  assert.ok(bores[0].husk&&!bores[0].dead);
  run(2);assert.ok(!G.players[1].alive);assert.deepEqual(G.over,{win:true});assert.ok(grub.dead);
  game('charter','marrow');
  run(40);
  for(const e of mine(1))if(e.type!=='bore')kill(e,'quiet');
  assert.ok(mine(1,'bore').length>0);
  run(2);assert.ok(!G.players[1].alive);              // Bores alone can never hatch another Grub

  // a Caravan whose only station is its Ark, packed and under way, is still in; a lone Hauler or Solar Array is not
  game('charter','caravan');
  run(1);
  const ark=mine(1,'ark')[0];
  for(const e of mine(1))if(e!==ark)kill(e,'quiet');
  assert.equal(cmdAbility([ark],'anchor'),null);run(ABILITIES.anchor.weighTime+1);
  assert.equal(ark.type,'ark_p');cmdMove([ark],ark.x+400,ark.y);run(3);
  assert.ok(G.players[1].alive);
  const hauler=spawn('unit','hauler_p',1,ark.x+200,ark.y);spawn('unit','tug',1,ark.x+260,ark.y);
  kill(ark,'quiet');run(2);
  assert.ok(!G.players[1].alive);assert.ok(hauler.dead);
  game('caravan','charter');
  run(1);
  for(const e of mine(1))kill(e,'quiet');
  station('solar',1,G.size/2,G.size/2);
  run(2);assert.ok(!G.players[1].alive);
  game('caravan','charter');
  run(1);
  for(const e of mine(1))if(e.type!=='miner')kill(e,'quiet');      // miners can still build a new Command Station
  station('solar',1,G.size/2,G.size/2);
  run(2);assert.ok(G.players[1].alive);
  // a player who lost all production but keeps stations and a fleet fights on; once the fleet is gone, they are out
  game('charter','charter');
  run(1);
  const solar=station('solar',0,G.size/2,G.size/2), fleet=[0,1,2].map(i=>spawn('unit','frigate',0,G.size/2+200+i*40,G.size/2));
  for(const e of mine(0))if(e!==solar&&!fleet.includes(e))kill(e,'quiet');
  run(2);assert.ok(G.players[0].alive);assert.equal(G.over,null);
  for(const u of fleet)kill(u,'quiet');
  run(2);assert.ok(!G.players[0].alive);assert.deepEqual(G.over,{win:false});
}
