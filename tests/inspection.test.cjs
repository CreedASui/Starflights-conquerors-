const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const THREE=require('../lib/three.min.js');
const read=name=>fs.readFileSync(path.join(__dirname,'..','js',name+'.js'),'utf8');
function setup(){
  const env=vm.createContext({
    THREE,Q:{detail:3},G:{time:10},syncPass:1,reducedMotion:{matches:false},
    seen:()=>true,submitParts:()=>{},finishSurface:()=>{},marrowClock:{value:0}
  });
  const ops=read('operations');
  vm.runInContext(read('config')+'\n'+read('surfaces')+'\n'+read('inspection')+'\n'+
    ops.slice(ops.indexOf('function shellLoft'),ops.indexOf('let kitParts;'))+
    '\nthis.pieces=shards;this.units=UNITS;this.buildings=BUILDINGS;',env);
  return env;
}

test('inspection uses distinct role budgets for all three fleets',()=>{
  const env=setup();
  for(const [budget,types] of [
    [15000,'miner tug grub'],[25000,'fighter skiff mite'],[60000,'frigate cutter shard'],
    [100000,'cruiser windjammer maw'],[150000,'command ark heartrock'],
    [200000,'sovereign leviathan worldeater']
  ])for(const type of types.split(' ')){
    assert.equal(env.inspectionBudget({type,def:env.units[type]||env.buildings[type]}),budget,type);
  }
});

test('curved subdivision preserves hard edges, winding, UVs and source arrays',()=>{
  const env=setup(),box=new THREE.BoxGeometry(),src=box.attributes.position.array.slice();
  const g=env.curvedHull(box,4);
  assert.equal(g.index.count,box.index.count*16);
  assert.equal(g.attributes.uv.count,g.attributes.position.count);
  assert.equal(env.curvedHull(box,4),g);
  assert.deepEqual(box.attributes.position.array,src);
  for(let i=0;i<g.index.count;i+=3){
    const a=[0,1,2].map(j=>new THREE.Vector3().fromBufferAttribute(g.attributes.position,g.index.getX(i+j)));
    const normal=new THREE.Vector3().fromBufferAttribute(g.attributes.normal,g.index.getX(i));
    assert.ok(new THREE.Triangle(...a).getNormal(new THREE.Vector3()).dot(normal)>.999);
    for(const p of a)assert.ok(Math.abs(normal.dot(p)-.5)<1e-6);
  }
  const sphere=new THREE.SphereGeometry(1,12,8);
  const curved=env.curvedHull(sphere,3);
  assert.ok([...curved.attributes.position.array].every(Number.isFinite));
  for(const index of curved.index.array)assert.ok(index<curved.attributes.position.count);
});

test('zoom thresholds, exhausted budget and preset changes restore the right mesh',()=>{
  const env=setup(),geo=new THREE.SphereGeometry(1,16,12),mat=new THREE.MeshStandardMaterial();
  mat.userData.coating=true;
  const mesh=new THREE.Mesh(geo,mat),e={type:'miner',def:env.units.miner,r:10,hp:90,maxHp:100};
  env.bindHull(mesh);
  function pose(radius,left=650000){
    vm.runInContext('inspectionLeft='+left,env);
    env.updateHullDetail(mesh,e,radius);env.inspectHull(mesh,e,radius);
    return mesh.geometry;
  }
  const close=pose(44);
  assert.ok(close.index.count>geo.index.count&&close.index.count/3<=15000);
  assert.equal(pose(37),close);
  assert.equal(pose(33),geo);
  assert.equal(pose(80,1),geo);
  assert.equal(pose(80),close);
  assert.equal(pose(4),env.distantHull(geo));
  env.Q.detail=2;
  assert.equal(pose(80),geo);
});

test('armor and fittings detach together, repairs restore the hull, debris expires outside vision',()=>{
  for(const type of ['sovereign','leviathan','worldeater']){
    const env=setup(),o=new THREE.Group();o.userData.file=true;
    const e={id:4,type,def:env.units[type],kind:'unit',r:52,hp:100,maxHp:100,x:0,y:0};
    function pose(hp,r=120){
      env.syncPass++;env.G.time+=.1;env.poseExterior(o,Object.freeze({...e,hp}),r);
    }
    pose(100);pose(21);
    const plates=o.userData.exterior.plates,lost=plates.filter(m=>!m.visible);
    assert.equal(lost.length,5);
    assert.equal(env.pieces.length,lost.length);
    for(const m of lost){
      assert.ok(m.userData.fittings.every(n=>!n.visible));
      assert.ok(m.userData.internals.every(n=>n.visible));
    }
    pose(21);assert.equal(env.pieces.length,5);
    env.seen=()=>false;env.submitParts=()=>assert.fail('fog must conceal debris');
    env.driftPanels();env.G.time+=9;env.driftPanels();
    assert.equal(env.pieces.length,0);
    pose(100);assert.ok(plates.every(m=>m.visible&&m.userData.internals.every(n=>!n.visible)));
    pose(100,8);pose(21);assert.equal(env.pieces.length,0);
    env.reducedMotion.matches=true;
    pose(100);pose(21);assert.equal(env.pieces.length,0);
  }
});

test('sparks and gas carry projected scale, reduced motion keeps only a steady glow',()=>{
  const env=setup(),e={def:env.units.cruiser,r:23,hp:15,maxHp:100,angle:1,id:2};
  let halos=0,sparks=0;
  env.ctx={save(){},restore(){}};
  env.halo=p=>{assert.ok(p.s&&Number.isFinite(p.x+p.y));halos++;};
  env.trail=(a,b)=>{assert.ok(a.s&&b.s&&Number.isFinite(a.x+b.y));sparks++;};
  const draw=()=>env.breachFX(e,90,(x,y)=>({x,y,s:4}));
  draw();assert.equal(halos,5);assert.equal(sparks,5);
  env.reducedMotion.matches=true;draw();assert.equal(halos,6);assert.equal(sparks,5);
  env.Q.detail=1;draw();assert.equal(halos,6);
});
