const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const THREE=require('../lib/three.min.js');
const source=fs.readFileSync(path.join(__dirname,'../js/conduits.js'),'utf8');
function setup(){
  const scene=new THREE.Scene(),G={time:2,players:[{faction:'charter'}],links:[]};
  const hull=new THREE.Group();
  const pad=new THREE.Mesh(new THREE.BoxGeometry(1,.5,.4));
  pad.position.set(0,.1,.3);hull.add(pad);
  const gun=pad.clone();gun.name='head';gun.position.x=.6;hull.add(gun);
  const ctx=vm.createContext({scene,THREE,G,reducedMotion:{matches:false},modelScale:()=>1,
    loadedModels:{command:hull},stationOnline:e=>e.online,isVisible:e=>!e.hidden});
  vm.runInContext(source,ctx);
  const net=ctx.initConduits();
  const batch=scene.children.find(m=>m.material.defines.CHARTER);
  const station=(id,x)=>({id,x,y:0,r:20,type:'command',def:{radius:20},online:true,owner:0});
  const a=station(1,0),b=station(2,160);
  G.links=[{a,b}];net.sync();
  return {G,net,batch,ctx,a,b,station};
}
test('ports seat inside offset hulls and ignore rotating weapons',()=>{
  const {batch,b,G,net}=setup();
  const {portA,portB}=batch.geometry.attributes;
  // The shoe sits .85 inside the pad and projects .86 socket radii.
  for(const port of [portA,portB])assert.ok(Math.abs(port.getX(0)-(10-.85+.86*3.65))<.001);
  for(const port of [portA,portB])assert.ok(Math.abs(port.getZ(0)-2)<.001);
  assert.equal(batch.instanceColor.getZ(0),2);
  b.y=95;G.time=4;net.sync();
  assert.equal(batch.instanceColor.getZ(0),4);
  assert.equal(batch.instanceMatrix.getY(0),0);
  const m=new THREE.Matrix4();batch.getMatrixAt(0,m);
  assert.equal(m.elements[2],95);
});
test('new links start once, preserve existing joins and reconnect after shutdown',()=>{
  const {G,net,batch,a,b,station,ctx}=setup();
  const ver=batch.instanceMatrix.version;
  G.time=6;net.sync();assert.equal(batch.instanceMatrix.version,ver);
  G.links=[{a:b,b:a},{a:b,b:station(3,290)}];net.sync();
  assert.deepEqual([batch.instanceColor.getZ(0),batch.instanceColor.getZ(1)].sort(),[2,6]);
  b.online=false;net.sync();assert.equal(batch.count,0);assert.ok(!batch.visible);
  b.online=true;G.time=9;net.sync();assert.equal(batch.instanceColor.getZ(0),9);
  a.hidden=true;net.sync();assert.equal(batch.count,1);
  ctx.reducedMotion.matches=true;net.sync();assert.equal(batch.material.uniforms.motion.value,0);
  net.reset();assert.equal(batch.count,0);
});

test('permanent anchors survive shutdown and diagonal links use the actual socket centres',()=>{
  const {ctx,batch,net,G,a,b,station}=setup();
  const pad=ctx.loadedModels.command,building=new THREE.Group();
  ctx.attachStationAnchors(building,a,pad);
  const rack=building.getObjectByName('stationSockets');
  assert.ok(rack?.isMesh);
  const layout=ctx.stationAnchors(a,pad);
  assert.equal(rack.geometry,layout.geometry);
  const c=station(3,45);c.y=133;
  G.links.unshift({a,b:c});net.sync();
  const {portA,portB}=batch.geometry.attributes;
  const endpoints=[];
  for(let i=0;i<2;i++){
    const m=new THREE.Matrix4();batch.getMatrixAt(i,m);
    const d=Math.hypot(m.elements[0],m.elements[2]);
    for(const [attr,finish] of [[portA,false],[portB,true]]){
      const v=new THREE.Vector3().fromBufferAttribute(attr,i);
      v.x=finish?1-v.x/d:v.x/d;
      v.applyMatrix4(m);
      if(finish)v.sub(new THREE.Vector3(m.elements[0],0,m.elements[2]));
      else endpoints.push(v);
      assert.ok(layout.ports.some(p=>p.distanceTo(v)<.001));
    }
  }
  assert.ok(endpoints[0].distanceTo(endpoints[1])>1);
  a.online=false;net.sync();
  assert.equal(batch.count,0);
  assert.ok(rack.visible&&rack.parent===building);
  assert.equal(ctx.stationAnchors(a,pad),layout);
});

test('each deployed building has sockets on its own GLB template',async()=>{
  const ctx=vm.createContext({THREE,console,TextDecoder,ArrayBuffer,Uint8Array,URL,Blob,performance});
  const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
  vm.runInContext(read('js/config.js')+'\nconst modelScale=e=>MODEL_SCALE[e.type]||MODEL_SCALE.building;',ctx);
  vm.runInContext(read('lib/GLTFLoader.js'),ctx);
  vm.runInContext(source,ctx);
  const buildings=vm.runInContext('BUILDINGS',ctx);
  for(const [type,def] of Object.entries(buildings)){
    const bytes=fs.readFileSync(path.join(__dirname,'../assets/models',type+'.glb'));
    const file=await new THREE.GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
    const e={type,def,r:def.radius,kind:'building'};
    const {ports,geometry}=ctx.stationAnchors(e,file.scene);
    assert.ok(ports.length>=3,type+' has '+ports.length+' sockets');
    assert.ok(geometry.attributes.position.array.every(Number.isFinite),type);
    assert.ok(ports.every(p=>p.length()<2.2*e.r),type);
  }
});
