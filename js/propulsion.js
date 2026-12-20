'use strict';

// Projectiles share lighting and depth with ships. One geometry and one
// instanced draw per visible weapon family, including the smaller escorts.
const munitions=new Map();
function munitionGeometry(faction){
  const positions=[],colors=[],normals=[];
  function surface(points,color){
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
    g.computeVertexNormals();
    positions.push(...points);normals.push(...g.attributes.normal.array);
    const c=new THREE.Color(color);
    for(let i=0;i<points.length;i+=3)colors.push(c.r,c.g,c.b);
  }
  function barrel(profile,palette){
    const point=(k,j)=>[profile[k][0],profile[k][1]*Math.cos(j*Math.PI/5),profile[k][1]*Math.sin(j*Math.PI/5)];
    for(let i=1;i<profile.length;i++){
      const v=[];
      for(let j=0;j<10;j++)v.push(...point(i-1,j),...point(i-1,j+1),...point(i,j),...point(i,j),...point(i-1,j+1),...point(i,j+1));
      surface(v,palette[i-1]);
    }
  }
  const marrow=faction==='marrow',drift=faction==='caravan';
  if(marrow)barrel([[-6,.3],[-4,1.2],[-1,1.55],[1,1.42],[7,.1]],['#882438','#c73829','#f57b2a','#eddbab']);
  else if(drift)barrel([[-6,.26],[-3,1.23],[1,1.05],[7,0]],['#258e91','#ffcf82','#7ae7e2']);
  else barrel([[-6,1],[-5,.8],[-4.7,1.08],[-3,1.09],[-2.6,1],[1.3,1],[1.9,1.02],[2.2,1],[3.9,.91],[5.6,.48],[6,0]],
    ['#2d4258','#acb8be','#384a62','#ff752d','#e5eaf1','#e64d18','#203453','#d1ddea','#7488a4','#121d32']);
  for(let i=0;i<4;i++){
    const a=i*Math.PI*.5+.33;
    const shape=marrow?[[-6.7,2.4],[-2,.9],[3,.55],[-2,1.7]]:
      drift?[[-6.4,2.5],[-2,.7],[4,.36],[.2,1.65]]:
      [[-5.8,2.55],[-5.1,.78],[-1.65,.8],[-4.5,2.55]];
    const point=([x,r],twist)=>[x,r*Math.cos(a+twist),r*Math.sin(a+twist)];
    const apex=point([-3,1.37],.26);
    for(let j=0;j<4;j++)surface([...point(shape[j],0),...point(shape[(j+1)%4],0),...apex],
      marrow?(j%2?'#ffd476':'#9a3841'):drift?(j%2?'#26c8cc':'#fff3cb'):(j%2?'#c0d8e1':'#325378'));
  }
  const geometry=new THREE.BufferGeometry();
  for(const [name,data] of [['position',positions],['color',colors],['normal',normals]])
    geometry.setAttribute(name,new THREE.Float32BufferAttribute(data,3));
  return geometry;
}
function weaponBatch(name){
  if(!munitions.has(name)){
    const mesh=new THREE.InstancedMesh(munitionGeometry(name),
      new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,metalness:.34,roughness:.36}),96);
    mesh.frustumCulled=false;mesh.count=0;mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(mesh);munitions.set(name,mesh);
  }
  const mesh=munitions.get(name);
  if(mesh.count===mesh.instanceMatrix.count){
    const next=new THREE.InstancedBufferAttribute(new Float32Array(mesh.count*32),16);
    next.array.set(mesh.instanceMatrix.array);mesh.dispose();
    mesh.instanceMatrix=next.setUsage(THREE.DynamicDrawUsage);
  }
  return mesh;
}
function resetOrdnance(){
  for(const m of munitions.values()){m.count=0;m.visible=false;}
}
function syncOrdnance(){
  resetOrdnance();
  const pose=new THREE.Object3D(), forward=new THREE.Vector3(1,0,0), dir=new THREE.Vector3();
  for(const s of G.shots){
    if(!seen(s.x,s.y))continue;
    const arc=shotCurve(s);
    if(s.kind!=='missile'&&!arc.artillery)continue;
    const a=s.angle??Math.atan2(s.ty-s.y,s.tx-s.x),dx=Math.cos(a),dz=Math.sin(a);
    const distance=Math.max(1,Math.hypot(s.tx-arc.originX,s.ty-arc.originY));
    const span=Math.min(distance*.085,14),height=arc.artillery?110:29;
    const spread=s.source==='frigate'||s.source==='cutter'?1:0;
    const mesh=weaponBatch(s.faction);
    arc.motors??=[];
    for(let side=-spread;side<=spread;side++){
      const motor=arc.motors[side+spread]??={trail:[]};
      const wave=Math.sin(Math.PI*arc.progress), bend=Math.cos(Math.PI*arc.progress)*Math.PI/distance;
      const offset=side*span*wave, lateral=side*span*bend;
      const size=arc.artillery?1.32:side?.81:1;
      dir.set(dx-dz*lateral,height*bend,dz+dx*lateral).normalize();
      pose.position.set(s.x-offset*dz,arc.height,s.y+offset*dx);
      pose.quaternion.setFromUnitVectors(forward,dir);
      pose.rotateX(reducedMotion.matches?0:arc.progress*4+side);
      pose.scale.setScalar(size);pose.updateMatrix();
      mesh.setMatrixAt(mesh.count++,pose.matrix);
      const point=d=>({x:pose.position.x-dir.x*d*size,y:pose.position.z-dir.z*d*size,h:pose.position.y-dir.y*d*size});
      motor.port=point(5.6);motor.end=point(14+Math.sin(arc.progress*47+side));
      const line=motor.trail, now=G.time;
      if(!line.length||now-line[line.length-1].t>=.021)line.push({...motor.port,t:now});
      while(line.length && now-line[0].t>.27)line.shift();
    }
  }
  for(const m of munitions.values()){
    m.visible=m.count>0;
    if(m.visible)m.instanceMatrix.needsUpdate=true;
  }
}

// A bright, narrow exhaust core inside a wider falloff. Align both to the
// projected nozzle, even on a steep artillery arc or near the edge of view.
function plumeFX(from,to,width,color,strength){
  if(!from.s||!to.s||strength<.01)return;
  const d=Math.hypot(to.x-from.x,to.y-from.y);
  if(d<.4)return;
  ctx.save();ctx.globalCompositeOperation='lighter';
  ctx.translate(from.x,from.y);ctx.rotate(Math.atan2(to.y-from.y,to.x-from.x));
  const flare=ctx.createLinearGradient(0,0,d,0);
  flare.addColorStop(0,'#fff');flare.addColorStop(.24,color);flare.addColorStop(1,color+'00');
  ctx.fillStyle=flare;
  for(const k of [1.9,.84,.41]){
    ctx.globalAlpha=Math.min(1,strength*(k>1?.21:k>.5?.72:1));
    ctx.beginPath();ctx.moveTo(0,-width*k);
    ctx.quadraticCurveTo(.28*d,-width*k*.93,d,0);
    ctx.quadraticCurveTo(.28*d,width*k*.93,0,width*k);ctx.fill();
  }
  ctx.restore();halo(from,width*4,color,strength*.88);
}
function rocketFX(s,arc){
  if(!arc.motors)return;
  const organic=s.faction==='marrow',plasma=s.faction==='caravan';
  const color=organic?'#adff46':plasma?'#4efde9':'#ff882f';
  const screen=v=>worldToScreen(v.x,v.y,v.h);
  ctx.save();ctx.lineCap='butt';
  for(const motor of arc.motors){
    const p=screen(motor.port);if(!p.s)continue;
    let prev=p;
    if(!reducedMotion.matches)for(let j=motor.trail.length-1;j>=0;j--){
      const v=motor.trail[j],u=(G.time-v.t)/.27,q=screen(v);
      if(!q.s)break;
      if(!organic&&!plasma)sheet('smoke',q,(2.5+u*8)*q.s,u,.48*(1-u));
      trail(prev,q,organic||plasma?color:'#d7e5f5',(1.1+u*2)*p.s,.42*(1-u));
      trail(prev,q,color,.84*p.s,.86*(1-u)**3);
      prev=q;
    }
    plumeFX(p,screen(motor.end),Math.max(.95,p.s*1.05),color,1);
  }
  ctx.restore();
}
function updateDrive(state,e,t,dt,roll){
  if(state.throttle===undefined){state.throttle=e.moving?.78:0;state.brake=0;}
  if(e.moving!==state.running){
    if(state.running)state.brake=state.throttle;
    state.running=e.moving;
  }
  state.brake*=Math.exp(-dt*6);
  const power=e.moving?(e.hasteUntil>t?1.55:1):0;
  state.throttle+=(power-state.throttle)*(1-Math.exp(-dt*(power?7:11)));
  state.steer=roll;
}
function engineFX(e,p,r,t,along,state){
  if(!state||!p.s||r<4||reducedMotion.matches)return;
  const drive=state.throttle||0, bio=e.def.faction==='marrow', sail=e.def.faction==='caravan';
  const color=bio?'#ff6229':sail?'#40f4d7':'#56baff';
  const phase=t*11+e.id*2.43, distance=wakeOffset(e);
  const width=clamp(r*.115,1.3,8.5);
  if(drive>.035){
    const dual=!bio&&r>10&&(e.def.supply>=2||e.def.deploysTo||e.def.carry);
    const offset=e.r*(sail?.28:e.type==='miner'?.33:.39);
    const reach=e.r*drive*(.94+.068*Math.sin(phase)+.04*Math.sin(phase*3.5));
    for(const side of dual?[-1,1]:[0]){
      const nozzle=along(-distance,offset*side);
      if(bio){
        const beat=.5+.5*Math.sin(t*6+e.id);
        halo(nozzle,width*4,color,.35+.44*beat);
        for(let j=0;j<8;j++){
          const a=(t*1.64+j/8+e.id*.113)%1;
          const spore=along(-distance-reach*a*1.64,Math.sin(j*23+phase*.26)*e.r*(.06+.36*a));
          ctx.fillStyle=j%3?color:'#ffd479';ctx.globalAlpha=Math.min(1,(1-a)*drive);
          ctx.beginPath();ctx.arc(spore.x,spore.y,width*(.14+.24*beat)*(1-a*.65),0,Math.PI*2);ctx.fill();
        }
      }else if(sail){
        let prev=nozzle;
        halo(nozzle,width*3.6,color,.74);
        for(let j=1;j<=10;j++){
          const u=j*.1, next=along(-distance-reach*u*1.74,side*offset*(1-u*.62)+.135*e.r*u*Math.sin(phase*.55-u*7));
          trail(prev,next,color,width*(1-u)*2.1+.01,.23*drive);
          trail(prev,next,'#afffff',Math.max(.5,width*.57*(1-u)),(.91-u*.9)*drive);prev=next;
        }
      }else{
        plumeFX(nozzle,along(-distance-reach,offset*side),width,color,Math.min(1,drive*1.4));
        plumeFX(nozzle,along(-distance-reach*.55,offset*side),width*.51,'#c9fcff',Math.min(1,drive));
      }
    }
  }
  if(!bio&&r>9)for(const side of [-1,1]){
    const power=Math.max(state.brake||0,clamp(side*(state.steer||0)*3,0,1));
    if(power>.09)plumeFX(along(e.r*.39,e.r*.36*side),along(e.r*(.4+.42*power),side*e.r*(.37+.39*power)),width*.45,color,power);
  }
}
