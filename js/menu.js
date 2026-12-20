'use strict';

const presets={
  low:{resolution:.7,bloom:false,occlusion:false,heat:false,shafts:false,temporal:false},
  medium:{resolution:.85,bloom:true,occlusion:false,heat:true,shafts:false,temporal:false},
  high:{resolution:1,bloom:true,occlusion:true,heat:true,shafts:true,temporal:false},
  ultra:{resolution:1,bloom:true,occlusion:true,heat:true,shafts:true,temporal:true},
};
function qualityLevel(){return Math.max(0,Object.keys(presets).indexOf(settings.quality));}
const defaults={quality:'high',ceiling:'auto',...presets.high, motion:'system', scroll:1, edge:true, volume:.32, music:.38};
const settings={...defaults};
const preferenceKey='starflight.settings.v1';
try {
  const saved=JSON.parse(localStorage.getItem(preferenceKey)||'{}');
  for(const key in defaults)if(typeof saved[key]===typeof defaults[key])settings[key]=saved[key];
} catch {} // Private browsing may restrict storage.
const systemMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
const reducedMotion={get matches(){
  return settings.motion==='reduced'||(settings.motion==='system'&&systemMotion.matches);
}};

function applySettings(){
  syncMusic();
  document.body.classList.toggle('still',reducedMotion.matches);
  if(composer)composer.passes[1].enabled=settings.bloom;
  if(renderer){scalePipeline();if(!composer&&!plain)graphicsStatus(glCv.width,glCv.height);}
}
function menuOpen(){return $('menu').style.display!=='none';}
function menuPage(page){
  syncMusic();silenceSpace();
  const panel=$('menu').querySelector('.panel');
  panel.dataset.page=page;
  const setup=page==='match';
  panel.querySelector('nav').hidden=!setup;
  panel.querySelectorAll('.setup').forEach(el=>el.hidden=true);
  if(setup)panel.querySelector('nav button').click();
  if(page==='controls')$('setup-2').hidden=false;
  $('start').hidden=!setup;
  for(const id of ['home','options','breakMenu','leave'])$(id).hidden=page!==id;
  $('back').hidden=['home','breakMenu','leave'].includes(page);
  $('pageTitle').textContent=({options:'Settings',controls:'Controls',breakMenu:'Paused',leave:'Leave this match?'})[page]||'';
  $('pageTitle').hidden=!$('pageTitle').textContent;
  panel.scrollTop=0;
  if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
}
function pauseMenu(){
  if(!G||researchOpen())return;
  UI.keys={};UI.drag=null;UI.mmDrag=false;UI.mouse.inWindow=false;
  $('menu').style.display='flex';$('hud').inert=true;
  menuPage('breakMenu');
}
function resumeMatch(){
  $('menu').style.display='none';$('hud').inert=false;
  syncMusic();UI.mouse.inWindow=false;UI.paused=false;$('paused').style.display='none';
}
function initFrontMenu(){
  const panel=$('menu').querySelector('.panel');
  panel.querySelector('h1').insertAdjacentHTML('afterend',`
    <h2 id="pageTitle"></h2>
    <div id="home" class="menuActions">
      <button id="play" class="primary">Play skirmish <span>→</span></button>
      <button data-page="options">Settings <span>›</span></button>
      <button data-page="controls">Controls <span>›</span></button>
    </div>
    <div id="breakMenu" class="menuActions" hidden>
      <button id="resume" class="primary">Resume <span>→</span></button>
      <button data-page="options">Settings <span>›</span></button>
      <button data-page="controls">Controls <span>›</span></button>
      <button data-page="leave">Leave match <span>›</span></button>
    </div>
    <div id="leave" class="menuActions" hidden>
      <p>Progress in this skirmish will be lost.</p>
      <button data-page="breakMenu" class="primary">Stay in match</button>
      <button id="abandon">Return to main menu</button>
    </div>
    <section id="options" hidden>
      <div class="optionTabs" role="group" aria-label="Settings categories">
        <button data-group="displayOptions" aria-controls="displayOptions" aria-pressed="true">Display</button>
        <button data-group="effectOptions" aria-controls="effectOptions" aria-pressed="false">Effects</button>
        <button data-group="playOptions" aria-controls="playOptions" aria-pressed="false">Camera &amp; sound</button>
      </div>
      <div id="displayOptions">
      <label>Graphics preset<select id="quality">
        <option value="low">Low</option><option value="medium">Medium</option>
        <option value="high">High</option><option value="ultra">Ultra</option>
      </select></label>
      <label>Resolution limit<select id="ceiling"><option value="auto">1920 × 1200</option>
        <option value="qhd">1440p</option><option value="uhd">4K</option></select></label>
      <label>Render resolution<select id="resolution">
        <option value="1">Full</option><option value="0.85">85%</option><option value="0.7">70%</option>
      </select></label>
      <label>Motion<select id="motion"><option value="system">System</option><option value="full">Full</option><option value="reduced">Reduced</option></select></label>
      <button id="fullscreen">Enter fullscreen</button>
      </div>
      <div id="effectOptions" hidden>
      <label>Light bloom<input id="bloom" type="checkbox"></label>
      <label>Contact shadows<input id="occlusion" type="checkbox"></label>
      <label>Heat distortion<input id="heat" type="checkbox"></label>
      <label>Volumetric light<input id="shafts" type="checkbox"></label>
      <label>Temporal anti-aliasing<input id="temporal" type="checkbox"></label>
      <small id="graphicsNote"></small>
      </div>
      <div id="playOptions" hidden>
      <h3>Camera</h3>
      <label>Edge scrolling<input id="edge" type="checkbox"></label>
      <label>Pan speed <input type="range" id="scroll" min=".4" max="2" step=".1"><output for="scroll"></output></label>
      <h3>Sound</h3>
      <label>Menu music <input type="range" id="music" min="0" max="1" step=".01"><output for="music"></output></label>
      <label>Effects volume <input type="range" id="volume" min="0" max="1" step=".01"><output for="volume"></output></label>
      </div>
      <footer><button id="restore">Restore defaults</button></footer>
      <p id="saveStatus" role="status"></p>
    </section>`);
  panel.insertAdjacentHTML('beforeend','<button id="back">← &nbsp; Back</button>');
  const groups=$('options').querySelectorAll('[data-group]');
  for(const button of groups)button.onclick=()=>{
    for(const tab of groups){
      $(tab.dataset.group).hidden=tab!==button;
      tab.setAttribute('aria-pressed',String(tab===button));
    }
  };
  function back(){
    const page=panel.dataset.page;
    if(page==='breakMenu')resumeMatch();
    else if(page!=='home')menuPage(G?'breakMenu':'home');
  }
  $('play').onclick=()=>menuPage('match');
  $('back').onclick=back;
  $('resume').onclick=resumeMatch;
  $('abandon').onclick=showMenu;
  panel.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>menuPage(b.dataset.page));
  panel.addEventListener('click',ev=>{if(ev.isTrusted&&ev.target.closest('button'))playCue('menu');});
  window.addEventListener('keydown',ev=>{
    if(ev.key!=='Escape'||ev.repeat||!menuOpen())return;
    ev.preventDefault();ev.stopImmediatePropagation();back();
  },true);
  const full=$('fullscreen');
  full.hidden=!document.fullscreenEnabled;
  document.addEventListener('fullscreenchange',()=>{
    full.textContent=document.fullscreenElement?'Exit fullscreen':'Enter fullscreen';
  });
  full.onclick=async()=>{
    try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}
    catch{$('saveStatus').textContent='Fullscreen is unavailable in this window.';}
  };
  function reflect(){
    for(const key in defaults){
      const input=$(key);
      if(input.type==='checkbox')input.checked=settings[key];else input.value=settings[key];
      if(input.type==='range')input.nextElementSibling.value=Math.round(settings[key]*100)+'%';
    }
    applySettings();
  }
  function persist(){
    reflect();
    try{localStorage.setItem(preferenceKey,JSON.stringify(settings));$('saveStatus').textContent='Saved on this device';}
    catch{$('saveStatus').textContent='Applies to this session only';}
  }
  for(const key in defaults){
    const input=$(key);
    input.oninput=()=>{
      settings[key]=input.type==='checkbox'?input.checked:typeof defaults[key]==='number'?Number(input.value):input.value;
      if(key==='quality')Object.assign(settings,presets[settings.quality]);
      persist();
    };
  }
  $('volume').onchange=()=>playCue('menu');
  $('restore').onclick=()=>{Object.assign(settings,defaults);persist();};
  systemMotion.addEventListener?.('change',applySettings);
  reflect();menuPage('home');startAudio();
}

function graphicsStatus(w,h){
  const note=$('graphicsNote');
  if(!note)return;
  const motion=reducedMotion.matches;
  for(const key of ['bloom','heat','temporal','shafts','occlusion']){
    $(key).disabled=!composer||(motion&&(key==='heat'||key==='temporal'));
  }
  note.textContent=w+' × '+h+' internal resolution'+(!composer?' · HDR effects unavailable':motion?' · Reduced motion pauses heat and temporal AA':'');
}
