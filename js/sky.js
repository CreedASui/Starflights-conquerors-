'use strict';

// Bake distant objects once. All maps reuse one texture and one draw call.
// The stream for artwork never advances terrain, combat or event randomness.
function deepSkyTexture() {
  const canvas=document.createElement('canvas'), N=384;
  canvas.width=4*N;canvas.height=2*N;
  const c=canvas.getContext('2d'), R=makeRng(29177);
  const tau=2*Math.PI, bell=()=>R()+R()+R()+R()-2;
  const blue='#63aeff', aqua='#48eedc', gold='#ffb46d', red='#ff5e45';
  function tile(i,draw){
    c.save();c.translate((i%4+.5)*N,(Math.floor(i/4)+.5)*N);
    c.beginPath();c.rect(-N/2+3,-N/2+3,N-6,N-6);c.clip();draw();c.restore();
  }
  function mist(x,y,r,color,a){
    const g=c.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,color);g.addColorStop(.32,color+'69');g.addColorStop(1,color+'00');
    c.fillStyle=g;c.globalAlpha=a;c.fillRect(x-r,y-r,r*2,r*2);
  }
  function star(x,y,r,color){
    if(r>1.6)mist(x,y,11*r,color,.46);
    c.globalAlpha=r>1.5?.93:.64;c.fillStyle=color;c.beginPath();c.arc(x,y,r*.54,0,tau);c.fill();
    if(r>2){
      c.globalAlpha=.21;c.fillRect(x-r*3,y-.48,6*r,.96);c.fillRect(x-.48,y-r*3,.96,6*r);
      c.globalAlpha=1;c.fillStyle='#ffffff';c.fillRect(x-1,y-1,2,2);
    }
  }
  function thread(n,point,color,width,alpha){
    c.globalAlpha=alpha;c.lineWidth=width;c.strokeStyle=color;c.beginPath();
    for(let j=0;j<=n;j++)c.lineTo(...point(j/n));
    c.stroke();
  }
  c.fillStyle='#000';c.fillRect(0,0,canvas.width,canvas.height);
  c.globalCompositeOperation='lighter';
  // Folded shock fronts in a cooling supernova remnant.
  tile(0,()=>{
    for(let j=0;j<96;j++){
      const h=bell(),phi=R()*tau, t0=R()*.5, span=.24+R()*.25;
      const color=j%3?blue:red;
      const line=v=>{
        const u=t0+span*v, x=340*(u-.5);
        const y=46*Math.sin(5*u)+21*Math.sin(13*u)+7*Math.cos(33*u)+
          h*(22+15*Math.cos(u*17))+5*Math.sin(phi+36*u)+1.3*Math.sin(190*u+phi);
        return [x,y];
      };
      thread(84,line,color,8,.019);
      thread(84,line,j%5?color:aqua,.55+R(),.13);
    }
  });
  // Flocculent spiral arms and a concentrated yellow core.
  tile(1,()=>{
    mist(0,0,118,'#7265ac',.34);mist(0,0,50,gold,.94);mist(0,0,21,'#fffadd',1);
    for(let i=0;i<3500;i++){
      const u=R(),r=10+143*u, a=i%2*Math.PI+6.6*Math.sqrt(u)+.35*bell();
      const x=r*Math.cos(a)+bell()*9,y=r*Math.sin(a)+bell()*9;
      if(i<750)mist(x,y,8+R()*25,i%5?blue:gold,.077*(1-u));
      else star(x,y,.34+R()*1.1,i%4?'#9fcfff':'#fff4d9');
    }
  });
  // A dense globular cluster and a sparse blue reflection nebula.
  for(const id of [2,3])tile(id,()=>{
    const dense=id===2;
    mist(0,0,169,dense?gold:blue,.28);
    for(let i=0;i<(dense?1650:125);i++){
      const a=R()*tau,r=154*R()**(dense?1.78:.67),x=r*Math.cos(a),y=r*Math.sin(a);
      if(!dense&&i<24)mist(x*.83,y*.83,54,blue,.23);
      star(x,y,i%37===0?3+R()*2:R()*1.55+.24,dense&&i%3?gold:'#cceeff');
    }
  });
  // Nested, irregular shells with knots around a planetary nebula.
  tile(4,()=>{
    mist(0,0,150,blue,.39);star(0,0,4,'#bcfaff');
    for(let j=0;j<140;j++){
      const a=R()*tau,r=93+bell()*28;
      const point=u=>{
        const b=a+u*.78,d=r+5*Math.sin(8*b)+3*Math.cos(17*b)+bell()*2;
        return [d*Math.cos(b),d*Math.sin(b)];
      };
      thread(44,point,r>99?red:aqua,R()*6+1,.085);
      if(j%3===0)thread(60,point,gold,1,.24);
    }
  });
  // Polar jets over a tilted pulsar wind nebula.
  tile(5,()=>{
    mist(0,0,140,'#7946cc',.42);
    for(let j=0;j<50;j++){
      const a=R()*tau,r=11+R()*128;
      thread(54,u=>[r*Math.cos(a+3*u),.39*r*Math.sin(a+3*u)],j%3?blue:'#d997ff',2+R()*6,.098);
      const b=bell()*23;
      thread(44,u=>[b*u+13*Math.sin(u*6)*u,(j%2?1:-1)*156*u],blue,1.2,.13);
    }
    mist(0,0,63,blue,.58);star(0,0,7,'#ffffff');
  });
  tile(6,()=>{
    for(let j=0;j<54;j++){
      const dust=j%2,h=bell()*(dust?34:9);
      thread(42,u=>[109-u*(162+R()*2+j*1.75),h*u+(dust?63*u*u:3*u*Math.sin(15*u))],dust?gold:blue,1.6,.09);
    }
    mist(109,0,40,aqua,.75);star(109,0,7,'#defdff');
  });
  tile(7,()=>{
    for(let j=0;j<55;j++)mist(bell()*87,bell()*41,15+R()*43,j%4?red:blue,.074);
    for(let i=0;i<55;i++)star(bell()*79,bell()*49,R()*2.7,'#ffdbab');
  });
  const texture=new THREE.CanvasTexture(canvas);
  texture.flipY=false;
  return texture;
}

function createDeepSky(shared){
  const geo=new THREE.BufferGeometry(), count=32;
  const vertices=[],params=new Float32Array(count*6*4),motion=new Float32Array(count*6*4);
  for(let i=0;i<count;i++)vertices.push(-1,-1,0,1,-1,0,1,1,0,-1,-1,0,1,1,0,-1,1,0);
  geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geo.setAttribute('objectData',new THREE.BufferAttribute(params,4));
  geo.setAttribute('travel',new THREE.BufferAttribute(motion,4));
  const mesh=new THREE.Mesh(geo,new THREE.ShaderMaterial({
    uniforms:{dims:shared.dims,eye:shared.eye,drift:shared.drift,world:shared.world,
      zoom:shared.zoom,atlas:{value:deepSkyTexture()}},
    depthTest:true,depthWrite:false,transparent:true,blending:THREE.AdditiveBlending,
    vertexShader:`
      attribute vec4 objectData,travel;
      uniform vec2 dims,eye;
      uniform float drift,zoom;
      varying vec2 tex,screen,local;
      varying vec3 info;
      void main(){
        float kind=objectData.w,phase=travel.z;
        float angle=travel.x;
        float aspect=dims.x/dims.y;
        vec2 centre=objectData.xy-eye*travel.y;
        float brightness=travel.w;
        if(kind==6.){
          float tick=fract(phase+drift*.008);
          centre+=vec2(cos(angle)/aspect,sin(angle))*(tick-.5)*2.7;
          brightness*=smoothstep(0.,.15,min(tick,1.-tick));
        }
        vec2 p=position.xy;
        if(kind==1.)p.y*=.49;
        if(kind==4.)p.y*=.77;
        float co=cos(angle),si=sin(angle);
        screen=centre+mat2(co,si,-si,co)*p*objectData.z*vec2(1./aspect,1.)*(1.+.055*zoom);
        vec2 cell=vec2(mod(kind,4.),floor(kind/4.));
        local=position.xy;
        tex=(cell+.5+.484*local)/vec2(4.,2.);
        info=vec3(kind,phase,brightness);
        gl_Position=vec4(screen*2.-1.,.99998,1.);
      }`,
    fragmentShader:`
      uniform sampler2D atlas;
      uniform vec2 dims,eye;
      uniform vec3 world;
      uniform float drift,zoom;
      varying vec2 tex,screen,local;
      varying vec3 info;
      void main(){
        vec2 d=(screen-world.xy+eye*vec2(.22,.13))*vec2(dims.x/dims.y,1.);
        float r=length(d)/(world.z*(1.+zoom*.04));
        float mask=smoothstep(.994,1.04,r)*(1.-smoothstep(.73,1.,length(local)));
        vec3 gas=texture2D(atlas,tex).rgb;
        float shine=.91+.09*sin(info.y*47.+drift*.39+local.x*5.);
        if(abs(info.x-5.)<.25){
          float ring=length(local*vec2(1.,2.5));
          shine+=.46*pow(.5+.5*sin(36.*ring-drift*2.3),4.);
        }
        vec3 color=gas*gas*mask*shine*info.z;
        gl_FragColor=vec4(color,1.);
        #include <encodings_fragment>
      }`
  }));
  mesh.frustumCulled=false;mesh.renderOrder=-85;scene.add(mesh);
  const reseed=(seed,planetOnLeft,signature)=>{
    const R=makeRng((seed^0x395e391)>>>0);

    for(let i=0;i<count;i++){
      const kind=i===0?signature:i>29?6:[0,1,2,3,4,5,7][(i+signature)%7];
      const side=planetOnLeft?1:-1;
      const x=i===0?.5+side*(.23+.12*R()):kind===6?.5:(i%6+R())*.31-.43;
      const y=i===0?.63+.18*R():kind===6?.22+R()*.6:(Math.floor(i/6)+R())*.37-.41;
      const size=(kind===0||kind===7?.27:kind===6?.085:.086)*(i===0?2.1:.65+R());
      const speed=i===0?.21:kind===6?.16:.36+R()*.67;
      const angle=kind===6?-.43+R()*.86:R()*Math.PI;
      const strength=kind===6?.41:kind===0?.31:kind===7?.21:i===0?.44:.28;
      const phase=R();
      for(let j=0;j<6;j++){
        const k=(i*6+j)*4;
        params.set([x,y,size,kind],k);motion.set([angle,speed,phase,strength],k);
      }
    }
    geo.attributes.objectData.needsUpdate=geo.attributes.travel.needsUpdate=true;
  };
  reseed.mesh=mesh;                               // hidden by the Low graphics preset
  return reseed;
}

// A shuffled sky deck independent of the simulation seed. The last draw is
// excluded on a refill, including across reloads when storage is available.
const sectorSkies=[
  // name, shadow gas, lit gas, landmark atlas tile
  ['Ember Rift',0xae2336,0xffac52,0],
  ['Glacial Halo',0x245edf,0x62ffeb,4],
  ['Violet Cyclone',0x672cd9,0xff80c2,1],
  ['Jade Curtains',0x047774,0x97ff9b,3],
  ['Binary Echo',0x2c47ae,0xff6951,5],
  ['Amber Spires',0xb04917,0xffdf8f,2],
  ['Sapphire Wake',0x1a47af,0x72caff,0],
  ['Orchid Lobes',0x78268b,0xff9d75,5],
  ['Verdigris Basin',0x13796b,0xffb268,7],
  ['Rose Arch',0xa72858,0xffb8ce,3],
  ['Silver Disc',0x5266a3,0xffedbc,1],
  ['Ion Front',0x2634bb,0x36fae4,4]
];
function skyPicker(storage){
  const key='starflight.skyDeck.v1',ids=sectorSkies.map((_,i)=>i);
  let left=[],last=-1;
  try{
    const data=JSON.parse(storage.getItem(key));
    if(data&&ids.includes(data.last)&&Array.isArray(data.left)&&
       data.left.every(i=>ids.includes(i)&&i!==data.last)&&new Set(data.left).size===data.left.length){
      left=data.left;last=data.last;
    }
  }catch{} // Storage can be disabled in private or embedded browsers.
  const matches=new WeakMap();
  return match=>{
    if(matches.has(match))return matches.get(match);
    if(!left.length)left=ids.slice();
    const choices=left.filter(i=>i!==last);
    last=choices[Math.floor(Math.random()*choices.length)];
    left.splice(left.indexOf(last),1);
    try{storage.setItem(key,JSON.stringify({left,last}));}catch{}
    const selection={id:last,seed:Math.floor(Math.random()*2147483647)};
    matches.set(match,selection);
    return selection;
  };
}
const chooseSky=skyPicker((()=>{try{return window.localStorage;}catch{return null;}})());

// Periodic fractal cloud noise. Two independent fields share a single upload
// and mip chain. No texture allocation or noise generation on map changes.
function cloudNoise(){
  const n=512,R=makeRng(86493),bytes=new Uint8Array(n*n*4);
  for(let ch=0;ch<2;ch++){
    const a=new Float32Array(n*n);
    for(let grid=4,amp=.49;grid<=n;grid*=2,amp*=.64){
      const values=Float32Array.from({length:grid*grid},()=>R()-.5);
      const step=n/grid;
      for(let y=0;y<n;y++){
        const row=Math.floor(y/step)*grid,next=(row+grid)%values.length;
        let v=(y%step)/step;v=v*v*(3-2*v);
        for(let x=0;x<n;x++){
          const col=Math.floor(x/step),right=(col+1)%grid;
          let u=(x%step)/step;u=u*u*(3-2*u);
          a[y*n+x]+=amp*((1-v)*((1-u)*values[row+col]+u*values[row+right])+
            v*((1-u)*values[next+col]+u*values[next+right]));
        }
      }
    }
    for(let i=0;i<a.length;i++)bytes[4*i+ch]=Math.round(255*Math.min(1,Math.max(0,.5+a[i])));
  }
  const t=new THREE.DataTexture(bytes,n,n,THREE.RGBAFormat);
  t.wrapS=t.wrapT=THREE.RepeatWrapping;t.generateMipmaps=true;
  t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;t.needsUpdate=true;
  return t;
}

const sectorGasShader=`
  uniform sampler2D turbulence;
  uniform vec3 shade,lit;
  uniform vec2 phase;
  uniform float sector;
  vec3 sectorGas(vec2 uv){
    vec2 p=(uv-.5)*vec2(1.778,1.);
    vec2 warp=texture2D(turbulence,p*.62+phase).rg-.5;
    vec2 detail=texture2D(turbulence,p*1.74+warp*.37+phase).rg-.5;
    vec2 q=p+warp*.23+detail*.066;
    float x=q.x,y=q.y,r=length(q),d,width=.12;
    if(sector<.5){ // split diagonal dust lane
      d=abs(y-.44*x-.11*sin(6.*x))-.135;
    }else if(sector<1.5){
      d=length((q-vec2(.27,.14))*vec2(.82,1.))-.345;
    }else if(sector<2.5){
      vec2 v=q+vec2(.35,-.12);
      float a=length(v)*8.;
      d=dot(v,vec2(cos(a),sin(a)));width=.084;
    }else if(sector<3.5){
      d=y-.27-.086*sin(10.*x+sin(22.*x))-.04*sin(33.*x);width=.18;
    }else if(sector<4.5){
      d=min(abs(length(q+vec2(.52,.13))-.33),abs(length(q-vec2(.39,.22))-.28));width=.075;
    }else if(sector<5.5){
      d=x+.35+.45*y+.13*sin(y*7.+x*15.);width=.085;
    }else if(sector<6.5){
      d=abs(y+.15+.23*x)-.19*(x+.88);width=.066;
    }else if(sector<7.5){
      d=length(vec2(abs(x-.18)-.32,(y-.32*x)*1.6))-.29;
    }else if(sector<8.5){
      d=y+.36-.84*x*x;width=.16;
    }else if(sector<9.5){
      d=length(vec2(x+.32,y+.44))-.76;width=.09;
    }else if(sector<10.5){
      d=y+.38*x-.14;width=.048+.08*exp(-7.*abs(x+.28));
    }else{
      d=abs(x-.38-.19*sin(7.*y))-.052;width=.054;
    }
    vec2 dust=texture2D(turbulence,p*4.6+detail*.66+phase).rg-.5;
    float z=(d+.023*dust.x)/width;
    float body=exp(-abs(z)*.84);
    float rim=exp(-abs(z+detail.y*2.7)*5.);
    float gas=clamp(.52+warp.y+detail.x*1.8+dust.y*.87,0.,1.);
    vec3 fog=shade*(.11*body+.009)*gas+lit*(.13*rim+.038*body)*gas*gas;
    return fog*(1.25+smoothstep(.1,.64,r)*2.2);
  }
`;
