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
const config=fs.readFileSync(path.join(__dirname,'../js/config.js'),'utf8');
vm.runInContext(config.match(/const LINKS = \{[\s\S]*?\n\};/)[0]+'\nthis.LINKS=LINKS;',ctx);   // only the look table: the rest of config needs the whole game
vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/conduits.js'),'utf8'),ctx);
const net=ctx.initConduits();
const tubes=()=>scene.children.filter(m=>m.material.isShaderMaterial);
const tube=()=>tubes()[2];                       // charter, caravan, marrow: one instanced draw per style
const count=m=>m.visible ? m.geometry.instanceCount : 0;
const station=(id,x,type='bore',owner=0)=>({id,x,y:0,type,owner,r:20});
const connect=(a,b)=>({a,b,d:Math.abs(b.x-a.x)});
const root=station(1,0,'heartrock'), fork=station(2,155), end=station(3,310);
// Input direction and order must not determine which organ beats first.
G.links=[connect(end,fork),connect(fork,root)];
net.sync();
assert.equal(tubes().length,3);
assert(net.delay(root.id)===0 && net.delay(fork.id)>0 && net.delay(end.id)>net.delay(fork.id));
assert.equal(count(tube()),2);
assert.equal(count(tubes()[0])+count(tubes()[1]),0);
const ends=tube().geometry.getAttribute('ends');
assert.deepEqual([0,1].map(i=>[ends.getX(i),ends.getZ(i)].sort((a,b)=>a-b)).sort((a,b)=>a[0]-b[0]),[[0,155],[155,310]]);
// links already there at the start of a match are settled, not growing
assert(tube().geometry.getAttribute('life').getX(0)<-1e8);
const version=ends.version;
G.time+=.2;
net.sync();
assert.equal(tube().material.uniforms.seconds.value,G.time);
assert.equal(ends.version,version);           // nothing moved: no buffer upload
assert(ctx.marrowPulse(.14*1.72)>.99);
// a link made during play grows from the station already on the network
const bud=station(4,465);
G.links=[...G.links,connect(bud,end)];
net.sync();
const life=tube().geometry.getAttribute('life');
assert.equal(count(tube()),3);
assert([0,1,2].some(i=>life.getX(i)>-1));
reducedMotion.matches=true;
net.sync();
assert.equal(ctx.marrowPulse(.14*1.72),0);
assert.equal(tube().material.uniforms.motion.value,0);
fork.hidden=true;
net.sync();
assert.equal(count(tube()),1);                 // fog hides both links of the hidden station
fork.hidden=false;
bud.dead=true;
net.sync();net.sync();
assert.equal(count(tube()),2);

// Exercise a large forest, a mid-game teardown and a restart with reused IDs.
G.links=Array.from({length:60},(_,i)=>connect(root,station(i+5,60+i)));
net.sync();net.sync();
assert.equal(count(tube()),60);
assert.equal(scene.children.length,3);
net.reset();
G.links=[1,2].map(owner=>connect(station(owner*2,0,'base',owner),station(owner*2+1,160,'base',owner)));
net.sync();
assert.equal(count(tube()),0);
assert.equal(count(tubes()[0]),1);
assert.equal(count(tubes()[1]),1);
console.log('Marrow circulation passed');
