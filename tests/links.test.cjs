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
  const config=fs.readFileSync(path.join(__dirname,'../js/config.js'),'utf8');
  vm.runInContext(config.match(/const LINKS = \{[\s\S]*?\n\};/)[0],ctx);
  vm.runInContext(source,ctx);
  const net=ctx.initConduits();
  const batch=scene.children.find(m=>m.material.defines.STYLE===0);
  const station=(id,x)=>({id,x,y:0,r:20,type:'command',def:{radius:20},online:true,owner:0});
  const a=station(1,0),b=station(2,160);
  G.links=[{a,b}];net.sync();
  return {G,net,batch,ctx,a,b,station};
}
test('ports seat inside offset hulls and ignore rotating weapons',()=>{
  const {batch,b,G,net}=setup();
  const {ends,edge}=batch.geometry.attributes;
  const reach=10-.85+.86*3.65;
  assert.ok(Math.abs(ends.getX(0)-reach)<.001);
  assert.ok(Math.abs(ends.getZ(0)-(160-reach))<.001);
  assert.ok(Math.abs(ends.getY(0)-2)<.001);
  assert.ok(Math.abs(ends.getW(0)-2)<.001);
  assert.ok(Number.isFinite(edge.getX(0)));
  b.y=95;G.time=4;net.sync();
  assert.ok(ends.getW(0)>75);
});
test('new links start once, preserve existing joins and reconnect after shutdown',()=>{
  const {G,net,batch,a,b,station,ctx}=setup();
  const {ends,life}=batch.geometry.attributes;
  const ver=ends.version,born=life.getX(0);
  G.time=6;net.sync();assert.equal(ends.version,ver);
  net.advance(1);
  G.links=[{a:b,b:a},{a:b,b:station(3,290)}];net.sync();
  assert.equal(life.getX(0),born);assert.equal(life.getX(1),1);
  b.online=false;G.links=[];net.sync();net.advance(3);net.sync();
  assert.equal(net.stats().links,0);assert.ok(!batch.visible);
  b.online=true;G.links=[{a,b},{a:b,b:station(3,290)}];net.sync();
  assert.equal(life.getX(0),4);
  a.hidden=true;net.sync();assert.equal(net.stats().links,1);
  ctx.reducedMotion.matches=true;net.sync();assert.equal(batch.material.uniforms.motion.value,0);
  net.reset();net.sync();assert.equal(net.stats().links,1);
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
  G.links=[...G.links,{a,b:c}];net.sync();
  const {ends,edge}=batch.geometry.attributes;
  const endpoints=[];
  for(let i=0;i<2;i++){
    const other=i===0?b:c;
    const first=new THREE.Vector3(ends.getX(i),edge.getX(i),ends.getY(i));
    const last=new THREE.Vector3(ends.getZ(i)-other.x,edge.getY(i),ends.getW(i)-other.y);
    endpoints.push(first);
    for(const v of [first,last])assert.ok(layout.ports.some(p=>p.distanceTo(v)<.001));
  }
  assert.ok(endpoints[0].distanceTo(endpoints[1])>1);
  a.online=false;net.sync();net.advance(3);net.sync();
  assert.equal(net.stats().links,0);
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
