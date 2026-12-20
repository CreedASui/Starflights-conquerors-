const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const THREE=require('../lib/three.min.js');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p));
const ctx=vm.createContext({THREE,Q:{detail:2}});   // Q = the graphics preset in use (High)
vm.runInContext(read('js/surfaces.js').toString(),ctx);

test('all nine KTX2 surfaces include small mips and can use the RGBA fallback',()=>{
  for(const faction of ['charter','caravan','marrow'])for(const layer of ['relief','finish','pigment']){
    const bytes=read('assets/surfaces/'+faction+'-'+layer+'.ktx2');
    const data=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length);
    for(const bc of [true,false]){
      const tile=ctx.surfaceTile(data,bc);
      assert.equal(tile.mipmaps.length,9);
      tile.mipmaps.forEach(({data,width},i)=>{
        assert.equal(width,256>>i);
        assert.equal(data.length,bc?Math.max(16,width*width):4*width*width);
      });
      assert.ok(new Set(tile.mipmaps[0].data).size>12);
    }
    assert.throws(()=>ctx.surfaceTile(data.slice(0,180),false));
  }
});
test('BC3 fallback decodes color and both alpha interpolation modes',()=>{
  const block=Uint8Array.from([0,127,0x3e,0,0,0,0,0,0,248,31,0,0xe4,0,0,0]);
  assert.deepEqual([...ctx.unpackBC3(block,4,4).slice(0,12)],[255,0,0,0,0,0,255,255,170,0,85,0]);
  block[0]=255;block[1]=0;block[2]=2;
  assert.deepEqual([...ctx.unpackBC3(block,1,1)],[255,0,0,219]);
});
test('zoom and damage restore original geometry and paint without touching other entities',()=>{
  const geo=new THREE.SphereGeometry(1,80,60),mat=new THREE.MeshStandardMaterial();
  mat.userData.coating=true;
  const a=new THREE.Mesh(geo,mat),b=new THREE.Mesh(geo,mat);
  ctx.bindHull(a);ctx.bindHull(b);
  const damaged=Object.freeze({hp:24,maxHp:100});
  ctx.updateHullDetail(a,damaged,7);
  assert.ok(a.geometry.index.count<geo.index.count);
  assert.equal(a.geometry.attributes.position,geo.attributes.position);
  assert.notEqual(a.material,mat);
  assert.equal(b.material,mat);assert.equal(b.geometry,geo);
  ctx.updateHullDetail(a,{hp:100,maxHp:100},100);
  assert.equal(a.material,mat);assert.equal(a.geometry,geo);
});
test('settings have one control each and every quality preset sets every effect switch',()=>{
  const ui=read('js/menu.js').toString();
  const ids=[...ui.matchAll(/id="([a-zA-Z]+)"/g)].map(m=>m[1]);
  const defaults=vm.runInContext(ui.match(/const defaults=\{.*?\};/)[0]+'defaults',vm.createContext({}));
  for(const key in defaults)assert.equal(ids.filter(k=>k===key).length,1,key);
  const config=read('js/config.js').toString();
  const QUALITY=vm.runInContext(config.match(/const QUALITY = \{[\s\S]*?\n\};/)[0]+'QUALITY',vm.createContext({}));
  assert.deepEqual(Object.keys(QUALITY),['low','medium','high','ultra']);
  Object.values(QUALITY).forEach((q,i)=>{
    for(const key of ['occlusion','heat','shafts','temporal'])assert.equal(typeof q[key],'boolean',key);
    assert.equal(q.detail,i);
    assert.ok(q.scale>0&&q.scale<=1);
  });
});
