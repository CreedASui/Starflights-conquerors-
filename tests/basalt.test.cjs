'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {test}=require('node:test');
const ctx=vm.createContext({assert:require('node:assert/strict'),console});
for(const name of ['config','research','game','features','events','ai','production','frontier','warfare'])
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',name+'.js'),'utf8'),ctx);
function check(name,body){
  test(name,()=>vm.runInContext(`(()=>{
    const start=(basalt,seed=418)=>newGame({map:'small',seed,faction:'marrow',aiFaction:'charter',ai:1,difficulty:'normal',gen:{basalt,events:'off'}});
    start('normal');G.revealAll=true;
    const rocks=()=>G.ents.filter(bareRock);
    const a=rocks()[0],p=G.players[0];p.res.ore=3000;
    (${body})();
  })()`,ctx));
}
check('seeded ridges preserve resource locations, starting approaches and random stream',()=>{
  const snapshot=()=>G.ents.filter(e=>e.kind==='asteroid'&&!bareRock(e)).map(e=>[e.x,e.y,e.type,e.amount]);
  for(const seed of [418,22,71,135]){
    start('off',seed);assert.equal(rocks().length,0);
    const field=snapshot(),roll=G.rand();
    start('normal',seed);const initial=rocks().length;
    start('many',seed);assert(rocks().length>=initial&&initial>=10);
    assert.deepEqual(snapshot(),field);assert.equal(G.rand(),roll);
    for(const h of G.starts){
      const home=rocks().filter(r=>dist(h,r)<600);
      assert(home.length>=2);
      for(const r of home){
        assert(dist(h,r)>=330);
        for(const a of G.ents.filter(a=>a.type==='ore'&&dist(h,a)<600))
          assert(segDist(r.x,r.y,h.x,h.y,a.x,a.y)>r.r+70);
      }
    }
  }
});
check('a barren host supports permanent Marrow growth and never pays a Bore',()=>{
  assert(!minable(a)&&canHost(a));assert.equal(a.amount,0);
  const grub=spawn('unit','grub',0,a.x+35,a.y);
  assert.match(cmdBuild(grub,'bore',a.x,a.y),/Barren/);
  assert.equal(cmdBuild(grub,'heartrock',a.x,a.y),null);
  updateUnit(grub,.03);const station=getEnt(a.host);assert(station);
  damage(a,9999,null);assert(!a.dead);assert(!canHost(a));
  kill(station,'quiet');assert(canHost(a));
  EVENT_IMPL.surge.start({x:a.x,y:a.y});assert(!a.surgeUntil);
});
check('explicit gunfire clears basalt, ordinary deposits survive, no loot or XP',()=>{
  const u=spawn('unit','fighter',0,a.x-80,a.y);rebuildGrid();
  assert(!aiPathClear(u,a.x,a.y));assert(!acquire(u,100));
  cmdAttack([u],a);const ore=p.res.ore;
  for(let i=0;i<900&&!a.dead;i++){G.time+=1/30;updateUnit(u,1/30);}
  assert(a.dead);assert(!getEnt(a.id));assert(aiPathClear(u,a.x,a.y));
  assert(!u.kills);assert.equal(p.res.ore,ore);
  const deposit=G.ents.find(e=>e.type==='ore');damage(deposit,9999,u);assert(!deposit.dead);
});
check('a blast opens a pass, and a Grub en route gets its cost back',()=>{
  const grub=spawn('unit','grub',0,a.x-200,a.y),ore=p.res.ore;
  assert.equal(cmdBuild(grub,'heartrock',a.x,a.y),null);
  applyBlast({x:a.x,y:a.y,r:45,dmg:999,owner:1});assert(a.dead);
  updateUnit(grub,.03);assert(!grub.order);assert.equal(p.res.ore,ore);
});
check('dense fields spread across quadrants, across depth and between clusters',()=>{
  start('many',418);
  const field=rocks(),half=G.size/2;
  assert.equal(new Set(field.map(a=>(a.x>half?1:0)+(a.y>half?2:0))).size,4);
  assert(field.some(a=>field.filter(b=>dist(a,b)<240).length>=6));
  for(const a of field)assert(!field.some(b=>a!==b&&dist(a,b)<a.r+b.r+10));
  for(const h of G.starts){
    const radii=G.ents.filter(e=>e.type==='ore'&&dist(e,h)<370).map(e=>dist(e,h));
    assert(Math.max(...radii)-Math.min(...radii)>60);
  }
});
