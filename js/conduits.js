'use strict';

let conduits;
const BEAT_PERIOD=1.72, BLOOD_SPEED=155;
function marrowPulse(t) {
  if(reducedMotion.matches)return 0;
  const beat=t/BEAT_PERIOD;
  const phase=beat-Math.floor(beat);
  const peak=x=>Math.exp(-x*x);
  return peak((phase-.14)*17)+.47*peak((phase-.33)*22);
}

// Find a port on an actual triangle of the deployed hull. Keep away from
// moving turrets, spinning rings, light sprites and articulated accessories.
function linkPort(e,dx,dz,d,model){
  const fallback=Math.min(e.r*.33,d*.38);
  if(!model)return new THREE.Vector3(fallback,0,0);
  const size=e.def.radius*modelScale(e);
  const reach=Math.min(e.r*1.35,d*.43)/size;
  const target=new THREE.Vector3(dx*reach,0,dz*reach);
  const tri=new THREE.Triangle(),p=new THREE.Vector3(),best=new THREE.Vector3();
  let score=Infinity;
  model.updateMatrixWorld(true);
  model.traverse(mesh=>{
    if(!mesh.isMesh||!mesh.geometry.index)return;
    let part=mesh;
    while(part&&part!==model){
      if(/^(head|core|spin|flame|legs|slide|gullet|feelers)$/i.test(part.name))return;
      part=part.parent;
    }
    if(/^(hot|lights)$/i.test(mesh.material.name))return;
    const g=mesh.geometry,v=g.attributes.position,ix=g.index.array;
    for(let j=0;j<ix.length;j+=3){
      tri.a.fromBufferAttribute(v,ix[j]).applyMatrix4(mesh.matrixWorld);
      tri.b.fromBufferAttribute(v,ix[j+1]).applyMatrix4(mesh.matrixWorld);
      tri.c.fromBufferAttribute(v,ix[j+2]).applyMatrix4(mesh.matrixWorld);
      tri.closestPointToPoint(target,p);
      const along=p.x*dx+p.z*dz;
      const cost=p.distanceToSquared(target)+.6*p.y*p.y+1.25*(dx*p.z-dz*p.x)**2+
        15*Math.max(0,along-.435*d/size)**2;
      if(cost<score){score=cost;best.copy(p);}
    }
  });
  if(!Number.isFinite(score))return new THREE.Vector3(fallback,0,0);
  // Inset the end slightly so that the flared foot intersects the hull.
  return new THREE.Vector3((dx*best.x+dz*best.z)*size-.85,best.y*size,(dx*best.z-dz*best.x)*size);
}

// Two halves per strand. Their free ends advance towards the splice without
// stretching a triangle across the empty gap. Each faction takes one draw.
function conduitGeometry(){
  const g=new THREE.BufferGeometry(),v=[],ix=[];
  for(let k=0;k<3;k++)for(let side=0;side<2;side++){
    const start=v.length/3,sides=k?6:10,spans=k?14:22;
    for(let j=0;j<=spans;j++)for(let i=0;i<sides;i++){
      v.push(j/spans,i*2*Math.PI/sides,k+3*side);
      if(!j)continue;
      const a=start+(j-1)*sides+i,b=start+(j-1)*sides+(i+1)%sides;
      if(side)ix.push(a,a+sides,b,b,a+sides,b+sides);
      else ix.push(a,b,a+sides,b,b+sides,a+sides);
    }
  }
  g.setAttribute('position',new THREE.Float32BufferAttribute(v,3));g.setIndex(ix);
  return g;
}
function conduitMaterial(faction,uniforms){
  return new THREE.ShaderMaterial({uniforms,defines:{[faction.toUpperCase()]:1},
    vertexShader:`
      uniform float seconds,motion;
      attribute vec3 portA,portB;
      varying vec3 eye,surface;
      varying vec4 skin;
      varying vec3 energy;
      void main(){
        float strand=mod(position.z,3.);
        float side=step(3.,position.z);
        float span=length(instanceMatrix[0].xyz);
        float gap=max(.1,span-portA.x-portB.x);
        float seed=instanceColor.g;
        float age=(seconds-instanceColor.b)/(.52+min(.54,gap*.0028));
        float grow=mix(1.,smoothstep(0.,1.,age),motion);
        float x=.5*position.x*grow;
        float u=mix(x,1.-x,side);
        float lengthwise=gap*u;
        float end=min(u,1.-u)*gap;
        float envelope=4.*u*(1.-u);
        float socket=1.-smoothstep(1.,min(9.,gap*.32)+1.,end);
        float t=seconds*motion;
        float opening=(1.-smoothstep(.82,1.,age))*motion;
        float tip=smoothstep(.86,1.,position.x)*opening;
        float weld=motion*exp(-pow(abs(age-1.)*6.,2.))*smoothstep(.69,1.,envelope);
        float fade=smoothstep(.03,.16,grow);
        vec2 dir=vec2(cos(position.y),sin(position.y));
        vec2 axis=mix(portA.yz,portB.yz,smoothstep(0.,1.,u));
        float wave=sin(6.283185*u+seed);
        float flex=min(1.,gap/54.);
        float pulse=0.,radius=1.;
        float travel=fract((lengthwise-t*76.)/65.+seed);
        pulse=exp(-pow(abs(travel-.5)*11.,2.))*motion;
        #ifdef MARROW
          float phase=fract((seconds-instanceColor.r-span*u/${BLOOD_SPEED.toFixed(1)})/${BEAT_PERIOD});
          vec2 beats=(phase-vec2(.14,.33))*vec2(17.,22.);
          pulse=dot(exp(-beats*beats),vec2(1.,.47))*motion;
          axis+=envelope*vec2(2.2*wave-2.,wave*min(gap*.083,10.)+.67*sin(lengthwise*.13-t*2.7+seed)*motion);
          float valve=.5+.5*cos(lengthwise*.357+seed);
          radius=3.32+.85*valve+.36*sin(lengthwise*.21)+1.85*pulse+2.54*socket;
          if(strand>.5){
            float a=.052*lengthwise+seed+strand*3.14159;
            axis+=vec2(cos(a),sin(a))*radius*(1.-socket*.42);
            radius=.84+.26*valve+.34*pulse;
          }
        #elif defined(CARAVAN)
          axis+=envelope*vec2(2.6+.65*sin(t*1.4+seed),sin(seed)*min(gap*.06,8.));
          radius=.47+2.83*socket+.65*pulse;
          if(strand>.5){
            float a=6.283185*u+strand*3.14159+t*1.12+seed;
            axis+=vec2(cos(a),sin(a))*envelope*flex*(3.35+.8*sin(t*1.62+seed));
            radius=.54+.23*pulse+.23*socket;
          }
        #else
          axis+=envelope*vec2(-min(gap*.056,7.),sin(seed)*min(gap*.026,4.));
          radius=1.44+2.36*socket;
          if(strand>.5){
            axis.y+=(strand-1.5)*3.95*(1.-socket*.53);
            radius=.82+.25*socket;
          }
        #endif
        // Close the growing tips into buds, then blend out the taper at contact.
        float taper=smoothstep(.91,1.,position.x)*opening;
        radius*=fade*mix(.63,1.,flex)*(1.-taper);
        vec3 local=vec3(mix(portA.x,span-portB.x,u)/span,axis+radius*dir);
        vec4 mv=modelViewMatrix*instanceMatrix*vec4(local,1.);
        surface=normalMatrix*mat3(instanceMatrix)*vec3(0.,dir);
        eye=-mv.xyz;
        skin=vec4(lengthwise,seed,pulse,strand);
        energy=vec3(socket,tip+weld,end);
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader:`
      varying vec3 eye,surface,energy;
      varying vec4 skin;
      void main(){
        vec3 n=normalize(surface),view=normalize(eye),key=normalize(vec3(-.44,.68,.59));
        float gloss=pow(max(0.,dot(n,normalize(key+view))),19.);
        float rim=pow(1.-clamp(dot(n,view),0.,1.),2.);
        float sun=.36+.87*max(0.,dot(n,key));
        float d=skin.x,pulse=skin.z,socket=energy.x;
        float ring=1.-smoothstep(.06,.19,abs(socket-.58));
        vec3 light,glow;
        #ifdef MARROW
          float seam=sin(d*.106+3.*n.x+2.*n.y);
          float fold=.5+.5*cos(d*.357+skin.y+seam*.62);
          float rib=smoothstep(.75,.967,fold);
          float fiber=.5+.5*cos(1.31*d+5.*seam+sin(n.y*16.));
          float thread=1.-smoothstep(.025,.15,abs(seam+.17*cos(d*.62)));
          vec3 tissue=mix(vec3(.102,.006,.037),vec3(.46,.029,.064),fold);
          tissue=mix(tissue,vec3(.71,.36,.19),rib*(.48+.38*seam));
          tissue*=.78+.32*fiber*(1.-smoothstep(.9,3.2,fwidth(d)));
          if(skin.w>.5)tissue=skin.w>1.5?vec3(.115,.011,.065):vec3(.4,.028,.062);
          light=tissue*sun+vec3(.54,.18,.161)*gloss+vec3(.23,.041,.097)*rim+vec3(.25,.014,.009)*thread;
          glow=vec3(1.51,.176,.021);
          light+=glow*pulse*(.65+.75*thread-.51*rib+.2*fiber);
        #elif defined(CARAVAN)
          glow=vec3(.24,1.46,1.23);
          light=skin.w<.5?vec3(.1,.51,.48):vec3(.12,.88,.73);
          light=mix(light,vec3(.93,.56,.22)*sun,socket)+glow*(ring+.8*pulse+.26*rim)+.39*gloss;
        #else
          glow=vec3(.18,.81,1.7);
          float bands=smoothstep(.84,.95,cos(.26*d));
          vec3 steel=mix(vec3(.105,.17,.25),vec3(.45,.54,.65),max(bands,socket));
          light=steel*sun+.47*gloss+.12*rim;
          light+=glow*(ring+.64*pulse+(skin.w<.5?.42:.025)*(1.-socket));
        #endif
        #ifdef MARROW
          light+=energy.y*vec3(1.95,.29,.047);
        #else
          light+=energy.y*(glow+vec3(.6));
        #endif
        gl_FragColor=vec4(light,1.);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
      }`
  });
}

function initConduits(){
  const uniforms={seconds:{value:0},motion:{value:1}},batches=new Map(),delays=new Map();
  const matrix=new THREE.Matrix4(),color=new THREE.Color();
  let previous=new Map(),snapshot=null;
  function allocate(faction,n){
    const old=batches.get(faction);
    if(old&&old.instanceMatrix.count>=n)return old;
    const capacity=Math.max(32,n*2);
    const g=conduitGeometry();
    for(const name of ['portA','portB'])g.setAttribute(name,new THREE.InstancedBufferAttribute(new Float32Array(capacity*3),3));
    const mesh=new THREE.InstancedMesh(g,old?.material||conduitMaterial(faction,uniforms),capacity);
    if(old){scene.remove(old);old.dispose();old.geometry.dispose();}
    mesh.frustumCulled=false;mesh.setColorAt(0,color.setRGB(0,0,0));
    mesh.count=0;mesh.visible=false;
    batches.set(faction,mesh);scene.add(mesh);return mesh;
  }
  for(const f of ['marrow','charter','caravan'])allocate(f,1).visible=true; // warm all three programs
  const model=e=>typeof loadedModels==='undefined'?null:loadedModels[e.type];
  const tag=e=>[e.id,e.owner,e.type,e.x,e.y,e.r,model(e)?.uuid].join(':');
  function sync(){
    uniforms.seconds.value=reducedMotion.matches?0:G.time;
    uniforms.motion.value=reducedMotion.matches?0:1;
    // No per-frame string keys, geometry searches or uploads on stable networks.
    let cursor=0,changed=!snapshot;
    for(const {a,b} of G.links){
      if(!stationOnline(a)||!stationOnline(b)||!isVisible(a)||!isVisible(b))continue;
      const old=snapshot?.[cursor++];
      if(!old||old.a!==a||old.b!==b||old.x!==a.x||old.y!==a.y||old.u!==b.x||old.v!==b.y||
         old.r!==a.r||old.s!==b.r||old.ma!==model(a)||old.mb!==model(b)){changed=true;break;}
    }
    if(!changed&&cursor===snapshot.length)return;
    const links=G.links.filter(({a,b})=>stationOnline(a)&&stationOnline(b)&&isVisible(a)&&isVisible(b));
    snapshot=links.map(({a,b})=>({a,b,x:a.x,y:a.y,u:b.x,v:b.y,r:a.r,s:b.r,ma:model(a),mb:model(b)}));
    delays.clear();
    const graph=new Map(),counts=new Map(),next=new Map();
    for(const {a,b} of links){
      const faction=G.players[a.owner].faction;
      counts.set(faction,(counts.get(faction)||0)+1);
      if(!graph.has(a))graph.set(a,[]);
      if(!graph.has(b))graph.set(b,[]);
      graph.get(a).push(b);graph.get(b).push(a);
    }
    for(const [f] of batches)allocate(f,counts.get(f)||0).count=0;
    // The simulation supplies a minimum spanning forest. Root each tree at
    // its HQ so that heartbeat delays propagate in the direction of flow.
    function pump(root){
      if(delays.has(root.id))return;
      const queue=[root];delays.set(root.id,0);
      for(let i=0;i<queue.length;i++){
        const a=queue[i],delay=delays.get(a.id);
        for(const b of graph.get(a)){
          if(delays.has(b.id))continue;
          const dx=b.x-a.x,dz=b.y-a.y,d=Math.hypot(dx,dz);
          if(d<.001)continue;
          delays.set(b.id,delay+d/BLOOD_SPEED);queue.push(b);
          const mesh=batches.get(G.players[a.owner].faction);
          const key=a.id<b.id?tag(a)+'/'+tag(b):tag(b)+'/'+tag(a);
          let edge=previous.get(key);
          if(!edge){
            const ports=new Map();
            ports.set(a.id,linkPort(a,dx/d,dz/d,d,model(a)));
            ports.set(b.id,linkPort(b,-dx/d,-dz/d,d,model(b)));
            edge={ports,start:reducedMotion.matches?G.time-2:G.time};
          }
          next.set(key,edge);
          const first=edge.ports.get(a.id),last=edge.ports.get(b.id);
          const attrs=mesh.geometry.attributes;
          attrs.portA.setXYZ(mesh.count,first.x,first.y,first.z);
          attrs.portB.setXYZ(mesh.count,last.x,last.y,-last.z);
          matrix.makeRotationY(-Math.atan2(dz,dx));
          matrix.elements[0]=dx;matrix.elements[2]=dz;
          matrix.setPosition(a.x,0,a.y);
          mesh.setMatrixAt(mesh.count,matrix);
          mesh.setColorAt(mesh.count++,color.setRGB(delay,(a.id*2.7+b.id*.53)%6.28,edge.start));
        }
      }
    }
    for(const b of graph.keys())if(['heartrock','command','ark'].includes(b.type))pump(b);
    for(const b of graph.keys())pump(b);
    previous=next;
    for(const mesh of batches.values()){
      mesh.visible=mesh.count>0;
      if(!mesh.visible)continue;
      mesh.geometry.attributes.portA.needsUpdate=mesh.geometry.attributes.portB.needsUpdate=true;
      mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true;
    }
  }
  return {sync,delay:id=>delays.get(id)||0,reset(){
    previous.clear();delays.clear();snapshot=null;
    for(const mesh of batches.values()){mesh.count=0;mesh.visible=false;}
  }};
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
