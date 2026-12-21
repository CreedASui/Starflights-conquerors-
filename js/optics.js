'use strict';
// HDR scene resolve. All sampling happens before bloom, tone mapping and HUD.
// Camera reprojection reuses only depth-compatible, neighbourhood-clamped history.
let optics;
function invalidateHistory(){if(optics)optics.valid=false;}
function resizeOptics(w,h){
  if(!optics)return;
  const o=optics,taa=Q.temporal&&!reducedMotion.matches;
  const samples=taa||w*h>4000000?0:o.samples;
  if(samples!==o.color.samples){
    o.color.dispose();o.color.samples=samples;
  }
  o.color.setSize(w,h);
  o.history.setSize(taa?w:1,taa?h:1);
  o.resolve.uniforms.pixel.value.set(1/w,1/h);
  o.valid=false;
}
function installOptics(scenePass,msaa){
  const color=msaa||new THREE.WebGLRenderTarget(128,96,{type:THREE.HalfFloatType});
  color.dispose();
  color.depthTexture=new THREE.DepthTexture(128,96,THREE.UnsignedIntType);
  const history=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,depthBuffer:false});
  const resolve=new THREE.ShaderPass({
    uniforms:{
      tDiffuse:{value:null},depthMap:{value:null},previous:{value:null},
      pixel:{value:new THREE.Vector2(1/128,1/96)},eye:{value:new THREE.Vector2()},
      reprojection:{value:new THREE.Matrix4()},ultra:{value:false},occlusion:{value:false},reuse:{value:false},
      clock:{value:0},star:{value:new THREE.Vector4()},sunColor:{value:new THREE.Color()},
      jets:{value:Array.from({length:10},()=>new THREE.Vector4())},count:{value:0}
    },
    vertexShader:`varying vec2 tc;
      void main(){tc=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:`varying vec2 tc;
    uniform sampler2D tDiffuse,depthMap,previous;
    uniform vec2 pixel,eye;
    uniform mat4 reprojection;
    uniform bool occlusion,reuse,ultra;
    uniform float clock;
    uniform vec4 star,jets[10];
    uniform vec3 sunColor;
    uniform int count;
    float distanceAt(float z){return 1200000./(60000.-59980.*z);}
    float contact(vec2 p,float z){
      float sum=0.;
      vec2 offset=vec2(1.,0.);
      float radius=clamp(17./(pixel.y*eye.y*z),2.,12.);
      for(int i=0;i<8;i++){
        float dz=z-distanceAt(texture2D(depthMap,p+offset*pixel*radius*(.31+.09*float(i))).r);
        sum+=smoothstep(.65,4.,dz)*(1.-smoothstep(9.,26.,dz));
        offset=mat2(-.7374,.6755,-.6755,-.7374)*offset;
      }
      return 1.-.059*sum;
    }
    vec3 eyePos(vec2 p,float z){return vec3((p*2.-1.)*eye,-1.)*z;}
    // Integrate the visible cosine-weighted arc between paired depth horizons.
    float sliceArc(float h,float n){
      return .25*(cos(n)+2.*h*sin(n)-cos(2.*h-n));
    }
    float horizonAO(vec2 p,vec3 pos,vec3 N){
      vec3 V=normalize(-pos);
      vec2 axis=vec2(.92388,.382683);
      float visibility=0.;
      float reach=clamp(8./(-pos.z*pixel.y*eye.y),3.,19.);
      for(int i=0;i<3;i++){
        vec3 B=normalize(cross(V,vec3(axis,0.))),T=cross(B,V);
        vec3 pn=N-B*dot(N,B);
        float n=atan(dot(pn,T),max(.001,dot(pn,V)));
        vec2 horizons=vec2(-1.);
        for(int j=1;j<=3;j++){
          vec2 offset=axis*pixel*reach*(float(j*j)/9.);
          vec2 left=p-offset,right=p+offset;
          vec3 a=eyePos(left,distanceAt(texture2D(depthMap,left).r))-pos;
          vec3 b=eyePos(right,distanceAt(texture2D(depthMap,right).r))-pos;
          vec2 d=max(vec2(.0001),vec2(length(a),length(b)));
          vec2 slope=vec2(dot(a,V),dot(b,V))/d-.043;
          horizons=max(horizons,mix(slope,vec2(-1.),smoothstep(6.,24.,d)));
        }
        vec2 h=clamp(vec2(-1.,1.)*acos(clamp(horizons,-1.,1.)),n-1.570796,n+1.570796);
        visibility+=length(pn)*(sliceArc(h.x,n)+sliceArc(h.y,n));
        axis=mat2(.5,.8660254,-.8660254,.5)*axis;
      }
      return mix(.56,1.,clamp(visibility/3.,0.,1.));
    }
    // Trace a short reflected ray against opaque scene depth. Misses retain
    // the material's radiance probe. Fade at screen edges and discontinuities.
    vec3 reflection(vec3 pos,vec3 N){
      vec3 I=normalize(pos),R=reflect(I,N);
      float grazing=1.-max(0.,dot(-I,N));
      if(grazing<.17||R.z>.5)return vec3(0.);
      float lastGap=-1.;
      for(int i=1;i<=9;i++){
        float stepLen=float(i*i)*.59;
        vec3 q=pos+N*.52+R*stepLen;
        vec2 uv=.5-.5*q.xy/(q.z*eye);
        vec2 edge=min(uv,1.-uv);
        if(min(edge.x,edge.y)<.002)break;
        float gap=-q.z-distanceAt(texture2D(depthMap,uv).r);
        if(lastGap<0.&&gap>=0.&&gap<.8+.58*float(i)){
          float fade=smoothstep(.002,.058,min(edge.x,edge.y))*(1.-stepLen/55.);
          return min(texture2D(tDiffuse,uv).rgb,vec3(2.))*fade*grazing*grazing*.21;
        }
        lastGap=gap;
      }
      return vec3(0.);
    }
    // Integrate a bounded, optically thin corona up to the first opaque surface.
    vec3 scatter(vec2 p,float z){
      vec3 ray=vec3((p*2.-1.)*eye,-1.);
      float stop=z*length(ray);ray=normalize(ray);
      float center=dot(ray,star.xyz);
      float h2=star.w*star.w-dot(star.xyz,star.xyz)+center*center;
      if(h2<=0.)return vec3(0.);
      float start=max(0.,center-sqrt(h2)),end=min(stop,center+sqrt(h2));
      if(end<=start)return vec3(0.);
      float stepSize=(end-start)/8.,density=0.;
      for(int i=0;i<8;i++){
        vec3 q=(ray*(start+(float(i)+.5)*stepSize)-star.xyz)/star.w;
        float haze=1.-length(q);
        float dust=.72+.28*sin(19.*q.y+clock*.3+3.*sin(q.z*9.+q.x*16.));
        density+=dust*haze*haze/(.14+dot(q,q));
      }
      return sunColor*density*(.115*stepSize/star.w);
    }
    void main(){
      vec2 p=tc;
      for(int i=0;i<10;i++){
        if(i>=count)break;
        vec4 jet=jets[i];
        vec2 d=(tc-jet.xy)/pixel;
        float r=length(d)/jet.z;
        if(r<1.){
          float curl=sin(14.*r-clock*24.)*sin(d.y*.18+clock*16.);
          float strength=jet.w<0.?3.*exp(-56.*(r-.71)*(r-.71)):jet.w*curl*(1.-r);
          p+=pixel*strength*d/max(1.,length(d));
        }
      }
      float raw=texture2D(depthMap,p).r;
      float depth=distanceAt(raw);
      vec3 rgb=texture2D(tDiffuse,p).rgb;
      // History already contains contact shadows and scattering. Compute
      // these once on the new frame, before blending in the previous one.
      vec3 P=eyePos(p,depth);
      vec3 face=cross(dFdx(P),dFdy(P));
      float shade=1.;
      if(occlusion&&depth<7500.){
        shade=contact(p,depth);
        if(ultra&&depth<2800.&&dot(face,face)>1.e-12){
          vec3 N=normalize(face);
          if(dot(N,-P)>0.){
            shade*=horizonAO(p,P,N);
            rgb+=reflection(P,N)*(1.-smoothstep(.66,1.8,max(rgb.r,max(rgb.g,rgb.b))));
          }
        }
      }
      vec3 fog=star.w>0.?scatter(p,depth):vec3(0.);
      rgb=rgb*shade+fog;
      if(reuse){
        vec4 clip=reprojection*vec4(p*2.-1.,raw*2.-1.,1.);
        vec3 prev=clip.xyz/clip.w*.5+.5;
        vec4 old=texture2D(previous,prev.xy);
        float diff=abs(old.a-log2(distanceAt(prev.z)));
        if(clip.w>0. && all(greaterThan(prev,vec3(0.)))&&all(lessThanEqual(prev,vec3(1.)))&&diff<.016){
          vec3 lo=rgb,hi=rgb;
          for(int i=0;i<4;i++){
            vec2 d=i==0?vec2(1,0):i==1?vec2(0,1):i==2?vec2(-1,0):vec2(0,-1);
            vec3 c=texture2D(tDiffuse,p+pixel*d).rgb*shade+fog;
            lo=min(lo,c);hi=max(hi,c);
          }
          vec3 saved=clamp(old.rgb,lo,hi);
          float change=length(rgb-saved)/(.12+length(rgb)+length(saved));
          float confidence=(1.-smoothstep(.002,.016,diff))*(1.-smoothstep(.06,.42,change));
          rgb=mix(rgb,saved,.76*confidence);
        }
      }

      gl_FragColor=vec4(rgb,log2(depth));
    }`
  });
  const copy=new THREE.ShaderPass(THREE.CopyShader);
  for(const pass of [resolve,copy])pass.material.depthWrite=pass.material.depthTest=false;
  const draw=scenePass.render.bind(scenePass);
  const o=optics={color,history,resolve,valid:false,samples:color.samples,frame:0,last:new THREE.Matrix4()};
  const vp=new THREE.Matrix4(),original=new THREE.Matrix4();
  scenePass.render=(r,write,read)=>{
    const u=resolve.uniforms;
    const temporal=!!G&&Q.temporal&&!reducedMotion.matches;
    const proj=camera3.projectionMatrix;
    original.copy(proj);
    if(temporal){
      const [x,y]=[[.125,.375],[-.125,-.375],[.375,-.125],[-.375,.125]][o.frame++%4];
      proj.elements[8]+=2*x/color.width;proj.elements[9]+=2*y/color.height;
      camera3.projectionMatrixInverse.copy(proj).invert();
    }
    try{
      vp.multiplyMatrices(proj,camera3.matrixWorldInverse);
      u.reprojection.value.copy(vp).invert().premultiply(o.last);
      u.eye.value.set(1/proj.elements[0],1/proj.elements[5]);
      u.reuse.value=temporal&&o.valid;
      u.previous.value=u.reuse.value?history.texture:null;
      u.ultra.value=Q.detail===3;u.occlusion.value=Q.occlusion;
      u.depthMap.value=color.depthTexture;
      collectOptics(u);
      draw(r,write,color);
      if(!temporal&&!u.occlusion.value&&!u.count.value&&!u.star.value.w && G)copy.render(r,read,color);
      else resolve.render(r,read,color);
      if(temporal)copy.render(r,history,read);
      o.valid=temporal;o.last.copy(vp);
    }finally{
      proj.copy(original);
      camera3.projectionMatrixInverse.copy(proj).invert();
    }
  };
}
function collectOptics(u){
  u.star.value.set(0,0,0,0);u.count.value=0;
  if(!G)return;
  const motion=!reducedMotion.matches;
  u.clock.value=motion?G.time:0;
  if(Q.shafts){
    let best=Infinity;
    for(const s of G.suns){
      const d=Math.hypot(s.x-cam.x,s.y-cam.y);
      if(d>=best)continue;
      best=d;
      const p=new THREE.Vector3(s.x,20,s.y).applyMatrix4(camera3.matrixWorldInverse);
      u.star.value.set(p.x,p.y,p.z,s.r*6*(1+.45*(s.pulse||0)));
      u.sunColor.value.setHSL(s.hue/360,.88,.62);
    }
  }
  if(!motion||!Q.heat)return;
  const add=(p,r,power)=>{
    if(!p.s||r<4||p.x< -r||p.y< -r||p.x>VW+r||p.y>VH+r)return;
    u.jets.value[u.count.value++].set(p.x/VW,1-p.y/VH,r/(VW*u.pixel.value.x),power);
  };
  for(const f of G.fx){
    if(u.count.value>=10)return;
    if(f.type!=='explosion'||!seen(f.x,f.y))continue;
    const p=worldToScreen(f.x,f.y,16);
    add(p,p.s*f.size*(.4+f.t/f.life*1.65),-1);
  }
  for(const [id,o] of objs){
    if(u.count.value>=10)return;
    if(!o.visible)continue;
    const e=getEnt(id);if(!e||e.def.faction==='marrow')continue;
    if(e.def.faction==='caravan'&&(e.def.supreme||e.type==='ark'||e.type==='foundry')){
      const core=worldToScreen(e.x,e.y,flyH(e)+e.r*.45);
      add(core,e.r*core.s*.45,1.24);
      if(u.count.value>=10)return;
    }
    if(!(o.userData.throttle>.12))continue;
    const d=wakeOffset(e)+e.r*.76;
    const p=worldToScreen(e.x-d*Math.cos(e.angle),e.y-d*Math.sin(e.angle),flyH(e));
    add(p,e.r*p.s*.72,e.def.faction==='caravan'?3.4:2.3);
  }
}
