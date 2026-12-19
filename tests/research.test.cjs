'use strict';
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const ctx = vm.createContext({assert:require('node:assert/strict'), console});
for (const file of ['config','research','game','features','events','ai']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',file+'.js'),'utf8'),ctx,{filename:file+'.js'});
}
vm.runInContext('('+checks.toString()+')()',ctx);
function checks() {
  const game=(faction,seed=418,map='small',ai=1) => newGame({map,ai,seed,difficulty:'normal',faction,aiFaction:faction,gen:{events:'off'}});
  for (const f in FACTIONS) {
    for (const s of [1,2,99,4321]) {
      game(f,s,'colossal',7);
      assert(G.starts.every(h=>G.relics.some(r=>dist(h,r)<460 && dist(h,r)>225)));
    }
    game(f);
    const p=G.players[0], F=FACTIONS[f], h=G.ents.find(b=>b.owner===0 && b.type===F.hq);
    const r=G.relics[0], [a,b,c,d,e]=researchTree(p);
    assert.equal(p.rpRate,.2);assert(!canHost(r)&&!minable(r));
    assert(researchBuy(p,a.id));assert.equal(p.rp,0);
    p.rp=500;p.res={ore:2000,crystal:2000};
    const worker=G.ents.find(u=>u.type===F.worker&&u.owner===0);
    const order=()=>f==='caravan'? cmdTrain(h,a.id+'_p') :cmdBuild(worker,a.id,h.x+110,h.y);
    assert(order());assert.equal(p.res.ore,2000);
    assert(researchBuy(p,b.id));assert(researchBuy(p,e.id));assert.equal(p.rp,500);
    assert.equal(researchBuy(p,a.id),null);assert(researchBuy(p,a.id));assert.equal(p.rp,460);
    if(f!=='marrow')assert.equal(order(),null);
    else {
      const rock=G.ents.find(x=>x.type==='ore'&&dist(h,x)<360&&!placeError(a.id,x.x,x.y,0,worker));
      assert.equal(cmdBuild(worker,a.id,rock.x,rock.y),null);
    }
    for(const node of [c,d,b,e])assert.equal(researchBuy(p,node.id),null);
    assert.equal(p.rp,70);
    const place=(owner,t,x,y)=>{const z=spawn('building',t,owner,x,y);setBuildingFields(z,true);return z;};
    const lab=place(0,F.roles.lab,(r.x+h.x)/2,(r.y+h.y)/2);
    const refresh=()=>{rebuildGrid();updatePower();refreshNetwork();};
    refresh();assert(lab.linked&&h.linked);assert.equal(r.collector,lab);assert.equal(p.rpRate,2.5);
    updateResearch(2);assert.equal(p.rp,75);
    const rival=place(1,F.hq,r.x+70,r.y);
    refresh();assert(r.contested);assert.equal(p.rpRate,1.7);
    rival.dead=true;lab.switchT=2;refresh();assert(!h.linked);assert.equal(p.rpRate,.2);
    lab.switchT=0;refresh();h.queue=[F.worker];h.prodT=0;updateBuilding(h,1);
    assert.equal(h.prodT,1.25);
    lab.dead=true;refresh();assert(!h.linked && !r.collector);
    const industry=place(0,a.id,h.x+100,h.y);
    refresh();assert(industry.linked);
    const start={...p.res};
    updateResearchStation(industry,p,2);
    for(const key of ['ore','crystal']) {
      assert.equal(p.res[key],start[key]+2*(industry.def.income[key]||0));
    }
    h.switchT=2;refresh();assert(!industry.linked);
    const offline={...p.res};
    updateResearchStation(industry,p,2);
    assert.deepEqual(p.res,offline);
    h.switchT=0;
    const repair=place(0,c.id,h.x-90,h.y);
    worker.x=h.x;worker.y=h.y+60;
    worker.hp=1;h.hp=Math.floor(h.maxHp/2);
    const shipHP=worker.hp, stationHP=h.hp, heal=repair.def.mend/2;
    refresh();updateResearchStation(repair,p,.5);
    assert.equal(worker.hp,shipHP+(f==='marrow'?0:heal));
    assert.equal(h.hp,stationHP+(f==='marrow'?heal:0));
    game(f);assert.equal(G.players[0].tech.size,0);assert.equal(G.players[0].rp,0);
    for(let i=0;i<30*225;i++)stepGame(1/30);
    assert(G.players[1].tech.size>=1);
    assert(G.players.every(q=>Number.isFinite(q.res.ore+q.res.crystal+q.rp)));
    console.log(f,'passed');
  }
}
