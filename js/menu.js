'use strict';

const defaults={quality:'auto', resolution:1, sharpness:.65, bloom:true, fpsCap:0, showFps:false, motion:'system', scroll:1, edge:true, volume:.32, music:.38};
const settings={...defaults};
const preferenceKey='starflight.settings.v1';
try {
  const saved=JSON.parse(localStorage.getItem(preferenceKey)||'{}');
  for(const key in defaults)if(typeof saved[key]===typeof defaults[key])settings[key]=saved[key];
} catch {} // Private browsing may restrict storage.
if(![.5,.7,.85,1,1.25].includes(settings.resolution))settings.resolution=1;
settings.sharpness=Math.min(1,Math.max(0,settings.sharpness));
const systemMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
if(typeof QUALITY!=='undefined' && settings.quality!=='auto' && !QUALITY[settings.quality])settings.quality=defaults.quality;
// Read by every animated ship each frame, so it is a plain value: applySettings keeps it current.
const reducedMotion={matches:false};
function syncMotion(){
  reducedMotion.matches=settings.motion==='reduced'||(settings.motion==='system'&&systemMotion.matches);
}
syncMotion();

function applySettings(){
  syncMusic();syncMotion();
  document.body.classList.toggle('still',reducedMotion.matches);
  if(renderer){pipeW=0;applyQuality();}   // also re-sizes the optics targets (temporal AA follows the motion setting)
  const box=$('fpsBox'); if(box)box.hidden=!settings.showFps;
  describeGraphics();
}
// One quiet line under the display settings: what Auto chose, and a warning when there is no graphics card behind the game.
function describeGraphics(){
  const note=$('gpuNote'); if(!note||typeof graphicsSummary!=='function')return;
  note.textContent=graphicsSummary();
  note.classList.toggle('warn',softwareGL);
  const bloom=$('bloom'); if(bloom){bloom.disabled=!Q.bloom;bloom.parentElement.title=Q.bloom?'':'The '+Q.label+' preset draws no bloom';}
  const home=$('gpuWarn'); if(home)home.hidden=!softwareGL;
}
function saveSettings(){
  try{localStorage.setItem(preferenceKey,JSON.stringify(settings));return true;}catch{return false;}
}
function toggleFps(){
  settings.showFps=!settings.showFps;
  const input=$('showFps'); if(input)input.checked=settings.showFps;
  applySettings();saveSettings();
}
// In the desktop app the page can ask the shell (desktop/main.js) about the window and the graphics card.
const desktopShell=location.protocol==='game:';
async function shellCall(what){
  try{const r=await fetch('__shell/'+what,{cache:'no-store'});return r.ok?await r.json():null;}catch{return null;}
}
function menuOpen(){return $('menu').style.display!=='none';}
function menuPage(page){
  if(page==='leave'&&G&&G.over){showMenu();return;}     // nothing left to lose once the match is decided
  syncMusic();silenceSpace();
  const panel=$('menu').querySelector('.panel');
  panel.dataset.page=page;
  const setup=page==='match';
  panel.querySelector('nav').hidden=!setup;
  panel.querySelectorAll('.setup').forEach(el=>el.hidden=true);
  if(setup)panel.querySelector('nav button').click();
  if(page==='controls')$('setup-2').hidden=false;
  if(page==='options'){describeGraphics();$('fullscreen').sync?.();}
  $('start').hidden=!setup;
  for(const id of ['home','options','breakMenu','leave'])$(id).hidden=page!==id;
  $('back').hidden=['home','breakMenu','leave'].includes(page);
  $('pageTitle').textContent=({options:'Settings',controls:'Controls',breakMenu:G&&G.over?'Match over':'Paused',leave:'Leave this match?'})[page]||'';
  $('pageTitle').hidden=!$('pageTitle').textContent;
  $('resume').firstChild.textContent=G&&G.over?'Keep watching ':'Resume ';
  panel.scrollTop=0;
  if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
}
function pauseMenu(){
  if(!G||researchOpen()||matchLoading||$('end').style.display==='flex')return;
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
      <p id="gpuWarn" role="note" hidden>Running without hardware acceleration: update your graphics driver.</p>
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
      <label>Graphics quality<select id="quality">
        <option value="auto">Auto</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="ultra">Ultra</option>
      </select></label>
      <p id="gpuNote" role="status"></p>
      <label>Render resolution<select id="resolution">
        <option value="1.25">125% · Fine</option><option value="1">100%</option><option value="0.85">85%</option><option value="0.7">70%</option><option value="0.5">50%</option>
      </select></label>
      <label>Motion<select id="motion"><option value="system">System</option><option value="full">Full</option><option value="reduced">Reduced</option></select></label>
      <button id="fullscreen">Enter fullscreen</button>
      </div>
      <div id="effectOptions" hidden>
      <label>Sharpness<input type="range" id="sharpness" min="0" max="1" step=".05"><output for="sharpness"></output></label>
      <label>Light bloom<input id="bloom" type="checkbox"></label>
      <label>Frame rate limit<select id="fpsCap">
        <option value="0">Off</option><option value="30">30 fps</option><option value="60">60 fps</option><option value="120">120 fps</option><option value="144">144 fps</option>
      </select></label>
      <label>Show frame rate <kbd>F3</kbd><input id="showFps" type="checkbox"></label>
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
  // Browser fullscreen needs a user gesture. Try once and respect a later exit.
  let firstPlay=true;
  $('play').onclick=()=>{
    if(firstPlay&&!desktopShell&&document.fullscreenEnabled&&!document.fullscreenElement){
      document.documentElement.requestFullscreen().catch(()=>{});
    }
    firstPlay=false;menuPage('match');
  };
  $('back').onclick=back;
  $('resume').onclick=resumeMatch;
  $('abandon').onclick=showMenu;
  panel.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>menuPage(b.dataset.page));
  panel.addEventListener('click',ev=>{if(ev.isTrusted&&ev.target.closest('button'))playCue('menu');});
  window.addEventListener('keydown',ev=>{
    if(ev.key!=='Escape'||ev.repeat||!menuOpen()||matchLoading)return;
    ev.preventDefault();ev.stopImmediatePropagation();back();
  },true);
  const full=$('fullscreen');
  const label=on=>{full.textContent=on?'Exit fullscreen':'Enter fullscreen';};
  if(desktopShell){
    // The desktop app makes the window itself fullscreen (as F11 does), so Esc stays a game key.
    full.hidden=false;
    const sync=()=>shellCall('status').then(s=>{if(s)label(s.fullscreen);});
    window.addEventListener('resize',sync);sync();
    full.sync=sync;                                     // also asked each time Settings opens (F11 may not resize the page)
    full.onclick=async()=>{const s=await shellCall('fullscreen');if(s)label(s.fullscreen);else $('saveStatus').textContent='Fullscreen is unavailable in this window.';};
  }else{
    full.hidden=!document.fullscreenEnabled;
    document.addEventListener('fullscreenchange',()=>{
      label(!!document.fullscreenElement);
      // In page fullscreen the browser keeps Esc for itself; the game needs it (cancel, clear selection, menu).
      try{
        if(document.fullscreenElement)navigator.keyboard?.lock?.(['Escape'])?.catch?.(()=>{});
        else navigator.keyboard?.unlock?.();
      }catch{}
    });
    full.onclick=async()=>{
      firstPlay=false;
      try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}
      catch{$('saveStatus').textContent='Fullscreen is unavailable in this window.';}
    };
  }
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
    $('saveStatus').textContent=saveSettings()?'Saved on this device':'Applies to this session only';
  }
  for(const key in defaults){
    const input=$(key);
    input.oninput=()=>{
      settings[key]=input.type==='checkbox'?input.checked:typeof defaults[key]==='number'?Number(input.value):input.value;
      if(key==='sharpness'){
        input.nextElementSibling.value=Math.round(settings.sharpness*100)+'%';
        renderDirty=true;
        $('saveStatus').textContent=saveSettings()?'Saved on this device':'Applies to this session only';
        return;
      }
      persist();
    };
  }
  $('volume').onchange=()=>playCue('menu');
  $('restore').onclick=()=>{Object.assign(settings,defaults);persist();};
  systemMotion.addEventListener?.('change',applySettings);
  reflect();menuPage('home');startAudio();
}

