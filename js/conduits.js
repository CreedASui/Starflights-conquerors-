'use strict';

// Station links. Each faction style is one instanced draw. A link is a few numbers
// (its two ends, socket heights, birth and death times) and the vertex shader grows,
// retracts, sways and pulses it, so a frame costs a few uniform writes. Buffers are
// only rewritten when the links you can see change.
let conduits;
// Find a port on an actual triangle of the deployed hull. Keep away from
// moving turrets, spinning rings, light sprites and articulated accessories.
function linkPort(e,dx,dz,model){
  const fallback=e.r*.33;
  if(!model)return new THREE.Vector3(fallback,0,0);
  const size=e.def.radius*modelScale(e);
  const reach=e.r*1.35/size;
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
      const cost=p.distanceToSquared(target)+.6*p.y*p.y+1.25*(dx*p.z-dz*p.x)**2;
      if(cost<score){score=cost;best.copy(p);}
    }
  });
  if(!Number.isFinite(score))return new THREE.Vector3(fallback,0,0);
  // Inset the end slightly so that the flared foot intersects the hull.
  return new THREE.Vector3((dx*best.x+dz*best.z)*size-.85,best.y*size,(dx*best.z-dz*best.x)*size);
}

// Each deployed station has a permanent set of sockets. Build the entire rack
// once per template in building coordinates, independent of its neighbours.
const anchorLayouts=new Map();
let anchorPaint;
function stationAnchors(e,model){
  const cached=anchorLayouts.get(e.type);
  if(cached&&cached.model===model&&cached.r===e.r)return cached;
  const bio=e.def?.faction==='marrow',alien=e.def?.faction==='caravan';
  const count=['command','heartrock','ark'].includes(e.type)?6:4;
  const radius=Math.min(5.8,Math.max(3.65,e.r*.166));
  const ports=[],positions=[],colors=[],normals=[],lights=[];
  const pose=new THREE.Object3D(),part=new THREE.Object3D();
  function add(g,color,x,y,z,turn=0,lit=0){
    part.position.set(x,y,z);part.rotation.z=turn;part.updateMatrix();
    g.applyMatrix4(part.matrix).applyMatrix4(pose.matrix);
    const rgb=new THREE.Color(color),v=g.attributes.position,n=g.attributes.normal;
    for(let i=0;i<(g.index?.count??v.count);i++){
      const j=g.index?g.index.getX(i):i;
      positions.push(v.getX(j),v.getY(j),v.getZ(j));
      normals.push(n.getX(j),n.getY(j),n.getZ(j));
      colors.push(rgb.r,rgb.g,rgb.b);lights.push(lit);
    }
  }
  const drum=(top,bottom,h,sides=8)=>new THREE.CylinderGeometry(top,bottom,h,sides);
  const oval=(x,y,z)=>new THREE.SphereGeometry(1,8,5).scale(x,y,z);
  for(let i=0;i<count;i++){
    const angle=i*2*Math.PI/count,dx=Math.cos(angle),dz=Math.sin(angle);
    const seat=linkPort(e,dx,dz,model);
    const base=new THREE.Vector3(dx*seat.x-dz*seat.z,seat.y,dz*seat.x+dx*seat.z);
    // The back of the shoe is buried in the static shell. The swivel centre
    // doubles as the exact start of the cable, including on off-centre decks.
    const center=base.clone().addScaledVector(new THREE.Vector3(dx,.32,dz),radius*.86);
    if(ports.some(p=>p.distanceTo(center)<1.65*radius))continue;
    ports.push(center);
    pose.position.copy(center);pose.rotation.y=-angle;pose.scale.setScalar(radius);pose.updateMatrix();
    if(bio){
      add(oval(1.58,.95,1.15),'#712337',-.57,-.18,0);
      add(drum(.96,1.17,.52,10),'#be5b44',0,.28,0);
      add(oval(.77,.44,.77),'#4a1024',0,.55,0);
      add(oval(.5,.38,.5),'#ff6e22',0,.7,0,0,.8);
      for(const s of [-1,1])add(drum(.04,.34,1.26,5),'#f2c886',-.18,.68,s*.83,-.38);
    }else if(alien){
      add(oval(1.57,.74,.93),'#946134',-.55,-.19,0);
      add(drum(.94,1.12,.55,12),'#124454',0,.14,0);
      add(new THREE.TorusGeometry(.78,.165,5,14).rotateX(Math.PI/2),'#ffda8e',0,.51,0);
      add(oval(.54,.6,.54),'#2cead5',0,.52,0,0,1.1);
      for(const s of [-1,1])add(oval(1.28,.26,.2),'#ffe4a6',-.19,.32,s*.93,.29);
    }else{
      add(new THREE.BoxGeometry(1.94,1.16,1.86),'#394961',-.68,-.26,0);
      add(drum(1.11,1.21,.87),'#172c40',0,.02,0);
      add(drum(.99,1.07,.31),'#d5e4e9',0,.54,0);
      add(drum(.76,.76,.22),'#102035',0,.73,0);
      add(drum(.46,.46,.13),'#69dfff',0,.86,0,0,1.25);
      for(const s of [-1,1]){
        add(new THREE.BoxGeometry(1.59,.56,.36),'#df6b29',-.43,.23,s*.96);
        add(drum(.16,.16,.15,6),'#d0dfea',-.81,.56,s*.96);
      }
    }
  }
  const geometry=new THREE.BufferGeometry();
  for(const [name,values] of [['position',positions],['normal',normals],['color',colors],['lamp',lights]])
    geometry.setAttribute(name,new THREE.Float32BufferAttribute(values,name==='lamp'?1:3));
  if(!anchorPaint){
    anchorPaint=new THREE.MeshStandardMaterial({vertexColors:true,metalness:.34,roughness:.36});
    anchorPaint.onBeforeCompile=s=>{
      s.vertexShader='attribute float lamp; varying float powerLamp;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n powerLamp=lamp;');
      s.fragmentShader='varying float powerLamp;\n'+s.fragmentShader.replace('#include <emissivemap_fragment>','totalEmissiveRadiance+=powerLamp*vColor.rgb;');
    };
  }
  const layout={model,r:e.r,ports,geometry};
  anchorLayouts.set(e.type,layout);
  return layout;
}
function attachStationAnchors(o,e,model){
  const rack=new THREE.Mesh(stationAnchors(e,model).geometry,anchorPaint);
  rack.name='stationSockets';rack.receiveShadow=true;
  o.add(rack);
}
function selectAnchor(e,other,model,used){
  const ports=stationAnchors(e,model).ports;
  const dx=other.x-e.x,dz=other.y-e.y,dist=Math.hypot(dx,dz)||1;
  let best,bestScore=Infinity;
  for(const p of ports){
    const along=(p.x*dx+p.z*dz)/dist;
    const lateral=(p.z*dx-p.x*dz)/dist;
    // Prefer a socket facing the destination. Fan out to adjacent free
    // sockets on crowded junctions, never reroute an existing connection.
    const score=Math.hypot(dist-along,lateral)+.49*Math.abs(lateral)+
      (used.has(p)?e.r*1.45:0)+4*Math.max(0,along-dist*.48);
    if(score<bestScore){bestScore=score;best=p;}
  }
  used.add(best);
  return best;
}

const LINK_STYLES=['charter','caravan','marrow'], LINK_NEVER=1e9;
const LINK_VERTEX=`
  #define PI 3.14159265
  uniform float now, seconds, motion, grow, lockT, flick, retract, width, height, sag, sway, every, beat, blood;
  attribute vec3 shape;      // ring radius, part tag, clamp number
  attribute vec4 ends;       // a.x, a.z, b.x, b.z; a is the end the link grew from
  attribute vec4 edge;       // socket heights at a and b, +1 when a is on the headquarters side (-1: b), seed
  attribute vec4 life;       // born, died, how it breaks (0 split, 1 back into a, 2 back into b), heartbeat delay at the hub end
  attribute vec3 tint;
  varying vec3 vN, vEye, vTint;
  varying vec4 vInfo;        // part tag, lock flash, fade, bright tip
  varying vec4 vSkin;        // distance from the hub end, seed, heartbeat, part
  void main() {
    vec2 A=ends.xy, D=ends.zw-A;
    float dist=max(length(D),.001);
    vec2 dir=D/dist, side=vec2(-dir.y,dir.x);
    float s=0., L=dist;
    float age=motion>.5 ? now-life.x : 1e4, gone=now-life.y;
    bool dying=gone>0.;
    float g=clamp(age/grow,0.,1.); g=1.-(1.-g)*(1.-g)*(1.-g);
    float k=smoothstep(flick,flick+retract,gone);
    // the visible span is [0,hi] from a plus [lo,L] from b
    float hi=L*g, lo=L;
    if(dying) {
      if(life.z<.5) { hi=min(hi,L*.5*(1.-k)); lo=L-L*.5*(1.-k); }
      else if(life.z<1.5) hi=min(hi,L*(1.-k));
      else { hi=0.; lo=L*k; }
    }
    float flash=age>=grow ? exp(-3.*(age-grow)/lockT) : 0.;
    float part=position.z, th=position.y, r=shape.x, pos, uu=0., tip=0.;
    bool span=part<.5 || (part>2.5 && part<3.5);
    if(span) {
      float t0=position.x*L, t=t0;
      if(t0>hi && t0<lo) { t=t0-hi<lo-t0 ? hi : lo; r=0.; }
      else if(hi<lo) {
        float c=t0<=hi ? hi-t0 : t0-lo;
        r*=smoothstep(0.,1.5,c);
        if(!dying) tip=1.-smoothstep(0.,7.,c);
      }
      pos=s+t; uu=t/max(L,1.);
    } else if(part<1.5) {
      pos=s+position.x;
      r*=dying ? (life.z>1.5 ? 0. : 1.-smoothstep(.55,1.,k)) : 1.;
    } else if(part<2.5) {
      pos=s+L-position.x; th=-th;
      r*=dying ? (life.z>.5 && life.z<1.5 ? 0. : 1.-smoothstep(.55,1.,k)) : smoothstep(grow*.8,grow,age)*(1.+.25*flash);
    } else {
      float n=clamp(floor(L/every),0.,6.), t=L*shape.z/(n+1.);
      pos=s+t+position.x; uu=t/max(L,1.);
      r*=step(shape.z,n)*(t<=hi || t>=lo ? 1. : 0.);
    }
    float hubD=edge.z>0. ? pos : dist-pos, bow=sin(PI*uu), pulse=0.;
    vec2 lat=vec2(0.);
#if STYLE==0
    if(part<.5) r*=width;
#elif STYLE==1
    // two light cables that hang a little and sway; a fresh one is thrown and settles
    float thrown=2.2*exp(-age*2.2)*sin(age*9.);
    lat.x+=sway*bow*(sin(.8*seconds+edge.w)+thrown)*motion;
    lat.y-=min(L*.04,sag)*bow;
    if(span) { lat.x+=(part<.5 ? .8 : -.8)*(1.-bow); r*=width; }
#else
    float phase=fract((seconds-life.w-hubD/blood)/beat);
    vec2 waves=(phase-vec2(.14,.33))*vec2(17.,22.);
    pulse=max(dot(exp(-waves*waves),vec2(1.,.47))*motion,flash);
    float valve=cos(hubD*.357+edge.w);
    lat.x+=min(L*.05,6.)*sin(2.*PI*uu+edge.w)*bow;
    lat.y+=sin(hubD*.114-seconds*2.7+edge.w)*motion*.5*bow;
    float trunk=width*(1.+.58*pow(abs(2.*uu-1.),4.))+.25*valve+.7*pulse;
    if(part<.5) r*=trunk*(1.-.45*k);
    else if(span) {
      float twist=.043*hubD+edge.w;
      lat+=vec2(cos(twist),sin(twist))*(trunk+.15)*bow;
      r*=(.4+.12*pulse)*(1.-.45*k);
    } else r*=1.+.12*pulse;
#endif
    if(!dying) r*=1.+.5*tip;
    vec2 base=A+dir*pos+side*lat.x;
    vec3 n=vec3(0.,cos(th),0.)+vec3(side.x,0.,side.y)*sin(th);
    vec3 P=vec3(base.x,mix(edge.x,edge.y,clamp(pos/dist,0.,1.))+lat.y,base.y)+n*r;
    vN=n; vEye=cameraPosition-P; vTint=tint;
    float fade=dying ? (gone<flick ? .3+.7*step(0.,sin(gone*70.)) : 1.-k) : 1.;
    vInfo=vec4(shape.y,flash,fade,tip);
    vSkin=vec4(hubD,edge.w,pulse,part);
    gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
  }`;
const LINK_FRAGMENT=`
  uniform float seconds, motion, glow, every, flow, dim;
  uniform vec3 key, metal, shade, trim;
  varying vec3 vN, vEye, vTint;
  varying vec4 vInfo, vSkin;
  void main() {
    vec3 n=normalize(vN), eye=normalize(vEye);
    float lamb=max(dot(n,key),0.), rim=pow(1.-clamp(dot(n,eye),0.,1.),2.);
    float tag=vInfo.x, flash=vInfo.y, fade=vInfo.z, tip=vInfo.w, part=vSkin.w, lit=0.;
    float f=fract((vSkin.x+seconds*flow)/every);
#if STYLE==0
    // engineered power conduit: brushed spine, a thin lit seam on top, dashes running home
    vec3 c=mix(shade,tag>1.5 ? trim : metal,.5+.5*n.y)*(.28+.8*lamb)+rim*.16*vec3(.6,.8,1.);
    float dash=motion*smoothstep(0.,.03,f)*(1.-smoothstep(.18,.22,f));
    if(part<.5) lit=smoothstep(.6,.95,n.y)*(.45+1.1*dash);
    if(tag>.5 && tag<1.5) lit=1.;
#elif STYLE==1
    // light tether: pale cables, gold clasps, beads of light drifting home
    vec3 c=(tag>.5 ? trim : mix(shade,metal,.5+.5*n.y))*(.3+.85*lamb)+rim*.14*metal;
    if(part<.5 || part>2.5) lit=motion*(1.-smoothstep(.5,.9,abs(f-.5)*every))*1.4;
    if(tag>1.5) lit=.8;
#else
    // living vein: the artery tissue, thinner; the capillary wears the owner's colour
    float d=vSkin.x, pulse=vSkin.z;
    float seam=sin(d*.106+3.*n.x+2.*n.y);
    float fold=.5+.5*cos(d*.357+vSkin.y+seam*.62);
    float rib=smoothstep(.75,.967,fold);
    float close=1.-smoothstep(.9,3.2,fwidth(d));
    float thread=1.-smoothstep(.025,.15,abs(seam+.17*cos(d*.62)));
    vec3 tissue=mix(vec3(.102,.006,.037),vec3(.46,.029,.064),fold);
    tissue=mix(tissue,vec3(.71,.36,.19),rib*(.48+.38*seam));
    if(part>2.5) tissue=mix(vec3(.4,.028,.062),vTint*.62,.72);
    float gloss=pow(max(0.,dot(n,normalize(key+eye))),19.);
    vec3 c=tissue*(.37+.92*lamb)+vec3(.54,.18,.161)*gloss+vec3(.23,.041,.097)*rim+vec3(.25,.014,.009)*thread;
    c+=mix(vec3(1.51,.176,.021),vTint*1.5,.62)*pulse*(.65+.75*thread-.51*rib)*fade;
    c=mix(vec3(.21,.2,.2)*(.4+.8*lamb),c,fade);      // a dying vein pales to husk grey
    flash*=.3; tip*=.4;
#endif
    vec3 hue=vTint*glow;
    c=c*(.45+.55*fade)+hue*(dim*lit*fade+2.5*tip+(part>.5 && part<2.5 ? 3. : .6)*flash);
    gl_FragColor=vec4(c,1.);
    #include <tonemapping_fragment>
    #include <encodings_fragment>
  }`;

// A template is rings of vertices: position = (along, angle, part), shape = (radius, tag, clamp number).
// Parts: 0 tube / first cable / trunk (along = share of the span), 1 and 2 the sockets at a and b
// (along = world units out of the hull), 3 second cable / capillary, 4 clamp rings.
function linkTemplate(style,low) {
  const S=LINKS[style], pos=[], shape=[], index=[];
  const rows=n=>Array.from({length:n+1},(_,j)=>[j/n,1,0]);
  function strip(part,sides,rings,k=0) {
    const start=pos.length/3;
    rings.forEach(([x,r,tag],j)=>{
      for(let i=0;i<sides;i++){
        pos.push(x,i*2*Math.PI/sides,part);shape.push(r,tag,k);
        if(j){const a=start+(j-1)*sides+i,b=start+(j-1)*sides+(i+1)%sides;index.push(a,b,a+sides,b,b+sides,a+sides);}
      }
    });
  }
  const w=S.width, q=S.socket;
  if(style==='charter') {
    strip(0,low?4:6,rows(low?14:28));
    const collar=[[-2,0,0],[-2,q,0],[.8,q,0],[.8,q+.15,1],[1.4,q+.15,1],[1.4,q*.5,0],[2.6,w*1.2,0],[2.6,0,0]];
    strip(1,low?5:8,collar);strip(2,low?5:8,collar);
    if(!low)for(let k=1;k<=6;k++)strip(4,6,[[-.6,0,2],[-.6,S.clamp,2],[.6,S.clamp,2],[.6,0,2]],k);
  } else if(style==='caravan') {
    strip(0,low?4:5,rows(low?12:24));strip(3,low?4:5,rows(low?12:24));
    const clasp=[[-1.6,0,1],[-1.6,q,1],[1.2,q,1],[1.2,q+.08,2],[1.6,q*.75,2],[1.6,0,1]];
    strip(1,low?5:6,clasp);strip(2,low?5:6,clasp);
  } else {
    strip(0,low?5:8,rows(low?12:24));
    if(!low)strip(3,4,rows(16));
    const root=[[-3,0,0],[-3,q,0],[1.5,q*.85,0],[4.5,q*.66,0],[8,w*1.3,0],[8,0,0]];
    strip(1,low?5:8,root);strip(2,low?5:8,root);
  }
  const g=new THREE.InstancedBufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('shape',new THREE.Float32BufferAttribute(shape,3));
  g.setIndex(index);
  return g;
}

function initConduits() {
  const col=new THREE.Color(), hue=new THREE.Color();
  const shared={now:{value:0},seconds:{value:0},motion:{value:1},dim:{value:1},
    key:{value:new THREE.Vector3(-1,.83,.33).normalize()},grow:{value:LINKS.grow},lockT:{value:LINKS.lock},
    flick:{value:LINKS.flicker},retract:{value:LINKS.retract},beat:{value:BEAT_PERIOD},blood:{value:BLOOD_SPEED}};
  let low=null;
  const styles=LINK_STYLES.map((name,i)=>{
    const S=LINKS[name], u={...shared};
    for(const k of ['width','height','sag','sway','every','flow','glow'])u[k]={value:S[k]||0};
    for(const k of ['metal','shade','trim'])u[k]={value:new THREE.Color(S[k])};
    if(S.grow)u.grow={value:S.grow};
    const material=new THREE.ShaderMaterial({uniforms:u,defines:{STYLE:i},vertexShader:LINK_VERTEX,fragmentShader:LINK_FRAGMENT,
      extensions:{derivatives:true}}); // fwidth() on WebGL 1
    const mesh=new THREE.Mesh(new THREE.BufferGeometry(),material);
    mesh.frustumCulled=false;mesh.matrixAutoUpdate=false;
    scene.add(mesh);
    return {name,S,u,mesh,cap:0,n:0,lit:new THREE.Color(S.lit),ends:null,edge:null,life:null,tint:null};
  });
  function allocate(st,cap) {
    const old=st.mesh.geometry, g=linkTemplate(st.name,low);
    st.cap=cap;
    for(const [k,size] of [['ends',4],['edge',4],['life',4],['tint',3]])g.setAttribute(k,st[k]=new THREE.InstancedBufferAttribute(new Float32Array(cap*size),size));
    old.dispose();st.mesh.geometry=g;
  }
  function shapes() {
    const want=typeof Q!=='undefined' && Q.links==='low';
    if(want===low)return;
    low=want;
    for(const st of styles)allocate(st,Math.max(16,st.cap));
  }
  shapes();

  // Records of every link the sim reports, keyed by its pair of station ids.
  const recs=[], byKey=new Map(), delays=new Map(), graph=new Map(), linked=new Map();
  let seen=null, primed=false, dirty=true, gen=0, clock=0, lastReal=-1, lastGame=-1, movedAt=-1, drawn=0;
  const keyOf=(a,b)=>a.id<b.id ? a.id*4194304+b.id : b.id*4194304+a.id;
  const gone=e=>e.dead||e.husk;
  const view=(a,b)=>isVisible(a)&&isVisible(b);
  const cue=(r,type)=>{
    if(r.owner!==G.human||typeof playCue!=='function'||typeof worldToScreen!=='function')return;
    playCue(type,worldToScreen((r.ax+r.bx)/2,(r.az+r.bz)/2));
  };
  function place(r,a,b) {
    r.a=a;r.b=b;r.ax=a.x;r.az=a.y;r.bx=b.x;r.bz=b.y;r.pa=r.pb=null;
  }
  function kill(r) {
    if(!primed||!r.vis||reducedMotion.matches){r.died=-LINK_NEVER;return;} // dropped on the next pass
    r.died=clock;r.mode=gone(r.a) ? 2 : gone(r.b) ? 1 : 0;
    cue(r,'unlink');
  }
  // The sim rebuilt its network: find links that are new or gone.
  function diff() {
    gen++;linked.clear();
    for(const r of recs)if(r.died===LINK_NEVER){linked.set(r.a.id,1);linked.set(r.b.id,1);}
    for(const l of G.links){
      const {a,b}=l;
      if(!stationOnline(a)||!stationOnline(b))continue;
      const key=keyOf(a,b);let r=byKey.get(key);
      if(r && r.died===LINK_NEVER){r.gen=gen;continue;}
      if(!r){r={key,seed:(a.id*2.7+b.id*.53)%6.28};byKey.set(key,r);recs.push(r);}
      // grow out of the station that was already on the network (else the older one)
      const fromA=linked.has(a.id)!==linked.has(b.id) ? linked.has(a.id) : a.id<b.id;
      fromA ? place(r,a,b) : place(r,b,a);
      r.owner=a.owner;r.style=Math.max(0,LINK_STYLES.indexOf(G.players[a.owner].faction));
      r.vis=view(a,b);r.gen=gen;r.died=LINK_NEVER;r.mode=0;r.flow=1;r.delay=0;
      r.born=primed&&r.vis ? clock : -LINK_NEVER;
      if(r.born===clock)cue(r,'link');
    }
    for(const r of recs)if(r.died===LINK_NEVER && r.gen!==gen)kill(r);
    primed=true;dirty=true;
  }
  // Breadth-first from each headquarters: flow runs home and the Marrow heartbeat runs out.
  function walk() {
    delays.clear();graph.clear();
    for(const r of recs){
      if(r.died!==LINK_NEVER||!r.vis)continue;
      for(const [x,y] of [[r.a,r.b],[r.b,r.a]]){let list=graph.get(x);if(!list)graph.set(x,list=[]);list.push(y);}
    }
    function pump(root) {
      if(delays.has(root.id))return;
      const queue=[root];delays.set(root.id,0);
      for(let i=0;i<queue.length;i++){
        const a=queue[i], delay=delays.get(a.id);
        for(const b of graph.get(a)){
          if(delays.has(b.id))continue;
          delays.set(b.id,delay+Math.max(1,Math.hypot(b.x-a.x,b.y-a.y))/BLOOD_SPEED);
          queue.push(b);
        }
      }
    }
    const hubs=typeof FACTIONS!=='undefined' ? Object.values(FACTIONS).map(F=>F.hq) : ['heartrock'];
    for(const a of graph.keys())if(hubs.includes(a.type))pump(a);
    for(const a of graph.keys())pump(a); // isolated outposts beat from their oldest station
    for(const r of recs){
      if(r.died!==LINK_NEVER||!r.vis)continue;
      const da=delays.get(r.a.id)||0, db=delays.get(r.b.id)||0;
      r.flow=da<=db ? 1 : -1;r.delay=Math.min(da,db);
    }
  }
  function rebuild() {
    dirty=false;walk();
    for(const st of styles)st.n=0;
    for(const r of recs)if(r.vis)styles[r.style].n++;
    // Reserve the sockets of surviving links before assigning any new ones.
    const used=new Map();
    function sockets(e){
      if(!used.has(e))used.set(e,new Set());
      return used.get(e);
    }
    for(const r of recs)if(r.died===LINK_NEVER && r.pa){
      sockets(r.a).add(r.pa);sockets(r.b).add(r.pb);
    }
    drawn=0;
    for(const st of styles){if(st.n>st.cap)allocate(st,st.n*2);drawn+=st.n;st.n=0;}
    for(const r of recs){
      if(!r.vis)continue;
      const st=styles[r.style], i=st.n++, S=st.S;
      if(!r.pa && typeof loadedModels!=='undefined'){
        r.pa=selectAnchor(r.a,r.b,loadedModels[r.a.type],sockets(r.a));
        r.pb=selectAnchor(r.b,r.a,loadedModels[r.b.type],sockets(r.b));
      }
      const a=r.pa,b=r.pb;
      st.ends.setXYZW(i,r.ax+(a?.x||0),r.az+(a?.z||0),r.bx+(b?.x||0),r.bz+(b?.z||0));
      st.edge.setXYZW(i,a?.y??S.height,b?.y??S.height,r.flow,r.seed);
      st.life.setXYZW(i,r.born,r.died,r.mode,r.delay);
      const team=G.players[r.owner].color||'#ffffff';
      if(r.style===2)col.set(team);else col.copy(st.lit).lerp(hue.set(team),LINKS.owner);
      st.tint.setXYZ(i,col.r,col.g,col.b);
    }
    for(const st of styles){
      for(const k of ['ends','edge','life','tint'])st[k].needsUpdate=true;
      st.mesh.geometry.instanceCount=st.n;st.mesh.visible=st.n>0;
    }
  }
  // Link animations run on their own clock: it follows real time while the game runs and holds while it is paused.
  function advance(dt) {clock+=dt;shared.now.value=clock;}
  function sync() {
    const real=typeof performance!=='undefined' ? performance.now()/1000 : 0;
    if(G.time!==lastGame){lastGame=G.time;movedAt=real;}
    if(lastReal>=0 && real-movedAt<.15)advance(Math.min(real-lastReal,.1));
    lastReal=real;
    const motion=reducedMotion.matches ? 0 : 1;
    shared.seconds.value=motion ? G.time : 0;shared.motion.value=motion;
    const zoom=typeof cam!=='undefined' && cam ? cam.zoom : 1;
    // calmer glow when a big network fills the screen or the camera is far out
    shared.dim.value=(1-.3*Math.min(1,Math.max(0,(drawn-12)/48)))*(.55+.45*Math.min(1,Math.max(0,(zoom-.35)/.55)));
    if(G.links!==seen){seen=G.links;diff();}
    for(let i=0;i<recs.length;i++){
      const r=recs[i];
      if(r.died!==LINK_NEVER){
        if(r.died<0 || clock-r.died>LINKS.flicker+LINKS.retract+.05){
          byKey.delete(r.key);recs[i]=recs[recs.length-1];recs.pop();i--;dirty=true;continue;
        }
      } else if(!stationOnline(r.a)||!stationOnline(r.b)){kill(r);dirty=true;continue;}
      else if(r.a.x!==r.ax||r.a.y!==r.az||r.b.x!==r.bx||r.b.y!==r.bz){place(r,r.a,r.b);dirty=true;}
      const vis=view(r.a,r.b);
      if(vis!==r.vis){r.vis=vis;dirty=true;} // fog only shows or hides, it never animates
    }
    if(dirty)rebuild();
  }
  function reset() {
    recs.length=0;byKey.clear();delays.clear();seen=null;primed=false;dirty=true;
    shapes();
    // One collapsed link per style keeps the shaders in the loading pass; the next sync hides them.
    for(const st of styles){
      st.life.setXYZW(0,-LINK_NEVER,-LINK_NEVER,0,0);st.ends.setXYZW(0,0,0,1,0);
      for(const k of ['ends','life'])st[k].needsUpdate=true;
      st.mesh.geometry.instanceCount=1;st.mesh.visible=true;
    }
  }
  reset();
  return {sync,reset,advance,delay:id=>delays.get(id)||0,
    stats:()=>({links:drawn,clock,draws:styles.filter(s=>s.mesh.visible).length,
      triangles:styles.reduce((t,s)=>t+(s.mesh.visible?s.mesh.geometry.index.count/3*s.mesh.geometry.instanceCount:0),0)})};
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
