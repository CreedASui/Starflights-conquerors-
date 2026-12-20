'use strict';

// Instance all solid rails, collars, cables and lit cores in two draws.
// Only rebuild transforms when a visible network changes, never per camera pan.
const LINK_WIDTH = .75;
let conduits;
function initConduits() {
  const arteries=initArteries();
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
    arteries.tick();
    const links=G.links.filter(({a,b})=>stationOnline(a)&&stationOnline(b)&&isVisible(a)&&isVisible(b));
    const id=links.map(({a,b})=>a.id+'-'+b.id).join(',');
    if(stamp===id)return;
    stamp=id;
    const living=links.filter(({a})=>G.players[a.owner].faction==='marrow');
    arteries.rebuild(living);
    for(const pool of pools) { allocate(pool,(links.length-living.length)*32); pool.mesh.count=0; }
    for(const {a,b,d} of links) {
      if(d<1)continue;
      const faction=G.players[a.owner].faction,dx=(b.x-a.x)/d,dz=(b.y-a.y)/d;
      if(faction==='marrow')continue;
      function rail(t,u,offset,endOffset,height,endHeight,radius,color,lit=false) {
        offset*=LINK_WIDTH;endOffset*=LINK_WIDTH;radius*=LINK_WIDTH;
        height*=LINK_WIDTH;endHeight*=LINK_WIDTH;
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
      }
    }
    for(const {mesh} of pools){
      mesh.visible=mesh.count>0;
      mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true;
    }
  }
  return {sync,delay:arteries.delay,reset(){arteries.reset();stamp=null;for(const p of pools)p.mesh.visible=false;}};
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

// The Heartrock drives a wave through each visible tree of stations.
// Delays are in seconds. Graph traversal only runs when the links change.
const BEAT_PERIOD=1.72, BLOOD_SPEED=155;
function marrowPulse(t) {
  if(reducedMotion.matches)return 0;
  const beat=t/BEAT_PERIOD;
  const phase=beat-Math.floor(beat);
  const peak=x=>Math.exp(-x*x);
  return peak((phase-.14)*17)+.47*peak((phase-.33)*22);
}

function initArteries() {
  // Three strands share a single draw. Local X is distance along the vessel,
  // Y and Z are radial coordinates. The instance matrix places each strand.
  const geometry=new THREE.BufferGeometry(), vertices=[],indices=[];
  for(let k=0;k<3;k++){
    const start=vertices.length/3, sides=k?5:10, spans=k?24:44;
    for(let j=0;j<=spans;j++)for(let i=0;i<sides;i++){
      const angle=i*2*Math.PI/sides;
      vertices.push(j/spans,angle,k);
      if(!j)continue;
      const a=start+(j-1)*sides+i, b=start+(j-1)*sides+(i+1)%sides;
      indices.push(a,b,a+sides,b,b+sides,a+sides);
    }
  }
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geometry.setIndex(indices);
  const uniforms={seconds:{value:0},motion:{value:1}};
  const material=new THREE.ShaderMaterial({
    uniforms,
    extensions:{derivatives:true}, // fwidth() on WebGL 1
    vertexShader:`
      uniform float seconds, motion;
      attribute vec3 tint;
      varying vec4 skin;
      varying vec3 viewDir, surface, team;
      void main() {
        float u=position.x, theta=position.y, strand=position.z;
        float span=length(instanceMatrix[0].xyz);
        float d=span*u;
        float phase=fract((seconds-instanceColor.r-d/${BLOOD_SPEED.toFixed(1)})/${BEAT_PERIOD});
        vec2 waves=(phase-vec2(.14,.33))*vec2(17.,22.);
        float pulse=dot(exp(-waves*waves),vec2(1.,.47))*motion;
        float offset=instanceColor.g;
        float bend=6.28318*u;
        float wave=sin(bend+offset)*sin(3.14159*u);
        float ripple=sin(d*.114-seconds*2.7+offset);
        vec2 axis=vec2(-1.6+2.8*wave,wave*min(span*.094,14.)+ripple*motion*.9);
        float valve=.5+.5*cos(d*.357+offset);
        float r=4.72+1.12*valve+.58*sin(.21*d)+3.05*pulse+2.7*pow(abs(2.*u-1.),6.);
        vec2 dir=vec2(cos(theta),sin(theta));
        if(strand>.5) {
          float twist=.043*d+offset+strand*3.14;
          axis+=vec2(cos(twist),sin(twist))*(r+1.15+1.44*sin(bend*2.));
          r=1.09+.41*valve+.53*pulse;
        }
        vec4 mv=modelViewMatrix*instanceMatrix*vec4(u,(axis+r*dir)*${LINK_WIDTH},1.);
        surface=normalMatrix*mat3(instanceMatrix)*vec3(0.,dir);
        viewDir=-mv.xyz;
        skin=vec4(d,offset,pulse,strand);
        team=tint;
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader:`
      varying vec4 skin;
      varying vec3 viewDir,surface,team;
      void main(){
        vec3 n=normalize(surface), eye=normalize(viewDir);
        vec3 key=normalize(vec3(-.44,.68,.59));
        float d=skin.x, pulse=skin.z;
        float seam=sin(d*.106+3.*n.x+2.*n.y);
        float fold=.5+.5*cos(d*.357+skin.y+seam*.62);
        float rib=smoothstep(.75,.967,fold);
        float fiber=.5+.5*cos(1.31*d+5.*seam+sin(n.y*16.));
        float close=1.-smoothstep(.9,3.2,fwidth(d));
        float thread=1.-smoothstep(.025,.15,abs(seam+.17*cos(d*.62)));
        vec3 tissue=mix(vec3(.102,.006,.037),vec3(.46,.029,.064),fold);
        tissue=mix(tissue,vec3(.71,.36,.19),rib*(.48+.38*seam));
        tissue*=.78+.32*fiber*close;
        // The two outer strands and the pulse wear the owner's colour; the trunk stays tissue.
        if(skin.w>.5)tissue=mix(skin.w>1.5?vec3(.115,.011,.065):vec3(.4,.028,.062),team*.62,.72);
        float gloss=pow(max(0.,dot(n,normalize(key+eye))),19.);
        float rim=pow(1.-clamp(dot(n,eye),0.,1.),2.);
        vec3 light=tissue*(.37+.92*max(0.,dot(n,key)))+vec3(.54,.18,.161)*gloss;
        light+=vec3(.23,.041,.097)*rim+vec3(.25,.014,.009)*thread;
        light+=mix(vec3(1.51,.176,.021),team*1.5,.62)*pulse*(.65+.75*thread-.51*rib+.2*close*fiber);
        gl_FragColor=vec4(light,1.);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
      }`
  });
  let batch;
  const delays=new Map(), matrix=new THREE.Matrix4(), data=new THREE.Color(), dye=new THREE.Color();
  let tints;
  function allocate(capacity){
    if(batch){scene.remove(batch);batch.dispose();geometry.dispose();} // frees the old tint buffer too
    geometry.setAttribute('tint',tints=new THREE.InstancedBufferAttribute(new Float32Array(capacity*3),3));
    batch=new THREE.InstancedMesh(geometry,material,capacity);
    batch.frustumCulled=false;
    batch.setColorAt(0,data.setRGB(0,0,0));
    batch.setMatrixAt(0,matrix.identity());
    batch.count=1; // include this shader in the loading pass
    scene.add(batch);
  }
  allocate(32);
  function reset(){delays.clear();batch.count=0;batch.visible=false;}
  function rebuild(links){
    reset();
    if(!links.length)return;
    if(links.length>batch.instanceMatrix.count)allocate(links.length*2);
    batch.count=0;
    const graph=new Map();
    for(const {a,b} of links){
      if(!graph.has(a))graph.set(a,[]);
      if(!graph.has(b))graph.set(b,[]);
      graph.get(a).push(b);graph.get(b).push(a);
    }
    function pump(root){
      if(delays.has(root.id))return;
      const queue=[root];
      delays.set(root.id,0);
      for(let i=0;i<queue.length;i++){
        const a=queue[i], delay=delays.get(a.id);
        for(const b of graph.get(a)){
          if(delays.has(b.id))continue;
          const dx=b.x-a.x,dz=b.y-a.y,d=Math.max(1,Math.hypot(dx,dz));
          delays.set(b.id,delay+d/BLOOD_SPEED);
          queue.push(b);
          matrix.makeRotationY(-Math.atan2(dz,dx));
          matrix.elements[0]=dx;matrix.elements[2]=dz;
          matrix.setPosition(a.x,0,a.y);
          batch.setMatrixAt(batch.count,matrix);
          dye.set(G.players[a.owner].color).toArray(tints.array,batch.count*3);
          batch.setColorAt(batch.count++,data.setRGB(delay,(a.id*2.7+b.id*.53)%6.28,0));
        }
      }
    }
    for(const a of graph.keys())if(a.type==='heartrock')pump(a);
    for(const a of graph.keys())pump(a); // isolated satellite colonies
    batch.visible=batch.count>0;
    batch.instanceMatrix.needsUpdate=batch.instanceColor.needsUpdate=tints.needsUpdate=true;
  }
  return {rebuild,reset,delay:id=>delays.get(id)||0,tick(){
    uniforms.seconds.value=reducedMotion.matches?0:G.time;
    uniforms.motion.value=reducedMotion.matches?0:1;
  }};
}
