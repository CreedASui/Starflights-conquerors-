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
    for(const [type,cost] of [[role.heavy,8],[role.supreme,32]]){
      p.res={ore:9000,crystal:9000,iridium:cost-1};
      assert.match(cmdTrain(yard,type),/iridium/);
      p.res.iridium++;
      assert.equal(cmdTrain(yard,type),null);
      assert.equal(p.res.iridium,0);
      cmdCancelLast(yard);
      assert.equal(p.res.iridium,cost);
    }
  }
}
