const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

test('station art fits the mesh budget and retains animation nodes',()=>{
  const caravan='hauler chartroom gunraft tempest veil sunsail market corsair tender'.split(' ');
  const other='gland hatchery mender cradle deepvein sunroot solar reactor forge depot lab aegis'.split(' ');
  for(const key of [...caravan,...caravan.map(k=>k+'_p'),...other]){
    const bytes=fs.readFileSync(path.join(__dirname,'../assets/models',key+'.glb'));
    const gltf=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
    const nodes=gltf.nodes.map(n=>n.name);
    let tris=0;
    for(const mesh of gltf.meshes)for(const p of mesh.primitives){
      tris+=gltf.accessors[p.indices].count/3;
      const pos=gltf.accessors[p.attributes.POSITION];
      assert.ok([...pos.min,...pos.max].every(Number.isFinite),key);
    }
    assert.ok(tris>0 && tris<=5000,key+' '+tris);
    if(caravan.includes(key))assert.ok(nodes.includes('sails'),key);
    if(key.endsWith('_p'))assert.ok(nodes.includes('flame'),key);
    if(['gunraft','tempest'].includes(key))assert.ok(nodes.includes('head'),key);
    if(['veil','aegis','chartroom'].includes(key))assert.ok(nodes.includes('spin')&&nodes.includes('core'),key);
  }
});

test('drive responds to boost, steering, braking and coast-down',()=>{
  const context={};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/propulsion.js'),'utf8'),context);
  const s={},e={moving:false};
  context.updateDrive(s,e,0,.1,0);
  assert.equal(s.throttle,0);
  e.moving=true;
  context.updateDrive(s,e,.1,.1,.2);
  assert.ok(s.throttle>0&&s.throttle<1);
  assert.equal(s.steer,.2);
  e.hasteUntil=2;
  for(let i=2;i<=9;i++)context.updateDrive(s,e,i/10,.1,0);
  assert.ok(s.throttle>1);
  e.moving=false;
  context.updateDrive(s,e,1,.1,0);
  assert.ok(s.brake>0&&s.throttle<1);
  for(let i=11;i<=20;i++)context.updateDrive(s,e,i/10,.1,0);
  assert.ok(s.brake<.01&&s.throttle<.01);
});

test('salvos batch by faction, respect visibility and leave simulation shots intact',()=>{
  const THREE=require('../lib/three.min.js');
  const shots=['charter','caravan','marrow'].flatMap((f,i)=>Array.from({length:36},()=>Object.freeze({
    faction:f,source:['frigate','cutter','shard'][i],kind:'missile',x:30,y:0,tx:60,ty:0
  })));
  const scene=new THREE.Scene();
  const context={THREE,scene,G:{shots,time:1},seen:()=>true,reducedMotion:{matches:false},
    shotCurve:()=>({originX:0,originY:0,x:37,y:3,height:47,progress:.5})};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/propulsion.js'),'utf8'),context);
  context.syncOrdnance();
  assert.deepEqual(scene.children.map(m=>m.count),[108,108,36]);
  for(const mesh of scene.children){
    assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
    assert.equal(mesh.instanceMatrix.array[12],37); // use the visual arc, leaving the simulated shot at x=30
    assert.ok(mesh.instanceMatrix.count>=mesh.count);
  }
  context.seen=()=>false;
  context.syncOrdnance();
  assert.ok(scene.children.every(m=>!m.visible&&m.count===0));
  assert.equal(shots.length,108);
});

test('faction weapons and upgrade surfaces share sculpted, UV-mapped geometry and hull shaders',()=>{
  const THREE=require('../lib/three.min.js');
  const ctx=vm.createContext({THREE,assert,cam:{zoom:2},G:{time:1},reducedMotion:{matches:false},
    library:{},loadedModels:{},getEnt:()=>null,marrowPulse:()=>0,clamp:(v,a,b)=>Math.max(a,Math.min(v,b)),
    finishSurface:({material},_,bio,sail)=>{material.userData.finish=bio?'marrow':sail?'caravan':'charter';}});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/operations.js'),'utf8'),ctx);
  vm.runInContext(`
    for(const faction of ['marrow','charter','caravan']){
      const kit=moduleKit(faction);
      assert.equal(kit,moduleKit(faction));
      for(const kind of ['unit','building']){
        const o=new THREE.Group();
        stationKit(o,{kind,r:42,def:{dmg:20,faction},tier:3,fit:'rail',angle:0,hp:90,maxHp:100});
        let parts=0;
        o.traverse(n=>{
          if(!n.isMesh)return;
          parts++;
          assert.equal(n.material.userData.finish,faction);
          const a=n.geometry.attributes;
          assert.equal(a.uv.count,a.position.count);
          assert(a.normal.array.every(Number.isFinite));
          assert(n.geometry.index.count>100);
        });
        assert(parts>=10);
      }
    }
  `,ctx);
});
