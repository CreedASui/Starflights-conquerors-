'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const THREE = require('../lib/three.min.js');

const scene = new THREE.Scene();
const G = {time: 10, links: [], players: [{faction:'marrow'}, {faction:'charter'}, {faction:'caravan'}]};
const reducedMotion = {matches:false};
const ctx = vm.createContext({
  THREE, scene, G, reducedMotion, isVisible: b=>!b.hidden, stationOnline: b=>!b.dead
});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/conduits.js'),'utf8'),ctx);
const net=ctx.initConduits();
const tube=()=>scene.children.find(m=>m.material.isShaderMaterial);
const station=(id,x,type='bore',owner=0)=>({id,x,y:0,type,owner,r:20});
const connect=(a,b)=>({a,b,d:Math.abs(b.x-a.x)});
const root=station(1,0,'heartrock'), fork=station(2,155), end=station(3,310);
// Input direction and order must not determine which organ beats first.
G.links=[connect(end,fork),connect(fork,root)];
net.sync();
assert.equal(net.delay(root.id),0);
assert.equal(net.delay(fork.id),1);
assert.equal(net.delay(end.id),2);
assert.equal(tube().count,2);
const m=new THREE.Matrix4();
tube().getMatrixAt(0,m);
assert.equal(m.elements[0],155);
assert.equal(m.elements[12],0);
const version=tube().instanceMatrix.version;
G.time+=.2;
net.sync();
assert.equal(tube().material.uniforms.seconds.value,G.time);
assert.equal(tube().instanceMatrix.version,version);
assert(ctx.marrowPulse(.14*1.72)>.99);
reducedMotion.matches=true;
net.sync();
assert.equal(ctx.marrowPulse(.14*1.72),0);
assert.equal(tube().material.uniforms.motion.value,0);
fork.hidden=true;
net.sync();
assert.equal(tube().count,0);
assert.equal(net.delay(end.id),0);
fork.hidden=false;
end.dead=true;
net.sync();
assert.equal(tube().count,1);

// Exercise a large forest, a mid-game teardown and a restart with reused IDs.
G.links=Array.from({length:60},(_,i)=>connect(root,station(i+2,60+i)));
net.sync();
assert.equal(tube().count,60);
assert.equal(scene.children.length,3);
net.reset();
assert(!tube().visible);
G.links=[1,2].map(owner=>connect(station(owner*2,0,'base',owner),station(owner*2+1,160,'base',owner)));
net.sync();
assert.equal(tube().count,0);
assert(scene.children.some(m=>m.visible&&m.count));
console.log('Marrow circulation passed');

