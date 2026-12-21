'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {test}=require('node:test');
const ctx=vm.createContext({assert:require('node:assert/strict'),console});
for(const f of ['config','research','game','features','events','ai','production','frontier','warfare'])
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',f+'.js'),'utf8'),ctx);
function scenario(name,check){
  test(name,()=>vm.runInContext(`(()=>{
    newGame({map:'small',ai:1,seed:418,difficulty:'normal',faction:'charter',aiFaction:'marrow',gen:{events:'off'}});
    G.ents=[];G.byId.clear();G.suns=[];G.clouds=[];G.links=[];rebuildGrid();
    const u=spawn('unit','sovereign',0,1000,1000);
    const rock=(x,y,t='ore')=>spawn('asteroid',t,-1,x,y);
    const advance=(seconds,check=()=>{})=>{
      for(let i=0;i<seconds*30;i++){
        G.time+=1/30;rebuildGrid();updateUnit(u,1/30);separate(u);check();
      }
    };
    (${check})();
  })()`,ctx));
}
scenario('capital ships and AI routes pass straight through salvage',()=>{
  for(let i=0;i<9;i++)assert(minable(rock(1050+i*45,1000,i%2?'wreck':'hulk')));
  rebuildGrid();assert(aiPathClear(u,1650,1000));
  cmdMove([u],1650,1000,false);advance(16,()=>assert.equal(u.y,1000));
  assert(u.x>1640);
});
scenario('a supreme backs out of a U-shaped field and finishes its order',()=>{
  for(let y=840;y<=1160;y+=40)rock(1120,y);
  for(let x=920;x<1120;x+=40){rock(x,840);rock(x,1160);}
  cmdMove([u],1650,1000,false);
  advance(38,()=>{for(const o of G.ents)if(o!==u)assert(dist(u,o)>=u.r+o.r-.01);});
  assert(u.x>1640 && Math.abs(u.y-1000)<10);
});
scenario('normal moves fire without chasing across the three factions',()=>{
  for(const type of ['fighter','skiff','shard','sovereign','leviathan','worldeater','lancer','fuse','miner']){
    const ship=spawn('unit',type,0,1200,1200);
    const enemy=spawn('unit','cruiser',1,1200,1225);
    rebuildGrid();ship.acqT=0;cmdMove([ship],1800,1200,false);
    updateUnit(ship,1/30);
    assert.equal(ship.order.type,'move');assert(ship.x>1200);assert.equal(ship.y,1200);
    assert.equal(ship.firedAt===G.time,!['lancer','fuse','miner'].includes(type),type);
    assert(!ship.armT);enemy.dead=ship.dead=true;
  }
});
scenario('offline weapons stay silent, then engage without stopping',()=>{
  const enemy=spawn('unit','fighter',1,1000,1150);
  cmdMove([u],1850,1000,false);u.offUntil=1;advance(.8);
  assert.equal(u.firedAt,undefined);advance(.6);
  assert(u.firedAt>=1);assert.equal(u.aim,enemy.id);assert(u.moving);
});
scenario('a new order abandons a detour and a small ship fits the gap',()=>{
  rock(1150,1050);rock(1150,950);rebuildGrid();
  cmdMove([u],1600,1000,true);advance(.1);assert(u.nav.path.length);
  cmdMove([u],800,1000,false);assert.equal(u.nav,null);
  advance(5);assert(u.x<810);
  const scout=spawn('unit','fighter',0,1000,1000);
  cmdMove([scout],1600,1000,false);
  for(let i=0;i<120;i++){G.time+=1/30;updateUnit(scout,1/30);separate(scout);}
  assert(scout.x>1590);assert(Math.abs(scout.y-1000)<1);
});
scenario('hulk archive pauses under contest, awards once and never grants RP',()=>{
  const ev={x:u.x,y:u.y},impl=EVENT_IMPL.hulk;
  impl.start(ev);rebuildGrid();impl.tick(ev,8);
  const rival=spawn('unit','mite',1,u.x+100,u.y);
  rebuildGrid();impl.tick(ev,10);assert.equal(ev.hulk.study,8);
  rival.dead=true;impl.tick(ev,7);impl.tick(ev,30);
  assert.equal(G.players[0].archives,1);assert.equal(G.players[0].rp,0);
  assert(minable(ev.hulk));
});
scenario('surges spare rare ore and scrap, comet crystals cool in eight seconds',()=>{
  const a=rock(1100,1100),b=rock(1100,1200,'iridium'),c=rock(1100,1300,'wreck');
  EVENT_IMPL.surge.start({x:1100,y:1100});
  assert.equal(a.surgeUntil,G.time+120);assert(!b.surgeUntil&&!c.surgeUntil);
  const ev={x0:1600,x1:2600,y0:2100,y1:2100,dropped:0};
  rebuildGrid();EVENT_IMPL.comet.start(ev);ev.t/=2;EVENT_IMPL.comet.tick(ev);
  const crystal=G.ents.at(-1);assert.equal(crystal.type,'crystal');assert(!minable(crystal));
  G.time+=8;assert(minable(crystal));assert.equal(crystal.surgeUntil-G.time,75);
});
scenario('friendly ships can pass head-on in open space',()=>{
  const v=spawn('unit','sovereign',0,1450,1000);
  cmdMove([u],1450,1000,false);cmdMove([v],1000,1000,false);
  for(let i=0;i<390;i++){
    G.time+=1/30;rebuildGrid();updateUnit(u,1/30);updateUnit(v,1/30);separate(u);separate(v);
  }
  assert(u.x>1440&&v.x<1010);
});
scenario('wormhole uses its full visible mouth and clears old waypoints',()=>{
  const ev={},impl=EVENT_IMPL.wormhole;
  assert(impl.place(ev,G.evRand));assert(dist(...ev.m)>=2000);
  const [a,b]=ev.m;u.x=a.x+55;u.y=a.y;
  cmdMove([u],a.x,a.y,false);u.nav={path:[a]};rebuildGrid();impl.tick(ev);
  assert(dist(u,b)<=81);assert.equal(u.nav,null);assert.equal(u.order,null);
});
