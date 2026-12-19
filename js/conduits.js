'use strict';

// Instance all solid rails, collars, cables and lit cores in two draws.
// Only rebuild transforms when a visible network changes, never per camera pan.
let conduits;
function initConduits() {
  const tube = new THREE.CylinderGeometry(1,1,1,8,1);
  const matte = new THREE.MeshStandardMaterial({roughness:.39,metalness:.43});
  const light = new THREE.MeshBasicMaterial({toneMapped:false});
  const up=new THREE.Vector3(0,1,0), axis=new THREE.Vector3(), pose=new THREE.Object3D(), col=new THREE.Color();
  const pools=[matte,light].map(mat=>({mat,mesh:null}));
  function allocate(pool,n) {
    if (pool.mesh && n<=pool.mesh.instanceMatrix.count) return;
    if (pool.mesh) {scene.remove(pool.mesh);pool.mesh.dispose();}
    const mesh=pool.mesh=new THREE.InstancedMesh(tube,pool.mat,Math.max(128,n*2));
    mesh.frustumCulled=false;
    mesh.setColorAt(0,col.set('#40415a'));mesh.count=1;
    scene.add(mesh);
  }
  for(const pool of pools) allocate(pool,1);
  let stamp='';
  function sync() {
    const links=G.links.filter(({a,b})=>stationOnline(a)&&stationOnline(b)&&isVisible(a)&&isVisible(b));
    const id=links.map(({a,b})=>a.id+'-'+b.id).join(',');
    if(stamp===id)return;
    stamp=id;
    for(const pool of pools) { allocate(pool,links.length*32); pool.mesh.count=0; }
    for(const {a,b,d} of links) {
      if(d<1)continue;
      const faction=G.players[a.owner].faction,dx=(b.x-a.x)/d,dz=(b.y-a.y)/d;
      function rail(t,u,offset,endOffset,height,endHeight,radius,color,lit=false) {
        const m=pools[+lit].mesh;
        const x=a.x+t*dx-offset*dz,z=a.y+t*dz+offset*dx;
        axis.set((u-t)*dx-(endOffset-offset)*dz,endHeight-height,(u-t)*dz+(endOffset-offset)*dx);
        const len=axis.length();
        pose.position.set(x+axis.x/2,height+axis.y/2,z+axis.z/2);
        pose.quaternion.setFromUnitVectors(up,axis.normalize());
        pose.scale.set(radius,len+.25,radius);pose.updateMatrix();
        m.setMatrixAt(m.count,pose.matrix);
        m.setColorAt(m.count++,col.set(color).multiplyScalar(lit?2.15:1));
      }
      const l=a.r*.52, r=d-b.r*.52;
      if(r<=l)continue;
      if(faction==='charter'){
        for(const s of [-4,4]) rail(l,r,s,s,-2,-2,2.35,'#8297ad');
        rail(l,r,0,0,-2,-2,1.36,'#58caff',true);
        const n=Math.max(2,Math.ceil((r-l)/38));
        for(let j=0;j<=n;j++){
          const t=l+(r-l)*j/n;
          rail(t-3,t+3,0,0,-2,-2,6.62,'#455976');
          rail(t-.84,t+.84,0,0,-2,-2,6.72,'#95eaff',true);
          if(j<n)rail(t,t+(r-l)/n,-4,4,-3,-3,.92,'#bacbe1');
        }
      }else if(faction==='caravan'){
        // A luminous double helix carries energy between floating irises.
        const span=r-l, turns=span>135 ? 2 : 1;
        const angle=v=>v*Math.PI*2*turns;
        const scale=Math.min(5.2,span*.071);
        for (const sign of [-1,1]) {
          const off=v=>sign*scale*Math.sin(angle(v));
          const y=v=>sign*scale*Math.cos(angle(v));
          for(let j=0;j<14;j++){
            const t=j/14,u=(j+1)/14;
            rail(l+t*span,l+u*span,off(t),off(u),y(t),y(u),.84,sign<0?'#3cbfb7':'#45efd9',true);
          }
        }
        rail(l,r,0,0,0,0,.83,'#9bc4cb');
        if(span>26){
          const mid=(l+r)*.5;
          for(const sign of [-1,1]) {
            rail(mid-4,mid+4,sign*6,sign*6,0,0,1.36,'#ffdfa2');
          }
          rail(mid-2.5,mid+2.5,0,0,0,0,2.3,'#76ffdb',true);
        }
      }else{
        for(let j=0;j<14;j++){
          const t=j/14,u=(j+1)/14;
          const wave=v=>Math.sin(v*Math.PI*2)*Math.min(d*.07,11);
          const y=v=>-2+2*Math.cos(v*13);
          const rad=3.75+1.2*Math.cos(6*Math.PI*t);
          for(let k=0;k<2;k++)rail(l+t*(r-l),l+u*(r-l),wave(t),wave(u),
            y(t)+k*3,y(u)+k*3,k?1.25:rad,k?'#ef5caa':'#813965',!!k);
        }
      }
    }
    for(const {mesh} of pools){
      mesh.visible=mesh.count>0;
      mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true;
    }
  }
  return {sync,reset(){stamp=null;for(const p of pools)p.mesh.visible=false;}};
}

function researchOverlay(placing) {
  const p=G.players[G.human];
  const ship=UI.sel.length===1 && mine(UI.sel[0]) && UI.sel[0].def.deploysTo ? UI.sel[0] : null;
  const mouse=UI.mouse, site=placing && placing.needsHost ? hostAt(mouse.wx,mouse.wy) : null;
  const plan=placing ? site||{x:mouse.wx,y:mouse.wy} : ship;
  ctx.save();
  if(plan) {
    const valid=placing ? canPlace(UI.mode.btype,plan.x,plan.y,G.human) : roomFor(ship.def.deploysTo,plan.x,plan.y);
    let nearest=null,d=LINK_RANGE;
    for(const b of near(plan.x,plan.y,LINK_RANGE))if(stationOnline(b)&&mine(b)&&dist(plan,b)<=d){nearest=b;d=dist(plan,b);}
    if(nearest && valid) {
      ctx.strokeStyle='#81e6ff';ctx.lineWidth=1.8;ctx.setLineDash([5,5]);
      gLine(plan.x,plan.y,nearest.x,nearest.y);ctx.stroke();ctx.setLineDash([]);
    }
    if(valid){
      const pos=worldToScreen(plan.x,plan.y);
      let note=nearest?'Link available':'No station link';
      if(G.relics.some(r=>isVisible(r)&&dist(plan,r)<=RESEARCH_RANGE)) note+='  ·  Research range';
      ctx.font='bold 12px Manrope';ctx.textAlign='center';
      const w=ctx.measureText(note).width+20;
      ctx.fillStyle='#06111fe6';ctx.fillRect(pos.x-w/2,pos.y+35,w,23);
      ctx.fillStyle=nearest?'#8ce8ff':'#f5c894';ctx.fillText(note,pos.x,pos.y+51);
    }
  }
  for(const r of G.relics){
    if(!isVisible(r))continue;
    const q=worldToScreen(r.x,r.y);
    if(!q.s || q.x<-300 || q.y<-300 || q.x>VW+300 || q.y>VH+300)continue;
    const seen=G.revealAll || G.fog.visible[fogIndex(r.x,r.y)];
    const owned=seen && r.collector?.owner===p.id;
    const color=owned?'#96ffda':seen&&r.contested?'#ff946f':'#c19bff';
    if(plan || UI.sel.includes(r)){
      ctx.lineWidth=1.3;ctx.setLineDash([6,6]);ctx.strokeStyle=color+'aa';
      gCircle(r.x,r.y,RESEARCH_RANGE);ctx.stroke();ctx.setLineDash([]);
    }
    if(owned && stationOnline(r.collector)){
      const b=r.collector;
      const u=reducedMotion.matches ? .5 : (G.time*.46)%1;
      ctx.lineWidth=1;ctx.strokeStyle='#bc8aff80';gLine(r.x,r.y,b.x,b.y);ctx.stroke();
      halo(worldToScreen(r.x+(b.x-r.x)*u,r.y+(b.y-r.y)*u),7,'#d4b3ff',.85);
    }
    const y=q.y-r.r*q.s-17;
    ctx.font='bold 11px Space';ctx.textAlign='center';ctx.fillStyle=color;
    ctx.fillText(owned?'+0.8 RP/s':seen&&r.contested?'Contested':'◇ RP',q.x,y);
  }
  ctx.restore();
}
