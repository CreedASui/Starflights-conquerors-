'use strict';
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const ctx = vm.createContext({assert:require('node:assert/strict'), console});
for (const file of ['config','research','game','features','events','ai']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',file+'.js'),'utf8'),ctx,{filename:file+'.js'});
}
vm.runInContext('('+checks.toString()+')()',ctx);
function checks() {
  const game=(faction,seed=418,map='small',ai=1) => newGame({map,ai,seed,difficulty:'normal',faction,aiFaction:faction,gen:{events:'off'}});
  for(const f in FACTIONS){
    game(f);
    const p=G.players[0], F=FACTIONS[f], role=F.roles;
    const worker=G.ents.find(e=>e.owner===0&&e.type===F.worker);
    const seam=G.ents.find(e=>e.type==='iridium'&&dist(G.starts[0],e)<420);
    assert.equal(seam.amount,64);
    if(f==='marrow')assert.ok(!cmdBuild(worker,'bore',seam.x,seam.y));
    else cmdHarvest([worker],seam);
    let income=false;
    for(let i=0;i<9000;i++){
      stepGame(1/30);
      if(G.players[1].res.iridium>0)income=true;
      if(income && p.res.iridium>0)break;
    }
    assert.ok(income,f+' AI mining');
    assert.ok(p.res.iridium>0,f+' mining');
    const station=type=>{
      const b=spawn('building',type,0,worker.x,worker.y);
      setBuildingFields(b,true); b.powered=true;
      return b;
    };
    const yard=station(role.yard);
    station(role.lab);
    for(let i=0;i<6;i++)station(role.supply);
    // supreme units cannot be ordered in the opening minutes, whatever the bank
    p.res={ore:9000,crystal:9000,iridium:99};
    assert.ok(G.time<SUPREME_UNLOCK);
    assert.equal(trainLock(role.supreme),'Supreme units unlock at 10:00');
    assert.equal(cmdTrain(yard,role.supreme),'Supreme units unlock at 10:00');
    assert.equal(trainLock(role.heavy),null);
    assert.equal(p.res.iridium,99);
    G.time=SUPREME_UNLOCK;
    assert.equal(trainLock(role.supreme),null);
    for(const [type,cost] of [[role.heavy,8],[role.supreme,32]]){
      p.res={ore:9000,crystal:9000,iridium:cost-1};
      assert.match(cmdTrain(yard,type),/iridium/);
      p.res.iridium++;
      assert.equal(cmdTrain(yard,type),null);
      assert.equal(p.res.iridium,0);
      cmdCancelLast(yard);
      assert.equal(p.res.iridium,cost);
    }
    // veins are fixed sites: a black hole neither swallows nor carries them, Devour skips them, a surge never doubles them
    const vein=G.ents.filter(e=>e.type==='iridium').sort((l,r)=>dist(r,G.starts[0])-dist(l,G.starts[0]))[0];
    const hole={type:'blackhole',state:'active',x:vein.x-40,y:vein.y,x0:vein.x-40,y0:vein.y,x1:vein.x+40,y1:vein.y,rocks:[],spin:0,t:5,total:5};
    const left=vein.amount;
    rebuildGrid();EVENT_IMPL.blackhole.tick(hole,1/30);
    assert.ok(!vein.dead&&!vein.held);assert.equal(hole.rocks.length,0);
    const eater=spawn('unit','worldeater',0,vein.x+70,vein.y);eater.hp=100;
    for(const a of G.ents)if(a.kind==='asteroid'&&a!==vein&&dist(a,eater)<400)kill(a);
    rebuildGrid();
    assert.equal(cmdAbility([eater],'devour'),'No free asteroid in reach');
    assert.ok(!vein.dead);assert.equal(eater.hp,100);
    kill(eater,'quiet');
    const surge={type:'surge',state:'warn',x:vein.x,y:vein.y};
    EVENT_IMPL.surge.start(surge);
    assert.ok(!(vein.surgeUntil>G.time));
    vein.surgeUntil=G.time+999;                       // even if a vein were ever marked, deliveries stay 1:1
    if(f==='marrow'){
      const bore=spawn('building','bore',0,vein.x,vein.y);setBuildingFields(bore,true);bore.host=vein.id;vein.host=bore.id;
      const had=p.res.iridium;updateBuilding(bore,4);
      assert.ok(Math.abs((p.res.iridium-had)-(left-vein.amount))<1e-9);assert.ok(left-vein.amount>0);
    }else{
      const hauler=spawn('unit',F.worker,0,vein.x+vein.r+20,vein.y);
      hauler.order={type:'harvest',target:vein.id,phase:'mine',t:99,rtype:'iridium',x:vein.x,y:vein.y};
      updateUnit(hauler,1/30);
      assert.equal(hauler.carry,2);assert.equal(hauler.carryMult,1);assert.equal(vein.amount,left-2);
    }
  }
}
