'use strict';

// Music can start immediately in the desktop app. In browsers, retry on the
// first gesture if the autoplay policy requires explicit interaction.
let score, audioBus, lastCue=-1, mixAt=-1, voices;
function startAudio(){
  score=new Audio('assets/audio/outer-meridian.ogg');
  score.loop=true;
  const unlock=()=>{
    try{
      if(window.AudioContext){
        audioBus ||= new AudioContext();
        if(audioBus.state==='suspended')audioBus.resume().catch(()=>{});
      }
    }catch{}
    if(score.paused&&menuOpen()&&settings.music>0)syncMusic();
  };
  window.addEventListener('pointerdown',unlock,true);
  window.addEventListener('keydown',unlock,true);
  document.addEventListener('visibilitychange',()=>{
    syncMusic();
    if(document.hidden)silenceSpace();
  });
  syncMusic();
}
function syncMusic(){
  if(!score)return;
  score.volume=settings.music;
  if(!menuOpen()||document.hidden||!settings.music){score.pause();return;}
  if(score.paused)score.play().catch(()=>{});
}

function panNode(ac,pan){
  if(!ac.createStereoPanner)return ac.destination;
  const node=ac.createStereoPanner();
  node.pan.value=pan;
  node.connect(ac.destination);
  return node;
}
// Mono one-shots are rendered once, before launch. Each layer describes
// onset, duration, starting and ending pitch, level and filtered noise mix.
// A local RNG keeps sound design independent of the match seed.
const patches={
  menu:[[0,.09,540,780,.09],[.017,.095,1080,1210,.026]],
  link:[[0,.18,490,660,.06],[.062,.24,880,990,.042]],
  unlink:[[0,.17,770,480,.06],[.05,.24,460,246,.042]],
  cargo:[[0,.082,1460,620,.038,.72],[.035,.16,336,425,.035]],
  complete:[[0,.28,173,93,.11,.48],[.069,.19,390,392,.064],[.136,.24,589,587,.052]],
  jump:[[0,.25,110,970,.08,.22],[.052,.44,1700,81,.19,.9],[.08,.52,95,54,.13]],
  launch:[[0,.34,160,550,.08,.42],[.06,.35,86,156,.12]],
  arrival:[[0,.44,820,132,.19,.64],[.11,1.38,91,34,.4],[.13,.75,205,88,.18,.14],[.19,1.2,210,45,.28,1]],
  cannon:[[0,.13,2180,330,.27,.52],[.016,.72,146,46,.31],[.02,.49,620,77,.21,.46],[.07,.82,270,54,.22,1]],
  siege:[[0,.12,3200,270,.26,.88],[.011,.57,266,79,.23,.25],[.02,1.64,89,32,.47],
         [.047,1.09,172,64,.2],[.082,1.35,390,43,.39,1],[.22,.85,96,42,.14,.32]],
  plasma:[[0,.31,920,130,.16,.12],[.01,.41,188,62,.19],[.025,.44,710,90,.13,.93]],
  missile:[[0,.1,530,120,.17,.6],[.02,.52,1900,320,.19,.98],[.04,.28,250,94,.12]],
  laser:[[0,.126,1190,235,.091],[0,.083,2440,470,.042,.25],[.01,.16,780,130,.062,.77]],
  prism:[[0,.21,1660,410,.078],[.005,.26,1110,269,.06],[.026,.34,810,365,.045,.4]],
  bite:[[0,.082,1510,183,.16,.93],[.018,.25,324,78,.12,.36],[.067,.19,580,168,.082,.65]],
  drain:[[0,.34,316,116,.13,.49],[.038,.32,168,502,.072],[.095,.17,910,430,.06,.64]],
  shield:[[0,.14,930,260,.09,.32],[0,.27,285,119,.1],[.013,.27,529,350,.043]],
  collapse:[[0,.45,1930,102,.22,.44],[.04,.56,740,135,.13],[.07,.72,185,43,.24]],
  hit:[[0,.082,2980,700,.095,.87],[.005,.13,410,160,.07,.36]],
  explosion:[[0,.108,2420,284,.16,.92],[.009,.58,138,44,.22],[.02,.61,710,62,.29,1]],
  shatter:[[0,.068,3910,960,.21,.91],[.05,.074,2110,620,.19,.74],[.114,.082,3130,680,.18,.87],
           [.14,.85,137,43,.31],[.16,.94,670,65,.34,.98],[.23,.35,945,183,.095,.77]],
  crystal:[[0,.099,4200,1530,.18,.81],[.039,.37,1810,1720,.076],[.095,.47,2650,2470,.051],
           [.14,.67,175,52,.23],[.15,.78,1000,112,.25,1]]
};
const sampleRateFX=32000, samples=new Map();
function prepareCues(){
  if(samples.size)return;
  const rand=makeRng(371923);
  for(const [name,layers] of Object.entries(patches)){
    const data=new Float32Array(Math.ceil(Math.max(...layers.map(r=>r[0]+r[1]))*sampleRateFX));
    for(const [delay,length,from,to,level,noise=0] of layers){
      const offset=Math.floor(delay*sampleRateFX),n=Math.floor(length*sampleRateFX);
      let phase=0,low=0;
      for(let i=0;i<n;i++){
        const t=i/sampleRateFX,k=i/n,frequency=to+(from-to)*(1-k)**5;
        phase+=2*Math.PI*frequency/sampleRateFX;
        low+=(rand()*2-1-low)*Math.min(.98,frequency*.00048);
        const envelope=Math.min(1,t/.003)*(1-k)**3;
        data[offset+i]+=level*envelope*((1-noise)*Math.sin(phase)+noise*low*1.85);
      }
    }
    // Gentle peak saturation preserves the short attack of the loudest impacts.
    for(let i=0;i<data.length;i++)data[i]=Math.tanh(data[i]*1.25);
    samples.set(name,data);
  }
}
let cueBus;
const buffers=new Map(),cueTimes=new Map(),cueRandom=makeRng(13217);
function playCue(type,point){
  if(!settings.volume||!audioBus||document.hidden||!patches[type])return;
  const ac=audioBus,t=ac.currentTime,ui=type==='menu';
  if(!ui&&(ac.state!=='running'||UI.paused||menuOpen()||researchOpen()||matchLoading))return;
  const heavy=['cannon','siege','arrival','collapse','shatter','crystal'].includes(type);
  const last=cueTimes.get(type)??-1;
  const gap=type==='cargo'?.38:heavy?.15: type==='explosion'?.093:.07;
  if(!ui&&(t-last<gap||!heavy&&type!=='explosion'&&t-lastCue<.026))return;
  cueTimes.set(type,t);if(!heavy&&!ui)lastCue=t;
  if(!cueBus){
    cueBus=ac.createDynamicsCompressor();cueBus.threshold.value=-12;cueBus.knee.value=8;
    cueBus.ratio.value=6;cueBus.attack.value=.003;cueBus.release.value=.18;cueBus.connect(ac.destination);
  }
  if(!buffers.has(type)){
    prepareCues();
    const data=samples.get(type),b=ac.createBuffer(1,data.length,sampleRateFX);
    b.getChannelData(0).set(data);buffers.set(type,b);
  }
  const pan=point?clamp(2*point.x/VW-1,-1,1):0;
  const gain=ac.createGain(),voice=ac.createBufferSource();
  voice.buffer=buffers.get(type);
  voice.playbackRate.value=ui?1:1+(cueRandom()-.5)*(heavy?.084:.19);
  gain.gain.value=settings.volume*(ui?1:clamp(.25+.57*cam.zoom,.2,1)*(1-.28*Math.abs(pan)));
  voice.connect(gain);
  if(ac.createStereoPanner){
    const stereo=ac.createStereoPanner();stereo.pan.value=pan;gain.connect(stereo).connect(cueBus);
  }else gain.connect(cueBus);
  voice.start(t);
}
function effectSound(f){
  if(f.cue)return f.cue;
  if(f.type==='ring'&&f.color==='#8bfbff')return 'jump';
  if(f.type==='explosion')return f.source==='sovereign'||f.capital?'siege':'explosion';
  if(f.type==='hit')return 'hit';
  if(f.type==='shatter')return f.rock==='crystal'||f.rock==='iridium'?'crystal':'shatter';
  if(f.type==='laser'||f.type==='muzzle'){
    if(f.source==='sovereign')return 'cannon';
    if(f.faction==='marrow')return f.drain?'drain':'bite';
    if(f.weapon==='missile')return 'missile';
    if(f.weapon==='plasma')return 'plasma';
    return f.faction==='caravan'?'prism':'laser';
  }
}

// One persistent voice per family. Dominant nearby sources crossfade, so
// fleets of hundreds cost the same audio graph as a single ship.
function makeVoices(ac){
  const R=makeRng(1475), noise=ac.createBuffer(1,ac.sampleRate*3,ac.sampleRate);
  const channel=noise.getChannelData(0);
  for(let i=0;i<channel.length;i++)channel[i]=R()*2-1;
  const result={};
  for(const [name,hz,rate,depth,cutoff] of [
    ['star',44,.22,.42,290],['drive',73,3,.08,500],['port',98,.53,.16,0],
    ['marrow',51,1.38,.54,175],['mining',222,8,.41,1300],['mineral',586,.66,.25,0],
    ['rift',37,.36,.72,740]
  ]){
    const gain=ac.createGain(), tone=ac.createOscillator(), wobble=ac.createOscillator();
    const lfo=ac.createGain(),amp=ac.createGain(),pan=panNode(ac,0);
    gain.gain.value=0;gain.connect(pan);amp.connect(gain);
    tone.type=name==='drive'||name==='marrow'?'triangle':'sine';
    tone.frequency.value=hz;tone.connect(amp);tone.start();
    wobble.frequency.value=rate;lfo.gain.value=depth;
    wobble.connect(lfo).connect(amp.gain);wobble.start();
    if(cutoff){
      const source=ac.createBufferSource(),filter=ac.createBiquadFilter(),boost=ac.createGain();
      source.buffer=noise;source.loop=true;filter.type='lowpass';filter.frequency.value=cutoff;
      boost.gain.value=name==='star'?8:2.2;
      source.connect(filter).connect(boost).connect(amp);source.start(0,R()*2);
    }
    result[name]={gain:gain.gain,pan:pan.pan,hz,freq:tone.frequency};
  }
  return result;
}
function silenceSpace(){
  if(voices)for(const v of Object.values(voices))v.gain.setTargetAtTime(0,audioBus.currentTime,.07);
  mixAt=-1;
}
function mixSpace(visible){
  if(!audioBus||audioBus.state!=='running'||document.hidden||menuOpen()||researchOpen()||UI.paused||!settings.volume){
    if(mixAt>=0)silenceSpace();
    return;
  }
  const t=audioBus.currentTime;
  if(t-mixAt<.085)return;
  mixAt=t;
  voices ||= makeVoices(audioBus);
  const focus=clamp((cam.zoom-.38)/1.77,0,1);
  for(const v of Object.values(voices))v.level=0;
  function offer(name,e,intensity,pitch=1){
    const q=worldToScreen(e.x,e.y,flyH(e)),v=voices[name];
    if(!q.s)return;
    const x=q.x/VW*2-1,y=q.y/VH*2-1;
    const distance=Math.max(0,Math.hypot(x,y)-.7*(e.r||0)*q.s/VH);
    const level=intensity*settings.volume*(.035+.965*focus*focus)*Math.max(0,1-distance*.86)**2;
    if(level>v.level){v.level=level;v.side=clamp(x,-.87,.87);v.pitch=pitch;}
  }
  for(const e of visible){
    if(e.kind==='unit'||e.kind==='building'){
      if(e.order?.phase==='mine'||(e.type==='bore'&&e.built&&!e.husk))offer('mining',e,.084,1+.04*Math.sin(G.time*3));
      const bio=e.def.faction==='marrow',port=e.kind==='building';
      offer(bio?'marrow':port?'port':'drive',e,port?.073:.106,
        (e.moving?1.3:1)*(e.def.supreme?.68:1)*(e.def.faction==='caravan'?1.38:1));
    }else if(e.kind==='asteroid')offer('mineral',e,e.type==='ore'?.009:.029,e.type==='iridium'?1.5:e.type==='relic'?1.25:.75);
  }
  for(const star of G.suns)offer('star',star,.135+.05*(star.pulse||0),1+.26*(star.pulse||0));
  for(const ev of G.events)if(ev.state==='active'){
    if(ev.type==='blackhole'||ev.type==='comet')offer('rift',ev,.14);
    if(ev.type==='wormhole')for(const m of ev.m)offer('rift',m,.09,1.84);
  }
  for(const v of Object.values(voices)){
    v.gain.setTargetAtTime(v.level,t,.15);
    if(v.level){
      v.freq.setTargetAtTime(v.hz*v.pitch,t,.18);
      if(v.pan)v.pan.setTargetAtTime(v.side,t,.14);
    }
  }
}
