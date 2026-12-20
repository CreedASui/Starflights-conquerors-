const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ctx=vm.createContext({THREE:require('../lib/three.min.js')});
for(const file of ['game','sky'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',file+'.js'),'utf8'),ctx);
const count=vm.runInContext('sectorSkies.length',ctx);
test('each sky once per rotation, with no immediate repeats across reloads',()=>{
  let state='invalid';
  const store={getItem:()=>state,setItem:(_,s)=>state=s};
  let last=-1;
  for(let cycle=0;cycle<10;cycle++){
    const seen=new Set();
    for(let i=0;i<count;i++){
      const pick=ctx.skyPicker(store),match={seed:418};
      const sky=pick(match);
      assert.equal(pick(match),sky);
      assert.notEqual(last,sky.id);
      last=sky.id;seen.add(last);
    }
    assert.equal(seen.size,count);
  }
});
test('storage failure still allows a full rotation in one session',()=>{
  const pick=ctx.skyPicker({getItem(){throw Error()},setItem(){throw Error()}});
  assert.equal(new Set(Array.from({length:count},()=>pick({}).id)).size,count);
});
test('sky shader uses two different periodic noise fields',()=>{
  const map=ctx.cloudNoise();
  assert.equal(map.wrapS,ctx.THREE.RepeatWrapping);
  assert.equal(map.wrapT,ctx.THREE.RepeatWrapping);
  const data=map.image.data;
  assert.ok(data.some((n,i)=>i%4===0&&Math.abs(n-data[i+1])>60));
});
