'use strict';
// Ultra inspection meshes share the source rig and material. Split only the
// painted surfaces. All vertices on a hard crease keep the straight edge.
const inspectionCache=new WeakMap();
function inspectionBudget(e){
  if(e.def.supreme)return 200000;
  if(FACTIONS[e.def.faction]?.hq===e.type)return 150000;
  if(e.def.carry||e.def.builder)return 15000;
  if(e.kind==='building'||e.def.supply>=4)return 100000;
  return e.def.supply>=2||FACTIONS[e.def.faction]?.roles.mid===e.type?60000:25000;
}
function curvedHull(g,n){
  if(!g.index||n<2||!g.attributes.normal)return g;
  let levels=inspectionCache.get(g);
  if(!levels)inspectionCache.set(g,levels=new Map());
  if(levels.has(n))return levels.get(n);
  const h=new THREE.BufferGeometry(),ix=g.index.array,faces=ix.length/3;
  const stride=(n+1)*(n+2)/2,count=faces*stride;
  const indices=count>65535?new Uint32Array(faces*3*n*n):new Uint16Array(faces*3*n*n);
  const fields=Object.entries(g.attributes).map(([key,a])=>{
    const out=new a.array.constructor(count*a.itemSize);
    h.setAttribute(key,new THREE.BufferAttribute(out,a.itemSize,a.normalized));
    return [a.array,out,a.itemSize];
  });
  const p=g.attributes.position,N=g.attributes.normal,point=new THREE.Vector3(),normal=point.clone();
  const unique=new Map(),crease=new Uint8Array(p.count),root=new Uint32Array(p.count);
  for(let i=0;i<p.count;i++){
    const key=p.getX(i)+','+p.getY(i)+','+p.getZ(i),j=unique.get(key);
    root[i]=j??i;
    if(j===undefined)unique.set(key,i);
    else if(crease[j]||normal.fromBufferAttribute(N,j).dot(point.fromBufferAttribute(N,i))<.999)crease[i]=crease[j]=1;
  }
  // Per-edge curvature follows tangent planes. Mirrored charts agree at seams.
  const ab=point.clone(),bc=point.clone(),ca=point.clone(),va=point.clone(),vb=point.clone();
  function bend(i,j,out){
    out.set(0,0,0);
    if(crease[root[i]]||crease[root[j]])return;
    va.fromBufferAttribute(N,i);vb.fromBufferAttribute(N,j);
    if(va.dot(vb)<.45)return;
    point.fromBufferAttribute(p,j).sub(normal.fromBufferAttribute(p,i));
    out.addScaledVector(va,-.42*va.dot(point)).addScaledVector(vb,.42*vb.dot(point));
  }
  let vertex=0,write=0;
  for(let f=0;f<ix.length;f+=3){
    const a=ix[f],b=ix[f+1],c=ix[f+2];
    bend(a,b,ab);bend(b,c,bc);bend(c,a,ca);
    for(let row=0;row<=n;row++)for(let col=0;col<=n-row;col++,vertex++){
      const u=(n-row-col)/n,v=col/n,w=row/n;
      for(const [src,dst,size] of fields)for(let k=0;k<size;k++)
        dst[vertex*size+k]=u*src[a*size+k]+v*src[b*size+k]+w*src[c*size+k];
      point.fromBufferAttribute(h.attributes.position,vertex).addScaledVector(ab,u*v).addScaledVector(bc,v*w).addScaledVector(ca,w*u);
      point.toArray(h.attributes.position.array,vertex*3);
      normal.fromBufferAttribute(h.attributes.normal,vertex).normalize().toArray(h.attributes.normal.array,vertex*3);
      if(col+row<n){
        const j=vertex+n-row+1;
        indices[write++]=vertex;indices[write++]=vertex+1;indices[write++]=j;
        if(col+row<n-1){indices[write++]=vertex+1;indices[write++]=j+1;indices[write++]=j;}
      }
    }
  }
  h.setIndex(new THREE.BufferAttribute(indices,1));
  levels.set(n,h);return h;
}
// One refinement level per ship class avoids retaining a mesh for every
// possible remainder of the frame budget as fleets cross the viewport.
const inspectionLimit=650000;
let inspectionLeft=0;
function inspectHull(o,e,r){
  const state=o.userData;
  if(!state.parts?.length||!e.def.faction)return;
  let n=1;
  const threshold=Math.min(52,e.r*4);
  if(Q.detail===3&&r>threshold*(state.refined>1?.85:1)){
    const tris=state.baseTriangles??=state.parts.reduce((sum,[,g])=>sum+(g.index?.count||0)/3,0);
    const level=tris?Math.min(10,Math.floor(Math.sqrt(inspectionBudget(e)/tris))):1;
    const cost=tris*level*level;
    if(level>1&&cost<=inspectionLeft){
      n=level;inspectionLeft-=cost;
    }
  }
  if(state.refined===n)return;
  state.refined=n;
  if(!state.low)for(const [mesh,g] of state.parts)mesh.geometry=curvedHull(g,n);
}

// Moving external components are shared across instances and drawn in the
// normal part batches. Their transforms remain relative to the parent hull.
const inspectionGlass=new Map();
function glassFor(f){
  if(!inspectionGlass.has(f)){
    const bio=f==='marrow';
    const glass=new THREE.MeshPhysicalMaterial({color:bio?0xa4234b:0x6fffea,emissive:bio?0x46061d:0x046067,
      transparent:true,opacity:bio?.51:.66,depthWrite:false,roughness:.18,clearcoat:.85,side:THREE.DoubleSide});
    glass.onBeforeCompile=s=>{
      s.uniforms.circulation=marrowClock;
      // Keep the flow attached to the skin even when the camera pans.
      s.vertexShader='varying vec3 shellPoint;\n'+s.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nshellPoint=position;');
      s.fragmentShader='varying vec3 shellPoint; uniform float circulation;\n'+s.fragmentShader.replace('#include <output_fragment>',`
        float through=pow(1.-clamp(abs(dot(normal,normalize(vViewPosition))),0.,1.),2.);
        float band=sin(shellPoint.x*9.+sin(shellPoint.z*5.+shellPoint.y*3.)-circulation*3.);
        outgoingLight+=diffuseColor.rgb*(.62*through+.28*pow(.5+.5*band,8.));
        #include <output_fragment>`);
    };
    inspectionGlass.set(f,glass);
  }
  return inspectionGlass.get(f);
}
function fitExterior(o,e){
  const f=e.def.faction,k=moduleKit(f),bio=f==='marrow',sail=f==='caravan',station=e.kind==='building';
  const group=new THREE.Group(),parts=[],plates=[];
  group.scale.setScalar(e.r);o.add(group);
  function add(geo,mat,x,y,z,w,h,d,pose){
    const m=new THREE.Mesh(k[geo],mat==='glass'?glassFor(f):k[mat]);
    m.position.set(x,y,z);m.scale.set(w,h,d);m.receiveShadow=true;
    group.add(m);if(pose)parts.push({m,pose,x,y,z,w,h,d});return m;
  }
  const big=station||e.def.supreme||e.def.supply>=4;
  const span=station?.67:big?.52:.38;
  const pairs=big?4:2;
  for(const side of [-1,1]){
    for(let i=0;i<pairs;i++){
      const u=i/(pairs-1),x=(u-.5)*(big?1.13:.65),z=side*span*(.95-.17*Math.cos(6.28*u));
      const y=.23+.09*Math.sin(u*3.14);
      const first=group.children.length;
      if(bio){
        add('shell','glass',x,y-.074,z*.89,.22,.154,.23,'lung');
        const rib=add('shell',i%2?'tissue':'core',x,y,z,.24,.104,.18,'rib');
        rib.rotation.y=-side*.71;plates.push(rib);
        add('spar','signal',x+.04,y+.016,z*.89,.29,.052,.048,'pulse').rotation.y=-side*.71;
      }else if(sail){
        add('spar','signal',x,y*.66,z*.84,.43,.032,.029,'tether').rotation.y=Math.PI/2;
        const panel=add('shell',i%2?'core':'alloy',x,y,z*1.19,.32,.07,.119,'float');
        panel.rotation.y=-side*.54;plates.push(panel);
        add('shell','glass',x+.064,y+.033,z*1.19,.19,.055,.044,'float').rotation.y=-side*.54;
      }else{
        const plate=add('shell','core',x,y,z,.173,.072,.118);
        plate.rotation.y=side*.17;plates.push(plate);
        add('spar','alloy',x,y+.066,z,.266,.043,.036,'piston');
        add('spar','signal',x-.077,y+.069,z,.051,.049,.042,'heat');
        add('seat','alloy',x-.12,y+.056,z,.043,.08,.043);
      }
      // Fittings leave with their plate. A cutaway beneath exposes hot
      // conduits, muscle or a field emitter when the outer shell is lost.
      const panel=plates[plates.length-1];
      panel.userData.fittings=group.children.slice(first).filter(m=>m!==panel);
      const socket=add('shell',bio?'tissue':'core',x,y-.05,z*.94,.15,.048,.095);
      const conduit=add('spar','signal',x,y-.005,z*.94,.19,.031,.031);
      socket.rotation.y=conduit.rotation.y=panel.rotation.y;
      panel.userData.internals=[socket,conduit];
    }
    if(bio&&!station){
      const jaw=add('shell','alloy',.78,.08,side*.29,.4,.072,.091,'jaw');
      jaw.rotation.z=.11;
    }
  }
  if(sail){
    add('seat','core',0,.4,0,.215,.144,.215,'orbit');
    add('shell','glass',0,.48,0,.181,.21,.146,'orbit');
    for(let i=0;i<3;i++)add('spar','signal',0,.49,0,.14,.027,.028,'satellite').userData.angle=i*2.0944;
  }else if(!bio&&big){
    add('seat','core',-.33,.49,0,.12,.38,.12);
    add('shell','alloy',-.33,.67,0,.22,.071,.061,'radar');
    if(station){
      add('shell','core',.48,.32,0,.29,.11,.26);
      for(const side of [-1,1]){
        add('spar','alloy',.49,.434,side*.148,.45,.066,.072);
        add('spar','signal',.49,.427,side*.106,.42,.027,.023);
        add('seat','core',0,0,side,.045,.072,.045,'drone');
        add('shell','signal',0,.034,side,.026,.025,.026,'drone');
      }
    }
  }
  return {group,parts,plates};
}
function poseExterior(o,e,r){
  const state=o.userData;
  if(!state.file||!e.def.faction)return;
  const show=Q.detail>=2&&r>(state.exterior?.group.visible?24:30)&&!e.husk;
  if(!show){if(state.exterior)state.exterior.group.visible=false;return;}
  const kit=state.exterior??=fitExterior(o,e);
  const wasVisible=kit.group.visible&&state.lastExteriorPass===syncPass-1;
  state.lastExteriorPass=syncPass;
  kit.group.visible=true;
  const t=reducedMotion.matches?0:G.time;
  const shot=reducedMotion.matches?0:Math.exp(-3*Math.max(0,t-(e.firedAt??-99)));
  const open=e.built===false?e.progress:e.switchT>0?1-e.switchT/(e.switchTotal||1):1;
  for(const {m,pose,x,y,z,w,h,d} of kit.parts){
    const side=Math.sign(z),a=t*2.36+e.id+x*4+side*.7,b=Math.sin(a);
    switch(pose){
      case 'rib':m.rotation.x=side*(.44+.16*b);m.position.y=y+.036*b;break;
      case 'lung':m.scale.y=h*(1+.22*b);break;
      case 'jaw':m.rotation.y=side*(.18+.1*b-.58*shot);break;
      case 'pulse':m.scale.z=d*(1+.43*b+1.7*shot);break;
      case 'float':m.position.set(x,y+.044*b,z*(.61+.39*open+.043*b));m.rotation.x=side*(.28+.13*b);break;
      case 'tether':m.scale.x=w*(.69+.31*open+.14*b);break;
      case 'orbit':m.rotation.y=t*1.35;m.position.y=y+.035*b;break;
      case 'satellite':{const angle=t*1.55+m.userData.angle;m.position.set(.24*Math.cos(angle),y,.24*Math.sin(angle));m.rotation.y=-angle;break;}
      case 'piston':m.position.x=x-.067*shot;break;
      case 'heat':m.scale.x=w*(1+2.25*shot);break;
      case 'radar':m.rotation.y=t*1.39+e.id;break;
      case 'drone':m.position.set(.82*Math.cos(a),.47+y+.12*b,.82*b);break;
    }
  }
  const lost=e.built===false?0:Math.floor((1-e.hp/e.maxHp)*kit.plates.length*.82);
  for(let i=0;i<kit.plates.length;i++){
    const m=kit.plates[i],gone=(i*5)%kit.plates.length<lost;
    if(gone&&m.visible&&wasVisible&&!reducedMotion.matches){
      m.updateWorldMatrix(true,false);detachPanel(m,e);
    }
    m.visible=!gone;
    for(const part of m.userData.fittings)part.visible=!gone;
    for(const part of m.userData.internals)part.visible=gone;
  }
}

// Cosmetic fragments never enter the simulation, navigation grid or selection.
const shards=[];
function detachPanel(m,e){
  if(shards.length>=180)return;
  const piece=new THREE.Mesh(m.geometry,m.material);
  m.matrixWorld.decompose(piece.position,piece.quaternion,piece.scale);
  const a=Math.atan2(piece.position.z-e.y,piece.position.x-e.x)+.32*Math.sin(e.id+shards.length*2.4);
  shards.push({piece,start:piece.position.clone(),spin:piece.rotation.clone(),scale:piece.scale.clone(),a,t:G.time,r:e.r});
}
function driftPanels(){
  if(reducedMotion.matches||Q.detail<2){shards.length=0;return;}
  for(let i=shards.length-1;i>=0;i--){
    const {piece,start,spin,scale,a,t,r}=shards[i],age=G.time-t;
    if(age>=8){shards.splice(i,1);continue;}
    const d=r*(1-Math.exp(-age*1.8)+age*.22);
    piece.position.set(start.x+d*Math.cos(a),start.y+d*.34,start.z+d*Math.sin(a));
    if(!seen(piece.position.x,piece.position.z))continue;
    piece.rotation.set(spin.x+age*1.3,spin.y+age*2.6,spin.z+age*.71);
    piece.scale.copy(scale).multiplyScalar(Math.min(1,(8-age)*.54));
    submitParts(piece);
  }
}
function breachFX(e,r,along){
  if(Q.detail<2||r<13||e.husk||e.built===false||e.hp>=e.maxHp*.72||!e.def.faction)return;
  const bio=e.def.faction==='marrow',sail=e.def.faction==='caravan';
  const a=e.wound??e.id*1.34,t=reducedMotion.matches?0:G.time;
  const p=along(Math.cos(a)*e.r*.57,Math.sin(a)*e.r*.57);
  if(!p.s)return;
  const color=bio?'#b9fa51':sail?'#41ffff':'#ff7923',size=Math.min(30,r*.24)*(1-e.hp/e.maxHp);
  ctx.save();ctx.globalCompositeOperation='lighter';
  halo(p,size*1.65,color,.6+.17*Math.sin(t*13));
  if(!reducedMotion.matches)for(let i=0;i<9;i++){
    const u=(t*(i<5?1.9:.61)+i*.618+e.id*.11)%1;
    const angle=a+(e.angle||0)+Math.sin(i*87)*.68;
    const d=size*u*(i<5?2.6:3.5);
    const q={s:p.s,x:p.x+Math.cos(angle)*d,y:p.y+Math.sin(angle)*d-u*u*size};
    if(i<5)trail(q,{s:p.s,x:q.x+Math.cos(angle)*size*.26,y:q.y+Math.sin(angle)*size*.26},color,1.2,(1-u)*.9);
    else halo(q,size*(.34+u),bio?'#abcb53':sail?'#7ad8fa':u<.34?'#ff8225':'#aaaab4',.36*(1-u));
  }
  ctx.restore();
}
