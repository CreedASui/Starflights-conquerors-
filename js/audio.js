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
function playCue(type,point){
  if(!settings.volume||!audioBus||document.hidden)return;
  const ui=type==='menu', ac=audioBus,t=ac.currentTime;
  if(!ui&&(ac.state!=='running'||t-lastCue<.085||UI.paused||menuOpen()))return;
  if(!ui)lastCue=t;
  // 'link' / 'unlink': a soft rising or falling chime when one of your station links locks on or breaks
  const blast=type==='explosion', tie=type==='link'||type==='unlink', length=blast?.34:ui?.105:tie?.22:.135;
  const osc=ac.createOscillator(), envelope=ac.createGain();
  osc.type=blast?'triangle':'sine';
  osc.frequency.setValueAtTime(blast?134:ui?480:tie?(type==='link'?520:700):990,t);
  osc.frequency.exponentialRampToValueAtTime(blast?31:ui?725:tie?(type==='link'?880:330):170,t+length);
  const pan=point?clamp(2*point.x/VW-1,-1,1):0;
  const level=ui?1:.28+.68*cam.zoom*(1-.38*Math.abs(pan));
  envelope.gain.setValueAtTime(0,t);
  envelope.gain.linearRampToValueAtTime(settings.volume*level*(blast?.21:ui?.12:tie?.03:.05),t+(tie?.03:.006));
  envelope.gain.exponentialRampToValueAtTime(.0001,t+length);
  osc.connect(envelope).connect(panNode(ac,pan));osc.start(t);osc.stop(t+length);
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
