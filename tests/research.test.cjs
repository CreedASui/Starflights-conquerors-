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
    p.rp=1800;p.res={ore:2000,crystal:2000};
    const worker=G.ents.find(u=>u.type===F.worker&&u.owner===0);
    const order=()=>f==='caravan'? cmdTrain(h,a.id+'_p') :cmdBuild(worker,a.id,h.x+110,h.y);
    assert(order());assert.equal(p.res.ore,2000);
    assert(researchBuy(p,b.id));assert(researchBuy(p,e.id));assert.equal(p.rp,1800);
    assert.equal(researchBuy(p,a.id),null);assert(researchBuy(p,a.id));assert.equal(p.rp,1650);
    assert.deepEqual([a.cost,b.cost,c.cost,d.cost,e.cost],[150,350,150,350,700]);
    if(f!=='marrow')assert.equal(order(),null);
    else {
      const rock=G.ents.find(x=>x.type==='ore'&&dist(h,x)<360&&!placeError(a.id,x.x,x.y,0,worker));
      assert.equal(cmdBuild(worker,a.id,rock.x,rock.y),null);
    }
    // one income station per headquarters: a second order is refused and costs nothing
    const paid={...p.res}, limit=new RegExp('^Only one '+BUILDINGS[a.id].name+' per '+BUILDINGS[F.hq].name+'$');
    const other=G.ents.find(u=>u.type===F.worker&&u.owner===0&&u!==worker);
    if(f==='caravan')assert.match(cmdTrain(h,a.id+'_p'),limit);
    else if(f==='charter')assert.match(cmdBuild(other,a.id,h.x-110,h.y),limit);
    else {
      const rock=G.ents.find(x=>x.type==='ore'&&canHost(x)&&dist(h,x)<600&&!placeError('spine',x.x,x.y,0,other));
      assert.match(cmdBuild(other,a.id,rock.x,rock.y),limit);
    }
    assert.deepEqual(p.res,paid);
    for(const node of [c,d,b])assert.equal(researchBuy(p,node.id),null);
    assert.equal(p.rp,800);
    const place=(owner,t,x,y)=>{const z=spawn('building',t,owner,x,y);setBuildingFields(z,true);return z;};
    const lab=place(0,F.roles.lab,(r.x+h.x)/2,(r.y+h.y)/2);
    const refresh=()=>{rebuildGrid();updatePower();refreshNetwork();};
    refresh();assert(lab.linked&&h.linked);assert.equal(r.collector,lab);assert.equal(p.rpRate,2.5);
    updateResearch(2);assert.equal(p.rp,805);
    const rival=place(1,F.hq,r.x+70,r.y);
    refresh();assert(r.contested);assert.equal(p.rpRate,1.7);
    rival.dead=true;lab.switchT=2;refresh();assert(!h.linked);assert.equal(p.rpRate,.2);
    // the last node ends research income: points stop piling up
    lab.switchT=0;refresh();assert.equal(p.rpRate,2.5);
    assert.equal(researchBuy(p,e.id),null);assert.equal(p.rp,105);
    updateResearch(2);assert.equal(p.rp,105);assert.equal(p.rpRate,0);
    refresh();assert.equal(p.rpRate,0);h.queue=[F.worker];h.prodT=0;updateBuilding(h,1);
    assert.equal(h.prodT,1.25);
    // labs do not stack: the best one pays in full, the next two a quarter point each, any more nothing
    p.tech.delete(e.id);
    const lab2=place(0,F.roles.lab,h.x-120,h.y+120), lab3=place(0,F.roles.lab,h.x+120,h.y+120), lab4=place(0,F.roles.lab,h.x,h.y+230);
    refresh();
    assert.equal(lab.researchRate,1.5);assert.equal(lab2.researchRate,.25);assert.equal(lab3.researchRate,.25);assert.equal(lab4.researchRate,0);
    assert.equal(p.rpSources.labs,2);assert.equal(p.rpRate,3);
    lab.switchT=2;refresh();assert.equal(p.rpSources.labs,2);         // the next lab takes over the full rate, the fourth one now counts
    lab.switchT=0;lab2.dead=lab3.dead=lab4.dead=true;p.tech.add(e.id);refresh();
    lab.dead=true;refresh();assert(!h.linked && !r.collector);
    const industry=place(0,a.id,h.x+100,h.y);
    refresh();assert(industry.linked);
    const start={...p.res};
    updateResearchStation(industry,p,2);
    for(const key of ['ore','crystal']) {
      assert.equal(p.res[key],start[key]+2*(industry.def.income[key]||0));
    }
    // a second one stands but does not pay until there is a second headquarters
    const extra=place(0,a.id,h.x+100,h.y-120);
    refresh();assert(extra.linked&&industry.paying&&!extra.paying);
    const idle={...p.res};
    updateResearchStation(extra,p,2);assert.deepEqual(p.res,idle);
    const hq2=place(0,F.hq,h.x+260,h.y+260);
    refresh();assert(industry.paying&&extra.paying);
    hq2.dead=extra.dead=true;refresh();assert(industry.paying);
    h.switchT=2;refresh();assert(!industry.linked&&!industry.paying);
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
    // Bores never claim a research asteroid; another Marrow station grown in the same rock does
    if(f==='marrow') {
      const site=G.relics[0], host=G.ents.find(x=>x.kind==='asteroid'&&canHost(x)&&dist(x,site)<=RESEARCH_RANGE);
      const bore=place(1,'bore',host.x,host.y);
      rebuildGrid();refreshNetwork();assert(stationOnline(bore)&&!site.collector&&!site.contested);
      bore.dead=true;const spine=place(1,'spine',host.x,host.y);
      rebuildGrid();refreshNetwork();assert.equal(site.collector,spine);
      game(f);
    }
    for(let i=0;i<30*330;i++)stepGame(1/30);
    assert(G.players[1].tech.size>=1);
    if(f==='marrow')assert(G.players[1].rpSources.rocks>0);
    assert(G.players.every(q=>Number.isFinite(q.res.ore+q.res.crystal+q.rp)));
    console.log(f,'passed');
  }
}
