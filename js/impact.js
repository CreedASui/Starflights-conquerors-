'use strict';

// Recover the bore(s) from the front rim of each moving gun in model space.
// Store coordinates, not mesh instances. A posed ship supplies the live matrix.
const bores=new Map();
function measureGun(type,model){
  const joint=model.getObjectByName('slide')||model.getObjectByName('head');
  if(!joint)return;
  joint.updateWorldMatrix(true,true);
  const inverse=joint.matrixWorld.clone().invert(),v=new THREE.Vector3(),vertices=[];
  let tip=-Infinity;
  joint.traverse(n=>{
    if(!n.isMesh)return;
    const p=n.geometry.attributes.position,m=inverse.clone().multiply(n.matrixWorld);
    for(let i=0;i<p.count;i++){
      v.fromBufferAttribute(p,i).applyMatrix4(m);
      if(v.x>tip)tip=v.x;
      if(v.x>=tip-.009)vertices.push(v.clone());
    }
  });
  const rim=vertices.filter(p=>p.x>=tip-.009);
  if(!rim.length)return;
  const center=points=>{
    const mid=new THREE.Box3().setFromPoints(points).getCenter(new THREE.Vector3());
    mid.x=tip;return mid;
  };
  const split=rim.every(v=>Math.abs(v.z)>.065)&&rim.some(v=>v.z>0)&&rim.some(v=>v.z<0);
  bores.set(type,split?[-1,1].map(sign=>center(rim.filter(v=>sign*v.z>0))):[center(rim)]);
}

// Ships without a moving gun use paired hardpoints. Marrow claws open
// around the gullet and snap outwards as the spine or beam leaves.
function poseMounts(o,e){
  if(!e.def.dmg||e.def.weapon==='fuse'||e.kind==='asteroid')return;
  const state=o.userData,bio=e.def.faction==='marrow';
  const builtIn=!bio&&((bores.has(e.type)&&(state.slide||state.head))||state.kit?.userData.deck);
  // The deck turret appears at tactical zoom. Do not fire the low-detail
  // launchers through it when the player zooms back in.
  if(state.mounts)state.mounts.visible=!builtIn;
  if(builtIn)return;
  const station=e.kind==='building',r=e.r,scale=modelScale(e)*r;
  if(!state.mounts){
    const kit=moduleKit(e.def.faction),frame=new THREE.Group();
    o.add(frame);state.mounts=frame;
    for(const side of [-1,1]){
      const mount=new THREE.Mesh(bio?kit.shell:kit.barrel,bio?kit.alloy:kit.core);
      mount.scale.set(bio?.35*scale:.53*scale,.085*scale,.083*scale);
      mount.position.set((station?.44:bio?.72:.63)*scale,(station?.43:bio?.13:.16)*scale,side*(station?.14:bio?.26:.32)*scale);
      mount.receiveShadow=true;
      const cap=new THREE.Mesh(kit.shell,kit.signal);
      cap.position.x=bio?.93:.49;cap.scale.set(.057,.42,.44);
      mount.add(cap);frame.add(mount);
    }
  }
  const mounts=state.mounts;
  if(station)mounts.rotation.y=-e.angle;
  const kick=reducedMotion.matches?0:Math.exp(-11*(G.time-(e.firedAt??-99)));
  mounts.children.forEach((m,i)=>{
    m.rotation.y=bio?(2*i-1)*(.27-.6*kick):0;
    m.rotation.z=bio?.11:0;
    m.position.x=((station?.44:bio?.72:.63)+(bio?.11:-.063)*kick)*scale;
  });
}
function muzzlePoint(e,port=0,slot){
  const o=objs.get(e.id),state=o?.userData;
  if(o?.visible){
    const joint=state.slide||state.head,tips=bores.get(e.type);
    const deck=state.kit?.userData[slot||'deck'];
    let v;
    if(!slot&&state.mounts?.visible){
      const cap=state.mounts.children[port%2].children[0];
      v=new THREE.Vector3().setFromMatrixPosition(cap.matrixWorld);
    }else if(!slot&&joint&&tips)v=tips[port%tips.length].clone().applyMatrix4(joint.matrixWorld);
    else if(deck?.userData.tips)v=new THREE.Vector3().setFromMatrixPosition(deck.userData.tips[port%2].matrixWorld);
    if(v)return {x:v.x,y:v.z,h:v.y};
  }
  return {x:e.x+e.r*Math.cos(e.angle),y:e.y+e.r*Math.sin(e.angle),h:flyH(e)+e.r*.2};
}
function drawMuzzle(f,k){
  const e=getEnt(f.srcId);if(!e||!isVisible(e))return;
  const m=muzzlePoint(e,f.port,f.slot),p=worldToScreen(m.x,m.y,m.h);
  if(!p.s)return;
  const heavy=f.source==='sovereign',size=(heavy?34:Math.min(14,5+e.r*.32))*p.s;
  const color=heavy?'#a08aff':f.faction==='marrow'?'#bafa75':f.faction==='caravan'?'#69fff1':'#ffab66';
  const strength=(1-k)**2*(reducedMotion.matches?.3:1);
  halo(p,size*1.85,color,strength);halo(p,size*.64,'#fff',strength);
  if(heavy&&!reducedMotion.matches){
    const end=worldToScreen(m.x+Math.cos(e.angle)*e.r*(.19+k*.7),m.y+Math.sin(e.angle)*e.r*(.19+k*.7),m.h);
    beam(p,end,color,4*p.s,strength);
    flecks(p,size*1.35,k,'#e6d8ff',9);
  }
}

// Bake a seamless height, fault and mineral map once. Sampling in object space
// keeps the geology fixed on rotating rocks without requiring UVs on basalt.
function strataMap(){
  const n=256,bytes=new Uint8Array(n*n*4),rand=makeRng(3709);
  const field=Float32Array.from({length:n*n},()=>rand());
  function noise(x,y,k){
    const X=x*k,Y=y*k,i=Math.floor(X),j=Math.floor(Y),u=X-i,v=Y-j;
    const at=(dx,dy)=>field[((j+dy)&(k-1))*n+((i+dx)&(k-1))];
    return (at(0,0)*(1-u)+at(1,0)*u)*(1-v)+(at(0,1)*(1-u)+at(1,1)*u)*v;
  }
  for(let i=0;i<n*n;i++){
    const u=i%n/n,v=Math.floor(i/n)/n;
    let detail=0;
    for(let j=3;j<9;j++)detail+=(noise(u,v,1<<j)-.5)*(.78**(j-3));
    const x=u*8+.44*detail,y=v*8+.35*detail;
    let first=9,next=9,layer=0;
    for(let h=-1;h<=1;h++)for(let w=-1;w<=1;w++){
      const a=Math.floor(x)+w,b=Math.floor(y)+h,k=((a&7)+(b&7)*8)*3;
      const d=(x-a-field[k])**2+(y-b-field[k+1])**2;
      if(d<first){next=first;first=d;layer=field[k+2];}
      else if(d<next)next=d;
    }
    bytes[4*i]=clamp(128+119*detail,0,255);
    bytes[4*i+1]=Math.min(255,620*(Math.sqrt(next)-Math.sqrt(first)));
    bytes[4*i+2]=layer*255;bytes[4*i+3]=255;
  }
  const map=new THREE.DataTexture(bytes,n,n);
  map.wrapS=map.wrapT=THREE.RepeatWrapping;map.generateMipmaps=true;
  map.minFilter=THREE.LinearMipmapLinearFilter;map.magFilter=THREE.LinearFilter;
  map.needsUpdate=true;return map;
}
const fractureTints={basalt:'#ffb175',ore:'#ffcc80',crystal:'#71eaff',iridium:'#bcff70'};
const rockPieces=new Map();
function prepareFragments(parent){
  // Closed wedges share their exterior edges until the impulse separates them.
  const ico=new THREE.IcosahedronGeometry(1,0),pos=ico.attributes.position;
  const point=i=>{
    const a=new THREE.Vector3().fromBufferAttribute(pos,i);
    return a.multiplyScalar(.96+.12*Math.sin(11*a.x+3*a.y+7*a.z));
  };
  const wedges=[];
  for(let i=0;i<pos.count;i+=3){
    const a=point(i),b=point(i+1),c=point(i+2),o=new THREE.Vector3();
    const center=a.clone().add(b).add(c).multiplyScalar(.25);
    const top=center.clone().normalize().multiplyScalar(1+.09*Math.sin(i));
    const vertices=[a,b,top,b,c,top,c,a,top,b,a,o,c,b,o,a,c,o];
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(vertices.flatMap(v=>v.clone().sub(center).toArray()),3));
    g.computeVertexNormals();
    wedges.push({g,center});
  }
  ico.dispose();
  for(const [rock,color] of Object.entries({basalt:0x778598,ore:0xb58a63,iridium:0x90b359,crystal:0x45bce6})){
    const mat=new THREE.MeshStandardMaterial({color});
    const group=new THREE.Group();
    for(const {g,center} of wedges){
      const piece=new THREE.Mesh(g,mat);
      if(!group.children.length)finishSurface(piece,true,false,false);
      piece.userData.center=center;piece.receiveShadow=true;
      group.add(piece);warmPart(parent,g,mat);
    }
    rockPieces.set(rock,group);glowSprite(fractureTints[rock]);
  }
}
function fractureWorld(){
  let count=0;
  for(const f of G.fx){
    if(f.type!=='shatter'||!seen(f.x,f.y)||!onScreen(f.x,f.y,f.size*5))continue;
    if(++count>10)break;
    const key=f.rock==='basalt'?'basalt_'+(1+f.id%6):variant({id:f.id,type:f.rock});
    if(f.t<.14&&(f.rock==='basalt'||loadedModels[key])){
      submitRock({...f,type:f.rock,r:f.radius,amount:0,maxAmount:1,hp:0,maxHp:1},key);
      continue;
    }
    if(reducedMotion.matches)continue;
    const group=rockPieces.get(f.rock);if(!group)continue;
    const t=Math.max(0,f.t-.14),k=t/(f.life-.14);
    group.position.set(f.x,0,f.y);group.rotation.y=f.id*1.7+f.spin*(G.time-f.t)*1.2;
    group.scale.setScalar(f.size);
    group.children.forEach((m,j)=>{
      const d=.5+.5*Math.sin(j*81.3+f.id);
      m.position.copy(m.userData.center).multiplyScalar(1+(1.3+3.9*d)*t);
      m.rotation.set(t*(2+d),t*Math.cos(j)*4,t*(d-.5)*7);
      m.scale.setScalar(clamp((1-k)*2.1,0,1));
    });
    submitParts(group);
  }
}
function drawFracture(f){
  const p=worldToScreen(f.x,f.y,0);if(!p.s)return;
  const r=f.size*p.s,color=fractureTints[f.rock],t=f.t-.14;
  ctx.save();
  if(t<0){
    const extent=clamp(f.t/.14,0,1);
    for(let j=0;j<7;j++){
      const a=f.id+j*2.4;
      let prev=p;
      for(let i=1;i<=6;i++){
        const b=a+.17*Math.sin(i*4+j),d=extent*i*r*.15;
        const q={x:p.x+Math.cos(b)*d,y:p.y+Math.sin(b)*d*.86,s:p.s};
        trail(prev,q,'#17151a',3.2);trail(prev,q,color,1.25,extent);prev=q;
      }
    }
  }else{
    const k=t/(f.life-.14),flash=Math.exp(-8*t);
    halo(p,r*(1.6+3*k),color,flash*(reducedMotion.matches?.32:1));
    if(!reducedMotion.matches){
      const edge=r*(.55+4.2*Math.sqrt(k));
      ctx.globalAlpha=flash*.7;ctx.strokeStyle=color;ctx.lineWidth=1.7;
      ctx.beginPath();ctx.ellipse(p.x,p.y,edge,edge*.67,.17,0,Math.PI*2);ctx.stroke();
      for(let j=0;j<7;j++){
        const a=j*2.4+f.id,d=r*(.25+k*2.75);
        sheet('smoke',{x:p.x+d*Math.cos(a),y:p.y+d*Math.sin(a),s:p.s},r*(.48+k*1.2),k,.36*(1-k));
      }
      flecks(p,r*5,Math.sqrt(k),color,32);
      flecks(p,r*2.75,Math.sqrt(k),'#fff5e6',16);
    }
  }
  ctx.restore();
}
