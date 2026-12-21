'use strict';

// Shared GPU resources. The same shapes and shaders are used by warm-up,
// construction, final installations and wreckage. No gameplay RNG here.
const hullSections=new Map(),breaks=[],cloudPool=[];
let rogueBody,ancientShapes;
function toggleBattleCamera(e){
  if(UI.battleCam){
    Object.assign(cam,UI.battleCam.restore);UI.battleCam=null;clampCam();return;
  }
  if(!e||!isVisible(e)){say('Select a visible ship or station first');return;}
  UI.battleCam={id:e.id,restore:{x:cam.x,y:cam.y,zoom:cam.zoom},since:G.time};
  say('Battle camera · Esc or F4 to exit');
}
function trackBattleCamera(dt,pan){
  const focus=UI.battleCam,e=getEnt(focus.id);
  if(!e||!isVisible(e)||pan){toggleBattleCamera();return;}
  const alpha=reducedMotion.matches?1:1-Math.exp(-dt*6);
  const target=getEnt(e.aim),other=target&&isVisible(target)&&dist(e,target)<700?target:e;
  const zoom=clamp(1.92-dist(e,other)/430,.84,1.92);
  cam.zoom+=(zoom-cam.zoom)*alpha;
  cam.x+=((e.x*.66+other.x*.34)-cam.x)*alpha;
  cam.y+=((e.y*.66+other.y*.34)-cam.y)*alpha;
  clampCam();
}
function buildBattleKit(group,e,mega,part,f,r){
  const bio=f==='marrow',sail=f==='caravan';
  if(e.carrier){
    group.userData.bays=[];
    for(const side of [-1,1]){
      const z=side*r*.74;
      part(group,'spar','alloy',0,0,z*.52,.44*r,.19*r,.96*r);
      part(group,'shell','core',0,.06*r,z,1.04*r,.21*r,.25*r);
      part(group,'spar',f,.06*r,.255*r,z,1.34*r,.04*r,.13*r);
      for(const dir of [-1,1]){
        const door=part(group,bio?'shell':'spar','alloy',dir*r*.32,r*.29,z,r*(bio?.34:.62),r*.073,r*.24);
        door.userData={side:dir,x:door.position.x};group.userData.bays.push(door);
      }
      for(let j=0;j<5;j++)part(group,'spar',f,(j-2)*r*.28,.18*r,z*1.22,.12*r,.055*r,.045*r);
    }
  }
  if(e.refit){
    const siege=e.refit==='siege',jam=e.refit==='jammer';
    for(const s of [-1,1]){
      part(group,jam?'rim':e.refit==='marines'?'shell':'barrel','alloy',.31*r,.38*r,s*.41*r,
        r*(jam?.21:siege?1.83:.74),r*(jam?.21:.095),r*.105).rotation.y=s*.09;
      part(group,'seat',f,.31*r,.44*r,s*.41*r,r*.083);
    }
  }
  if(!mega||fleetHulls[mega])return;
  const root=new THREE.Group();group.add(root);group.userData.project=root;
  if(mega==='massdriver'){
    for(const side of [-1,1]){
      part(root,'spar','core',r*.73,r*.69,r*.2*side,r*3.6,r*.36,r*.2);
      part(root,'spar',f,r*1.1,r*.86,r*.2*side,r*2.7,r*.055,r*.055);
      for(let j=0;j<5;j++)part(root,'seat','alloy',r*(.55*j-.35),.76*r,.29*side*r,.12*r,.34*r,.12*r);
    }
  }else if(mega==='planet'){
    part(root,'orb','planet',0,-.42*r,0,1.2*r);
    for(let i=0;i<9;i++){
      const a=i*2*Math.PI/9;
      part(root,'fang','tissue',Math.cos(a)*r*.99,.19*r,Math.sin(a)*r*.99,.28*r,1.18*r,.23*r).rotation.set(0,-a,-.61,'YXZ');
    }
  }else if(mega==='vortex'||mega==='chrono'||mega==='mantle'){
    for(let i=0;i<3;i++)part(root,'rim',i===1?'alloy':f,0,r*.66,0,r*(1.15-.17*i)).rotation.set(.53+i*.81,i,0);
    part(root,'orb',mega==='vortex'?'core':f,0,r*.66,0,r*.53);
  }else if(mega==='citadel'||mega==='infestation'||mega==='evolution'){
    for(let i=0;i<6;i++){
      const a=i*Math.PI/3;
      part(root,bio?'shell':'seat',bio?'tissue':'alloy',Math.cos(a)*r*1.42,r*.24,Math.sin(a)*r*1.42,.22*r,r*1.6,.22*r).rotation.z=bio?Math.PI/2:0;
      part(root,'orb',f,Math.cos(a)*r*1.42,r*.95,Math.sin(a)*r*1.42,.15*r);
    }
  }
}
// Split original indexed surfaces into longitudinal sections in model space.
// They share the vertex data, but can be assembled or drift independently.
function cutSections(model){
  model.updateMatrixWorld(true);
  const groups=Array.from({length:6},()=>new THREE.Group());
  const v=new THREE.Vector3();
  model.traverse(m=>{
    if(!m.isMesh||!m.geometry.index||m.name.toLowerCase()==='flame')return;
    const g=m.geometry,ix=g.index.array,p=g.attributes.position;
    const bins=groups.map(()=>[]),xs=new Float32Array(p.count);
    for(let i=0;i<p.count;i++)xs[i]=v.fromBufferAttribute(p,i).applyMatrix4(m.matrixWorld).x;
    for(let i=0;i<ix.length;i+=3){
      const x=(xs[ix[i]]+xs[ix[i+1]]+xs[ix[i+2]])/3;
      bins[clamp(Math.floor(3+x*3),0,5)].push(ix[i],ix[i+1],ix[i+2]);
    }
    bins.forEach((indices,j)=>{
      if(!indices.length)return;
      const section=new THREE.BufferGeometry();
      for(const [key,attr] of Object.entries(g.attributes))section.setAttribute(key,attr);
      section.setIndex(indices);
      const piece=new THREE.Mesh(section,m.material);
      piece.matrix.copy(m.matrixWorld);piece.matrixAutoUpdate=false;
      groups[j].add(piece);
    });
  });
  return groups;
}
function breakHull(e,o){
  if(Q.detail<1||e.kind!=='unit'||e.def.supply<4||breaks.length>=14||!hullSections.has(e.type))return;
  breaks.push({t:G.time,x:e.x,y:e.y,a:e.angle,r:e.r,scale:o.children[0].scale.x,sections:hullSections.get(e.type)});
}
function driftHalves(){
  for(let i=breaks.length-1;i>=0;i--){
    const {x,y,r,a,t,scale,sections}=breaks[i],age=G.time-t;
    if(age>5||reducedMotion.matches){breaks.splice(i,1);continue;}
    for(let j=0;j<6;j++){
      const s=j<3?-1:1,d=r*s*(1-Math.exp(-age*1.5)+age*.24);
      const g=sections[j];
      g.position.set(x+d*Math.cos(a),18+age*r*.07,y+d*Math.sin(a));
      if(!seen(g.position.x,g.position.z))continue;
      g.rotation.set(s*age*.43,-a+s*age*.23,s*age*.09,'YXZ');
      g.scale.setScalar(scale*Math.min(1,(5-age)*.55));submitParts(g);
    }
  }
}
function assembly(b){
  if(b.kind!=='building'||!b.built||!stationOnline(b))return;
  const hull=b.job&&fleetHulls[b.job.key],type=hull?FACTIONS[b.def.faction].roles[b.job.key==='carrier'?'heavy':'supreme']:b.queue[0];
  if(!type)return;
  const p=clamp(hull?1-b.job.left/b.job.duration:b.prodT/UNITS[type].buildTime,0,1);
  return {type,p,x:b.x,y:b.y+b.r*1.5,r:Math.min(b.r*.9,UNITS[type].radius*1.22)};
}
function shipyardArt(e,r){
  if(Q.detail<1||r<14||e.kind!=='building')return;
  const a=assembly(e);if(!a)return;
  const sections=hullSections.get(a.type);if(!sections)return;
  for(let j=0;j<6&&j<=a.p*6;j++){
    const g=sections[j],lift=reducedMotion.matches?0:Math.max(0,1-(a.p*6-j));
    g.position.set(a.x,14+lift*a.r,a.y);
    g.rotation.set(0,0,0);g.scale.setScalar(a.r);submitParts(g);
  }
}
function makeBlastCloud(){
  const material=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    uniforms:{gas:{value:solarNoise??=cloudNoise()},age:{value:0},tint:{value:new THREE.Color()}},
    vertexShader:`varying vec2 point;
      void main(){point=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 point; uniform sampler2D gas;uniform float age;uniform vec3 tint;
      void main(){
        float tr=1.;vec3 radiance=vec3(0.);
        for(int i=0;i<9;i++){
          vec3 q=vec3(point,float(i)*.22-.88);
          vec2 wisps=texture2D(gas,q.xy*.71+vec2(q.z*.31,age*.17)).rg;
          float r=length(q)+.36*(wisps.x-.5);
          float mass=(1.-smoothstep(.56,.94,r))*smoothstep(.16,.76,wisps.y)*.49;
          radiance+=tr*mass*mix(tint,vec3(1.,.86,.61),1.-smoothstep(.16,.77,r+age*.42));
          tr*=1.-mass;
        }
        gl_FragColor=vec4(radiance*2.2,(1.-age)*(1.-age));
        #include <encodings_fragment>
      }`
  });
  const m=new THREE.Mesh(new THREE.PlaneGeometry(2,2),material);
  m.frustumCulled=false;m.renderOrder=6;return m;
}
function battleWorld(){
  driftHalves();
  let count=0;
  if(Q.detail>=2&&!reducedMotion.matches)for(const f of G.fx){
    if(count>=cloudPool.length)break;
    if(f.type!=='explosion'||f.size<21||!seen(f.x,f.y)||!onScreen(f.x,f.y,f.size*3))continue;
    const m=cloudPool[count++],k=f.t/f.life;
    m.visible=true;m.position.set(f.x,23,f.y);m.quaternion.copy(camera3.quaternion);
    m.scale.setScalar(f.size*(.52+2.2*Math.sqrt(k)));
    m.material.uniforms.age.value=k;
    m.material.uniforms.tint.value.set(f.impact==='marrow'?'#cbfa51':f.impact==='caravan'?'#73dfff':'#ff5121');
  }
  hideRest(cloudPool,count);
  const h=G.front.hazard,active=h&&G.time>=h.at;
  if(rogueBody){
    rogueBody.visible=!!active&&h.kind==='rogue';
    if(rogueBody.visible){rogueBody.position.set(h.x,35,h.y);rogueBody.rotation.y=reducedMotion.matches?0:G.time*.15;}
  }
  if(active&&h.kind==='ancient'&&ancientShapes){
    for(const ship of h.ships){
      ancientShapes.position.set(ship.x,36,ship.y);
      ancientShapes.rotation.y=-ship.phase-(G.time-h.at)*.19-Math.PI/2;
      submitParts(ancientShapes);
    }
  }
}
function resetBattleArt(){
  breaks.length=0;hideRest(cloudPool,0);if(rogueBody)rogueBody.visible=false;
  UI.battleCam=null;
}
function drawBattleEffects(vis,t){
  const h=G.front.hazard;
  ctx.save();ctx.textAlign='center';ctx.font='bold 11px system-ui';
  if(h?.kind){
    const age=G.time-h.at,active=age>=0;
    const x=active?h.x:clamp(h.x,0,G.size),y=h.y;
    const p=worldToScreen(x,y,20);
    ctx.strokeStyle=h.kind==='ion'?'#71bdff':'#ffb462';ctx.lineWidth=2;ctx.setLineDash([10,8]);
    gCircle(x,y,h.r);ctx.stroke();ctx.setLineDash([]);
    if(h.kind==='rogue'){
      for(const s of [-1,1]){gLine(0,y+s*h.r,G.size,y+s*h.r);ctx.stroke();}
    }
    if(h.kind==='fracture'){
      const dx=-Math.sin(h.theta)*h.r,dy=Math.cos(h.theta)*h.r;
      for(let i=0;i<12;i++){
        const f=i/6-1,g=(i+1)/6-1,offset=j=>23*Math.sin(j*47+t*4);
        beam(worldToScreen(x+f*dx+offset(i),y+f*dy,18),worldToScreen(x+g*dx+offset(i+1),y+g*dy,18),'#be81ff',active?4:1,.75);
      }
    }
    if(h.kind==='neutron'&&!active){
      const a=t*1.75,d=Math.min(260,20-age*9);
      for(const s of [-1,1]){const q=worldToScreen(x+Math.cos(a)*s*d,y+Math.sin(a)*s*d,20);halo(q,65*q.s,'#78d8ff');halo(q,24*q.s,'#fff');}
    }
    if(active&&h.front){
      ctx.strokeStyle='#ffecba';ctx.lineWidth=3;gCircle(x,y,h.front);ctx.stroke();
      ctx.strokeStyle='#ff87495c';ctx.lineWidth=12;gCircle(x,y,h.front*.98);ctx.stroke();
    }else if(active&&p.s)halo(p,h.r*p.s,h.kind==='eclipse'?'#a958ce':'#5695ff',.16);
    if(p.s){ctx.fillStyle='#ffe0a3';ctx.fillText(h.name+' · '+buildClock(active?h.duration-age:-age),p.x,p.y-32);}
  }
  for(const e of vis){
    if(e.owner<0)continue;
    const p=worldToScreen(e.x,e.y,flyH(e)),r=e.r*p.s;
    if(!p.s)continue;
    if(e.transferUntil>G.time){
      const source=getEnt(e.donor);
      if(source&&isVisible(source))beam(p,worldToScreen(source.x,source.y,0),'#68eaff',2,.63);
    }
    if(e.boarding){
      const target=getEnt(e.boarding.id);
      if(target&&isVisible(target))beam(p,worldToScreen(target.x,target.y,flyH(target)),'#ffde7d',3,.9);
    }
    if(e.def.shield&&e.focus!=null&&shieldUp(e)){
      ctx.strokeStyle='#87fff4';ctx.lineWidth=3;gCircle(e.x,e.y,e.def.shield.radius,e.focus-Math.PI/3,e.focus+Math.PI/3);ctx.stroke();
    }
    if(e.mega&&auraRadius[e.mega]&&stationOnline(e)&&selSet.has(e.id)){
      ctx.strokeStyle='#81ecdfb0';ctx.lineWidth=1.5;gCircle(e.x,e.y,auraRadius[e.mega]);ctx.stroke();
    }
    if(r<9)continue;
    if(e.driveOut>G.time||e.gunOut>G.time||e.infected>G.time||e.boarding){
      ctx.fillStyle='#ffbc87';ctx.fillText(e.boarding?'Boarding':e.infected>G.time?'Infected':e.driveOut>G.time?'Engine hit':'Gun offline',p.x,p.y+r+12);
    }
    if(e.kind!=='building'||Q.detail<1)continue;
    const site=assembly(e)||(e.job||!e.built?{x:e.x,y:e.y,r:e.r,p:e.job?1-e.job.left/e.job.duration:e.progress}:null);
    if(!site)continue;
    const bio=e.def.faction==='marrow',sail=e.def.faction==='caravan',c=bio?'#ee937c':sail?'#62fff1':'#ffb061';
    const weld=worldToScreen(site.x+(site.p*2-1)*site.r,site.y,16);
    for(let i=0;i<3;i++){
      const a=i*2.0944+t*(sail?1.7:.88);
      const pod=worldToScreen(site.x+site.r*1.4*Math.cos(a),site.y+site.r*Math.sin(a),23+6*Math.cos(2*a));
      if(!pod.s)continue;
      beam(pod,weld,c,bio?2:1,.52);halo(pod,7,c);
      ctx.save();ctx.translate(pod.x,pod.y);ctx.rotate(a);ctx.fillStyle=c;
      if(bio){ctx.beginPath();ctx.ellipse(0,0,5,2.8,0,0,6.284);ctx.fill();}
      else if(sail){ctx.beginPath();ctx.moveTo(5,0);ctx.lineTo(-3,3);ctx.lineTo(-3,-3);ctx.fill();}
      else{ctx.fillRect(-4,-2,8,4);ctx.fillStyle='#18334a';ctx.fillRect(-2,-2,4,4);}
      ctx.restore();
    }
  }
  if(!reducedMotion.matches)for(const f of G.fx){
    if(f.type!=='escape'||!seen(f.x,f.y))continue;
    const k=f.t/f.life;
    for(let j=0;j<6;j++){
      const a=f.angle+j*2.4,d=f.size*(.65+3*k);
      const pod=worldToScreen(f.x+Math.cos(a)*d,f.y+Math.sin(a)*d,15+42*k);
      const tail=worldToScreen(f.x+Math.cos(a)*(d-12),f.y+Math.sin(a)*(d-12),12+42*k);
      trail(tail,pod,f.faction==='marrow'?'#9dff63':'#68e4ff',1.8,1-k);halo(pod,5,'#fff',1-k);
    }
  }
  ctx.restore();
}

// Compile with the same instancing, vertex attributes and lighting as combat.
// A tiny but real draw uploads buffers too. Keep the shared materials alive.
function warmPart(parent,geometry,material){
  const sample=new THREE.InstancedMesh(geometry,material,1);
  sample.setMatrixAt(0,new THREE.Matrix4().makeScale(.01,.01,.01));
  sample.frustumCulled=false;sample.receiveShadow=true;parent.add(sample);
}
function warmBattleArt(parent){
  const kit=stationParts();
  for(const [type,model] of Object.entries(loadedModels)){
    if(!UNITS[type])continue;
    const sections=cutSections(model);hullSections.set(type,sections);
    for(const g of sections)for(const m of g.children)warmPart(parent,m.geometry,m.material);
  }
  for(const f of Object.keys(FACTIONS)){
    const k=moduleKit(f);
    for(const geo of [k.spar,k.seat,k.shell,k.fang,k.barrel,kit.arc,kit.rim]){
      warmPart(parent,geo,k.core);
    }
    for(const m of [k.alloy,k.signal,k.tissue])warmPart(parent,k.shell,m);
    if(f!=='charter')warmPart(parent,k.shell,glassFor(f));
  }
  warmPart(parent,kit.planetMesh,kit.planet);
  rogueBody=new THREE.Mesh(kit.planetMesh,kit.planet);rogueBody.scale.setScalar(126);
  rogueBody.visible=false;scene.add(rogueBody);
  ancientShapes=new THREE.Group();
  const k=moduleKit('caravan');
  for(const side of [-1,0,1]){
    const wing=new THREE.Mesh(k.shell,side?k.alloy:k.signal);
    wing.scale.set(side?35:43,side?7:13,side?10:15);
    wing.position.set(side?-10:4,0,side*19);wing.rotation.y=side*.55;ancientShapes.add(wing);
  }
  for(let i=0;i<8;i++){
    const m=makeBlastCloud();m.visible=false;scene.add(m);cloudPool.push(m);
    const sample=new THREE.Mesh(m.geometry,m.material);sample.frustumCulled=false;parent.add(sample);
  }
  for(const color of ['#fff','#cbfa51','#ee937c','#62fff1','#ffb061','#87fff4','#78d8ff','#ffde7d','#a958ce','#5695ff','#be81ff','#68e4ff','#9dff63','#68eaff'])glowSprite(color);
}
let refinedReady=false;
async function warmCloseViews(stage){
  if(refinedReady||Q.detail!==3||!warmGroup)return;
  const samples=new THREE.Group(),models=Object.entries(loadedModels);
  let i=0;
  for(const [type,m] of models){
    const def=UNITS[type]||BUILDINGS[type];
    if(!def?.faction)continue;
    const e={type,def,kind:UNITS[type]?'unit':'building',r:def.radius};
    const o=m.clone(true);bindHull(o);inspectionLeft=inspectionLimit;inspectHull(o,e,200);
    for(const [mesh,g] of o.userData.parts)if(mesh.geometry!==g)warmPart(samples,mesh.geometry,mesh.material);
    if(++i%3===0){stage(53+Math.floor(19*i/models.length),'Preparing close-up hulls');await paintFrame();}
  }
  warmGroup.add(samples);refinedReady=true;
}
