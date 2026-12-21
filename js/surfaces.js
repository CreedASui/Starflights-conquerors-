'use strict';
// Our nine offline tiles are linear BC3 KTX2 with a complete mip chain.
// Decode to RGBA on GPUs without S3TC (notably mobile GPUs).
function unpackBC3(bytes,w,h){
  const out=new Uint8Array(w*h*4);
  const rgb=c=>[(c>>11)*255/31,((c>>5)&63)*255/63,(c&31)*255/31];
  let b=0;
  for(let y=0;y<h;y+=4)for(let x=0;x<w;x+=4,b+=16){
    const a=bytes[b],d=bytes[b+1],alpha=[a,d];
    const steps=a>d?7:5;
    for(let i=1;i<steps;i++)alpha.push(((steps-i)*a+i*d)/steps);
    if(steps===5)alpha.push(0,255);
    const c=rgb(bytes[b+8]|bytes[b+9]<<8),e=rgb(bytes[b+10]|bytes[b+11]<<8);
    for(let i=0;i<16;i++){
      const u=x+i%4,v=y+(i>>2);
      if(u>=w||v>=h)continue;
      const n=(v*w+u)*4,k=bytes[b+12+(i>>2)]>>(2*(i%4))&3;
      const weight=[0,1,1/3,2/3][k];
      for(let j=0;j<3;j++)out[n+j]=Math.round(c[j]*(1-weight)+e[j]*weight);
      const l=b+2+((3*i)>>3);
      out[n+3]=Math.round(alpha[((bytes[l]|bytes[l+1]<<8)>>(3*i%8))&7]);
    }
  }
  return out;
}
function surfaceTile(data,compressed){
  const view=new DataView(data),read=i=>view.getUint32(i,true);
  if(read(0)!==0x58544bab||read(12)!==137||read(20)!==256||read(24)!==256||
     read(40)!==9||read(44)!==0)throw Error('Expected a 256px BC3 tile');
  const mipmaps=[];
  for(let i=0;i<9;i++){
    const p=80+24*i,w=256>>i,len=read(p+8);
    if(len!==16*Math.ceil(w/4)**2)throw Error('Invalid mip level');
    const bytes=new Uint8Array(data,read(p),len);
    mipmaps.push({width:w,height:w,data:compressed?bytes:unpackBC3(bytes,w,w)});
  }
  const tex=compressed?new THREE.CompressedTexture(mipmaps,256,256,THREE.RGBA_S3TC_DXT5_Format):
    new THREE.DataTexture(mipmaps[0].data,256,256);
  tex.mipmaps=mipmaps;
  tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
  tex.magFilter=THREE.LinearFilter;tex.minFilter=THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps=false;tex.needsUpdate=true;
  return tex;
}
const hullTiles={},surfaceLevel={value:1},prismLight={value:null};
function refreshFiltering(){
  const level=Math.min(Q.aniso,renderer.capabilities.getMaxAnisotropy());
  function apply(tex){
    if(tex&&tex.anisotropy!==level){tex.anisotropy=level;tex.needsUpdate=true;}
  }
  apply(library.titanium);
  for(const tiles of Object.values(hullTiles)){
    for(const key of ['relief','finish','pigment'])apply(tiles[key].value);
  }
}
function queueSurfaces(job){
  const bc=renderer.extensions.has('WEBGL_compressed_texture_s3tc');
  for(const f of ['charter','marrow','caravan']){
    const tiles=hullTiles[f]={ready:{value:false}};
    for(const type of ['relief','finish','pigment']){
      tiles[type]={value:null};
      job(f+' '+type,async()=>{
        const response=await fetch('assets/surfaces/'+f+'-'+type+'.ktx2');
        if(!response.ok)throw Error(response.status);
        const tex=surfaceTile(await response.arrayBuffer(),bc);
        tex.anisotropy=Math.min(Q.aniso,renderer.capabilities.getMaxAnisotropy());
        renderer.initTexture(tex);
        tiles[type].value=tex;
        tiles.ready.value=!!(tiles.relief.value&&tiles.finish.value&&tiles.pigment.value);
      });
    }
  }
}
// A linear HDR sky with two broad nebulae, a narrow key and cool backlight.
// Filter the radiance once for roughness-dependent specular reflections.
let skyProbe;
function makeRadiance(){
  if(!renderer.capabilities.isWebGL2||!renderer.extensions.has('EXT_color_buffer_float'))return;
  const w=256,h=128,rgba=new Float32Array(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const a=x*2*Math.PI/w,b=(y/h-.5)*Math.PI;
    const band=Math.exp(-16*(b-.28*Math.sin(2*a))**2);
    const key=16*Math.exp(-110*((a-2.3)**2+(b-.54)**2));
    const rim=7*Math.exp(-52*((a-5.36)**2+(b-.19)**2));
    rgba.set([.045+.32*band+key+.2*rim,.067+.45*band+.83*key+.63*rim,
      .14+.83*band+.59*key+rim,1],4*(y*w+x));
  }
  const map=new THREE.DataTexture(rgba,w,h,THREE.RGBAFormat,THREE.FloatType);
  map.mapping=THREE.EquirectangularReflectionMapping;map.needsUpdate=true;
  const pmrem=new THREE.PMREMGenerator(renderer);
  try{skyProbe=pmrem.fromEquirectangular(map);}
  finally{pmrem.dispose();map.dispose();}
}

// Preserve the indexed mesh while separating UV charts at perpendicular faces.
function plateUV(g,planes){
  const pos=g.attributes.position;
  const uv=new Float32Array(pos.count*2);
  for(let i=0;i<pos.count;i++){
    uv[i*2]=planes[i]===0?pos.getZ(i):pos.getX(i);
    uv[i*2+1]=planes[i]===1?pos.getZ(i):pos.getY(i);
  }
  g.setAttribute('uv',new THREE.BufferAttribute(uv,2));
}

// Collapse sub-pixel detail by removing faces whose vertices land in the same cell.
// Share all vertex buffers, animation nodes and materials across detail levels.
const lodMeshes=new WeakMap();
function distantHull(g){
  if(lodMeshes.has(g))return lodMeshes.get(g);
  if(!g.index||g.index.count<180)return g;
  const p=g.attributes.position,ix=g.index.array,ids=new Map(),collapsed=new Uint32Array(p.count);
  for(let j=0;j<p.count;j++){
    const k=Math.round(p.getX(j)*13)+256*Math.round(p.getY(j)*13)+65536*Math.round(p.getZ(j)*13);
    if(!ids.has(k))ids.set(k,j);
    collapsed[j]=ids.get(k);
  }
  const keep=[];
  for(let i=0;i<ix.length;i+=3){
    const a=collapsed[ix[i]],b=collapsed[ix[i+1]],c=collapsed[ix[i+2]];
    if(a!==b&&b!==c&&a!==c)keep.push(a,b,c);
  }
  if(keep.length<12||keep.length>ix.length*.92){lodMeshes.set(g,g);return g;}
  const low=new THREE.BufferGeometry();
  for(const [name,attr] of Object.entries(g.attributes))low.setAttribute(name,attr);
  low.setIndex(keep);lodMeshes.set(g,low);return low;
}
function updateHullDetail(o,e,r){
  const state=o.userData;
  if(!state.parts)return;
  const step=e.built===false?0:Math.max(0,Math.min(6,Math.floor(7*(1-e.hp/e.maxHp))));
  if(state.damage!==step){
    for(const [mesh,,mat] of state.parts)mesh.material=damageCoat(mat,step);
    state.damage=step;
  }
  const cutoff=[25,16,11,7][Q.detail];
  const low=r<(state.low?cutoff+2:cutoff);
  if(low===state.low)return;
  state.low=low;
  for(const [mesh,g] of state.parts)mesh.geometry=low?distantHull(g):g;
}
function bindHull(o){
  const state=o.userData;
  state.damage=0;state.parts=[];state.low=false;
  o.traverse(n=>{
    if(!n.isMesh||!n.geometry.attributes.uv||!n.material.userData.coating)return;
    state.parts.push([n,n.geometry,n.material]);
  });
}
// Keep one shared material per damage level. No per-frame shader recompilation.
const damagedPaint=new WeakMap();
function damageCoat(mat,step){
  if(!step)return mat;
  let variants=damagedPaint.get(mat);
  if(!variants)damagedPaint.set(mat,variants=[]);
  if(!variants[step]){
    const paint=mat.clone();
    paint.customProgramCacheKey=mat.customProgramCacheKey;
    paint.onBeforeCompile=s=>{mat.onBeforeCompile(s);s.uniforms.wounds={value:step/6};};
    variants[step]=paint;
  }
  return variants[step];
}
function coatShader(s,key){
  const tiles=hullTiles[key];
  if(!tiles)return;
  Object.assign(s.uniforms,{tRelief:tiles.relief,tFinish:tiles.finish,tPigment:tiles.pigment,
    useTiles:tiles.ready,detailTier:surfaceLevel,wounds:{value:0},regionTint:prismLight});
  s.vertexShader='varying vec2 panelUV;\n'+s.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\npanelUV=uv*1.48+vec2(.443,.197);');
  s.fragmentShader=`
    varying vec2 panelUV;
    uniform sampler2D tRelief,tPigment,tFinish;
    uniform bool useTiles;
    uniform float detailTier,wounds;
    uniform vec3 regionTint;
  `+s.fragmentShader.replace('#include <lights_physical_fragment>',`
    float closeUp=1.-smoothstep(.013,.074,length(fwidth(panelUV)));
    float facing=clamp(dot(normal,normalize(vViewPosition)),0.,1.);
    float edge=1.-facing;
    if(useTiles && detailTier>.5){
      vec4 ink=texture2D(tPigment,panelUV);
      vec4 finish=texture2D(tFinish,panelUV);
      vec2 relief=texture2D(tRelief,panelUV).ag*2.-1.;
      vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
      vec2 tx=dFdx(panelUV),ty=dFdy(panelUV);
      vec3 t=cross(dy,normal)*tx.x+cross(normal,dx)*ty.x;
      vec3 b=cross(dy,normal)*tx.y+cross(normal,dx)*ty.y;
      float inv=inversesqrt(max(1.e-12,max(dot(t,t),dot(b,b))));
      normal=normalize(normal+(t*relief.x+b*relief.y)*inv*closeUp*.63);
      diffuseColor.rgb*=mix(vec3(1.),ink.rgb*1.31,.32+.68*closeUp);
      roughnessFactor=mix(roughnessFactor,finish.r,.62*closeUp);
      metalnessFactor=mix(metalnessFactor,finish.a,.53*closeUp);
      ${key==='marrow'?`
        float beat=.5+.5*sin(simTime*4.-localPos.x*11.);
        float wrap=pow(clamp(dot(-normal,normalize(vec3(.4,.3,-.88)))+.21,0.,1.),3.);
        totalEmissiveRadiance+=vec3(.53,.044,.013)*(ink.a*(.19+beat)*closeUp+wrap*edge*.42);
      `:key==='caravan'?`
        vec3 film=.5+.5*cos(6.28*(edge*1.7+finish.r*.8)+vec3(0.,2.,4.));
        diffuseColor.rgb*=.82+.38*film;
        totalEmissiveRadiance+=vec3(.09,.86,.82)*ink.a*closeUp*(.7+.3*cos(panelUV.x*18.-simTime*2.));
      `:`
        totalEmissiveRadiance+=vec3(.67,.93,1.28)*ink.a*closeUp;
      `}
    }
    diffuseColor.rgb*=regionTint;
    ${key==='marrow'?`
      totalEmissiveRadiance*=.82;
      diffuseColor.rgb*=vec3(.86,.82,.94);
    `:`
      diffuseColor.rgb*=vec3(.61,.66,.75);
    `}
    // Secondary relief at inspection range. Band-limit fine details to keep
    // distant hulls stable, and derive highlights in the local tangent frame.
    if(useTiles && detailTier>1.5 && closeUp>.08){
      vec2 detailUV=mat2(.81,.59,-.59,.81)*panelUV*3.72+vec2(.31,.74);
      vec4 grain=texture2D(tFinish,detailUV);
      vec2 cut=texture2D(tRelief,detailUV).ag*2.-1.;
      float micro=closeUp*closeUp;
      float reliefMark=length(cut);
      ${key==='marrow'?`
        float strand=detailUV.y*17.+sin(detailUV.x*8.+grain.r*3.)+cut.y;
        float strandMask=1.-smoothstep(.22,1.6,fwidth(strand));
        float sinew=pow(.5+.5*cos(strand),6.)*strandMask;
        float fluid=pow(.5+.5*sin(4.3*simTime-11.*localPos.x+grain.r*3.),4.);
        diffuseColor.rgb*=1.+micro*(.62*(grain.r-.5)-.34*sinew-.22*reliefMark);
        roughnessFactor=mix(roughnessFactor,.15,micro*sinew);
        totalEmissiveRadiance+=vec3(.28,.014,.025)*sinew*fluid*micro;
      `:key==='caravan'?`
        float whorl=length(detailUV*vec2(.53,1.))*51.+grain.r*2.;
        float filament=(1.-smoothstep(.22,1.4,fwidth(whorl)))*pow(.5+.5*cos(whorl),9.);
        diffuseColor.rgb*=1.+micro*(.42*(grain.r-.5)-.42*filament);
        totalEmissiveRadiance+=vec3(.026,.17,.19)*micro*filament*(.2+edge);
        roughnessFactor=mix(roughnessFactor,.19,filament*micro);
      `:`
        vec2 tile=detailUV*vec2(3.,7.);
        vec2 panelEdge=abs(fract(tile)-.5);
        float line=smoothstep(.433,.493,max(panelEdge.x,panelEdge.y));
        float bolt=1.-smoothstep(.027,.072,length(panelEdge-vec2(.38)));
        float sharp=1.-smoothstep(.04,.34,length(fwidth(tile)));
        diffuseColor.rgb*=1.+micro*(.46*(grain.r-.5)+sharp*(.46*bolt-.49*line));
        roughnessFactor=clamp(roughnessFactor+micro*(.22*(grain.r-.5)+.15*line*sharp),.16,.84);
      `}
      // Oxide in seams, burnished contact edges and mottled organic skin.
      vec3 wear=texture2D(strata,panelUV*1.93+vec2(.32,.67)).rgb;
      float cavity=smoothstep(.42,.85,reliefMark+.32*(1.-wear.g));
      float patina=(wear.r-.5)*micro;
      float polish=smoothstep(.61,.88,wear.r+.16*wear.b)*micro;
      diffuseColor.rgb*=1.+patina*.46-.28*cavity*micro;
      diffuseColor.rgb+=polish*${key==='marrow'?'vec3(.062,.016,.009)':key==='caravan'?'vec3(.026,.066,.074)':'vec3(.071,.061,.052)'};
      roughnessFactor=clamp(roughnessFactor+.19*micro*cavity+.21*patina-.16*polish,.11,.98);
      vec3 dx2=dFdx(-vViewPosition),dy2=dFdy(-vViewPosition);
      vec2 s2=dFdx(detailUV),t2=dFdy(detailUV);
      vec3 tu=cross(dy2,normal)*s2.x+cross(normal,dx2)*t2.x;
      vec3 tv=cross(dy2,normal)*s2.y+cross(normal,dx2)*t2.y;
      normal=normalize(normal+(tu*cut.x+tv*cut.y)*inversesqrt(max(1.e-12,max(dot(tu,tu),dot(tv,tv))))*.29*micro);
    }
    // Filter subpixel highlights without blurring the underlying colour.
    vec3 nx=dFdx(normal),ny=dFdy(normal);
    float variance=min(.14,.16*(dot(nx,nx)+dot(ny,ny)));
    roughnessFactor=sqrt(min(1.,roughnessFactor*roughnessFactor+variance));
    float coatRim=pow(edge,3.)*closeUp;
    totalEmissiveRadiance+=coatRim*${key==='marrow'?'vec3(.19,.027,.036)':key==='caravan'?'vec3(.065,.21,.23)':'vec3(.088,.137,.19)'};
    if(wounds>.01){
      float field=ridges(localPos*5.37)+.21*ridges(localPos*19.);
      float burnt=1.-smoothstep(.11+wounds*.38,.22+wounds*.38,field);
      float split=1.-smoothstep(.002,.025+fwidth(field)*.45,abs(field-.095-wounds*.36));
      diffuseColor.rgb*=1.-burnt*.87;
      roughnessFactor=mix(roughnessFactor,.84,burnt);
      totalEmissiveRadiance=totalEmissiveRadiance*(1.-burnt)+vec3(1.52,.18,.007)*split*wounds*(.41+.73*ridges(localPos*33.));
    }
    #include <lights_physical_fragment>`);
}
function updateRegion(){
  const color=prismLight.value.setRGB(1,1,1),tint=new THREE.Color();
  for(const c of G.clouds){
    const w=Math.max(0,1-Math.hypot(c.x-cam.x,c.y-cam.y)/(c.r+380));
    if(w)color.lerp(tint.setHSL(c.hue/360,.65,.61),.32*w);
  }
  for(const s of G.suns){
    const w=Math.max(0,1-Math.hypot(s.x-cam.x,s.y-cam.y)/(s.r+800));
    if(w)color.lerp(tint.setHSL(s.hue/360,.7,.71),.45*w);
  }
}

// Close-view details use the craft's projected axes. Draw after tonemapping
// so lightweight particles, stencils and weld flashes do not need mesh draws.
function closeDetails(e,r,t,along){
  if(r<32||Q.detail<2||e.husk||e.switchT||e.built===false)return;
  const faction=e.def.faction,phase=e.id*1.755;
  if(faction==='charter'&&e.kind==='unit'&&r>82&&['cruiser','sovereign','frigate'].includes(e.type)){
    const p=along(.06*e.r,-.13*e.r),q=along(.32*e.r,-.13*e.r);
    ctx.save();
    ctx.translate(p.x,p.y);ctx.rotate(Math.atan2(q.y-p.y,q.x-p.x));
    ctx.fillStyle='#e9f6ff';ctx.globalAlpha=clamp((r-82)/86,0,.78);
    ctx.textAlign='center';ctx.font='bold '+Math.min(13,r*.065)+'px monospace';
    ctx.fillText(String(e.id%1000).padStart(3,'0'),0,0);ctx.restore();
  }
  if(reducedMotion.matches)return;
  ctx.save();ctx.globalCompositeOperation='lighter';
  if(faction==='charter'&&e.powered&&['shipyard','slipway','depot'].includes(e.type)){
    const work=e.queue?.length||e.repId;
    for(const side of [-1,1]){
      const s=t*.84+phase+side;
      const port=along(e.r*.49*Math.sin(s),side*.42*e.r);
      const reach=along(e.r*.49*Math.sin(s+.14),side*(.27+.06*Math.cos(s*2))*e.r);
      trail(port,reach,'#6fcbef',clamp(.018*r,1,3),.65);
      halo(port,5,'#ff9635',.87);
      halo(reach,work?12:5,'#70dcff',.6+.3*Math.sin(t*32));
      if(work)trail(reach,along(.43*e.r*Math.sin(s),0),'#89ecff',1,.77);
    }
  }else if(faction==='caravan'&&e.kind==='unit'&&e.moving&&e.def.supply>=2){
    // Thin field stretched across the suspended vanes.
    for(const side of [-1,1]){
      const start=along(-.74*e.r,side*.52*e.r),end=along(.39*e.r,side*.17*e.r);
      const edge=along(-.14*e.r,side*(.68+.05*Math.sin(t*3+phase))*e.r);
      const glow=ctx.createLinearGradient(start.x,start.y,end.x,end.y);
      glow.addColorStop(0,'#1acef300');glow.addColorStop(.38,'#45ffeb');glow.addColorStop(1,'#b8afff00');
      ctx.fillStyle=glow;ctx.globalAlpha=.15+.06*Math.sin(t*3.5+phase);
      ctx.beginPath();ctx.moveTo(start.x,start.y);ctx.quadraticCurveTo(edge.x,edge.y,end.x,end.y);
      ctx.closePath();ctx.fill();
    }
  }else if(faction==='marrow'&&e.hp<.76*e.maxHp){
    for(let i=0;i<5;i++){
      const age=(t*.77+phase+i*.2)%1,side=i%2?1:-1;
      const drop=along(-e.r*(.16+.88*age),side*e.r*(.37+.49*age));
      const size=clamp(.026*r,1,4)*(1-age*.72);
      halo(drop,size*3,'#bffb36',.45*(1-age));
      ctx.globalAlpha=.86*(1-age);ctx.fillStyle='#daff5d';
      ctx.beginPath();ctx.arc(drop.x,drop.y,size,0,Math.PI*2);ctx.fill();
    }
  }
  ctx.restore();
}
