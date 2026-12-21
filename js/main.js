'use strict';
/* Boot, menu, match loading screen and the main loop. */

const STEP = 1 / 30;
let acc = 0, last = 0, endShown = false;
let matchMap = 'medium';                          // size key of the map being played
let matchLoading = false;                         // true while the loading screen covers a starting match, 'fade' while it clears

// Shown one per match on the loading screen (and swapped if loading takes long).
const TIPS = [
  'Stations within 360 of each other link up. Linked stations build ships 10% faster.',
  'Only labs generate research points. Link your first lab to another station for 2.5 RP/s.',
  'Click the Iridium counter to find a vein. Heavy ships cost 8 iridium, supreme units 32.',
  'Double-click a ship to select every ship of that type on screen.',
  'Ctrl+1 to 9 saves a control group. Press the number twice to jump to it.',
  'Space jumps back to your main base. Tab opens the tech tree and pauses the match.',
  'A sun collector gives 1 crystal per second forever. Each sun has room for four.',
  'Ships inside a dust cloud take 30% less damage.',
  'Warning chips at the top announce space events. Click one to see where it will hit.',
  'Wrecks left by destroyed ships can be salvaged for ore.',
  'A drained shield collapses and needs 20 seconds to restart. Pull back or protect it.',
  'Press A, then click, to attack-move: the fleet fights everything on its way.',
  'Hold Shift while placing a station to place another one straight away.',
  'Press F4 to follow a selected ship. Press Esc to restore your view.',
  'Use F2 Orders to aim a shield sector, recall fighters or refit a capital ship.',
  'Open Fleet systems in Research to improve shield recovery, fighters and damage control.',
  'Press F3 to show the frame rate. Graphics quality is under Settings.',
];
let tipIndex = Math.floor(Math.random() * TIPS.length);

// What the skirmish setup page currently asks for.
function matchOptions() {
  const map = document.querySelector('input[name=map]:checked').value;
  const gen = {}; for (const k in MAP_OPTIONS) gen[k] = $('opt_' + k).value;
  const seedText = $('seed').value.trim();
  let seed = 0;                                   // blank = new random map; text is hashed so any word works
  if (/^\d+$/.test(seedText)) seed = +seedText % 2147483647;
  else for (const ch of seedText) seed = (seed * 31 + ch.charCodeAt(0)) % 2147483647;
  return { map, ai: +$('aiCount').value, difficulty: $('difficulty').value, gen, seed, faction: $('faction').value, aiFaction: $('aiFaction').value };
}
// Builds the match and puts the camera on the player's base. Nothing is shown yet.
function beginMatch(o) {
  closeResearch();
  newGame(o);
  resetRender();
  UI.sel = []; UI.mode = null; UI.groups = {}; UI.cardSig = '?'; UI.paused = false; UI.keys = {}; UI.drag = null; endShown = false;
  cam.zoom = 1;
  const p = G.players[G.human]; centerCam(p.start.x, p.start.y);
  matchMap = o.map;
}
// Swaps the menu for the match HUD.
function enterMatch() {
  const p = G.players[G.human];
  $('menu').style.display = 'none'; $('end').style.display = 'none'; $('paused').style.display = 'none';
  $('hud').style.display = 'block'; $('hud').inert = false; syncMusic();
  say('You command ' + FACTIONS[p.faction].name + '. ' + MAP_SIZES[matchMap].label + ' sector, ' + (G.players.length - 1) + ' rival fleet(s) · map seed ' + G.seed);
  $('seedLabel').textContent = 'Seed ' + G.seed;
  acc = 0; last = performance.now();
}
// Starts a match at once, with no loading screen and no waiting: for tests and scripts.
// (The Launch button uses startGame, which does the same work in stages behind the loading screen and returns a promise.)
function startGameNow(options) {
  beginMatch(options || matchOptions());
  tuneQualityForMatch();
  enterMatch();
}
const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
// Starts a match behind the loading screen. The work is done in stages between animation frames, so the bar
// moves and the window never looks frozen; the simulation and all input wait until the screen has cleared.
async function startGame(options) {
  if (matchLoading) return;
  const o = options && options.map ? options : matchOptions();
  const bay = $('matchBay'), shown = performance.now();
  const stage = (p, text) => {
    bay.querySelector('.track i').style.width = p + '%';
    bay.querySelector('[role=status] b').textContent = p + '%';
    bay.querySelector('[role=status] span').textContent = text;
  };
  const names = () => {
    const f = G ? G.players[G.human].faction : o.faction, rivals = G ? G.players.length - 1 : Math.min(o.ai, MAP_SIZES[o.map].maxAI);
    bay.querySelector('h1').textContent = FACTIONS[f] ? FACTIONS[f].name : 'Random faction';
    bay.dataset.faction = FACTIONS[f] ? f : 'random';
    bay.querySelector('strong').textContent = MAP_SIZES[o.map].label + ' sector · ' + rivals + (rivals > 1 ? ' rival fleets' : ' rival fleet');
  };
  const tip = () => { bay.querySelector('.tip span').textContent = TIPS[tipIndex++ % TIPS.length]; };
  matchLoading = true;
  UI.keys = {}; UI.drag = null; UI.mmDrag = false;
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  G = null;                                       // the old match (if any) stops being drawn behind the screen
  names(); tip(); stage(0, 'Charting the sector');
  bay.classList.remove('out'); bay.hidden = false;
  const tips = setInterval(tip, 5000);
  try {
    await nextFrame(); await nextFrame();         // let the screen paint before any work starts
    stage(5,'Loading fleet models and effects');
    await fleetReady;
    stage(10, 'Generating the map');
    await nextFrame();
    if(!warmGroup)await warmScene();
    if(contextLost)throw new Error('Graphics context unavailable');
    $('start').textContent='Launch';
    beginMatch(o);
    names(); enterMatch(); $('hud').inert = true;
    stage(35, 'Building fleets and stations');
    await nextFrame();
    // One hidden frame of the whole map with everything revealed: every model in this match is built and
    // sent to the graphics card now, not when it first comes on screen.
    const view = { x: cam.x, y: cam.y, zoom: cam.zoom, reveal: G.revealAll };
    G.revealAll = true; cam.zoom = 0.2; cam.x = G.size / 2; cam.y = G.size / 2; clampCam();
    try { drawScene(); } finally { G.revealAll = view.reveal; cam.x = view.x; cam.y = view.y; cam.zoom = view.zoom; clampCam(); }
    stage(52, 'Preparing battle effects');
    await nextFrame();
    tuneQualityForMatch();                        // applies the graphics preset; compiles shaders if it changed
    await nextFrame();
    await warmCloseViews(stage);
    stage(75,'Uploading weapons, shields and debris');
    await nextFrame();
    compileWarm(true);invalidateHistory();
    stage(85, 'Lighting the first frame');
    render(); renderMinimap(); updateHUD();
    await gpuIdle(6000);
    stage(100, 'Ready');
    await nextFrame();
    const left = 900 - (performance.now() - shown);
    if (left > 0) await wait(left);               // long enough to be read, never a flicker
    render();
    matchLoading = 'fade'; bay.classList.add('out');
    await wait(reducedMotion.matches ? 60 : 420);
  } catch (err) {
    console.error('Match preparation failed',err);
    showMenu();menuPage('match');
    $('start').textContent='Loading failed · Retry launch';
  } finally {
    clearInterval(tips);
    bay.hidden = true; bay.classList.remove('out');
    matchLoading = false;
    if (G) { $('hud').inert = false; acc = 0; last = performance.now(); UI.keys = {}; }
  }
}
function showMenu() { closeResearch(); $('hud').inert=false; $('paused').style.display='none'; G = null; $('menu').style.display = 'flex'; menuPage('home'); $('end').style.display = 'none'; $('hud').style.display = 'none'; }

function syncAiOptions() {
  const map = document.querySelector('input[name=map]:checked').value, max = MAP_SIZES[map].maxAI, sel = $('aiCount');
  const cur = Math.min(+sel.value || 1, max);
  sel.innerHTML = '';
  for (let i = 1; i <= max; i++) sel.add(new Option(i + (i > 1 ? ' opponents' : ' opponent'), i));
  sel.value = cur;
}

// Frame pacing: when the picture was last drawn, the display's own frame interval (measured while a menu is open),
// and the numbers behind the optional frame-rate readout.
const pace = { drawn: 0, refresh: 1000 / 60, mapAt: 0, hudAt: 0, frames: 0, work: 0, since: 0 };
function loop(now) {
  requestAnimationFrame(loop);
  const raw = now - last, dt = Math.min(0.1, raw / 1000 || 0); last = now;
  if (!G || menuOpen() || researchOpen() || matchLoading || contextLost) {
    if (!document.hidden && raw > 3 && raw < 40) pace.refresh += (raw - pace.refresh) * 0.05;
    if (G && matchLoading === 'fade') renderFrame(now);       // the first frame of the match shows through the fading screen
    pace.drawn = now; pace.since = now; pace.frames = 0; pace.work = 0;
    return;
  }
  const began = performance.now();
  updateCamera(dt);
  if (!UI.paused) { acc += dt; let n = 0; while (acc >= STEP && n++ < 4) { stepGame(STEP); acc -= STEP; } if (acc > STEP) acc = 0; }
  if (G.over && !endShown) {
    endShown = true;
    $('endTitle').textContent = G.over.win ? 'Victory' : 'Defeat';
    $('endTitle').className = G.over.win ? 'win' : 'lose';
    $('endText').textContent = G.over.win ? 'Every rival fleet has been destroyed. The sector is yours.' : 'Your last station has fallen.';
    $('end').style.display = 'flex';
    UI.mode = null; UI.drag = null; UI.keys = {};
  }
  // Nothing is drawn while the window is hidden (the match itself goes on). A window in the background draws
  // 30 times a second; otherwise the optional limit from Settings applies. The simulation above is not affected.
  if (document.hidden) { pace.drawn = now; return; }
  const cap = document.hasFocus() ? settings.fpsCap : 30, gap = cap ? 1000 / cap : 0, since = now - pace.drawn;
  if (gap && since < gap - 3) return;
  pace.drawn = gap && since < gap * 2 ? pace.drawn + gap : now;
  renderFrame(now);
  if (now - pace.mapAt >= 100) { pace.mapAt = now; renderMinimap(); }
  if (now - pace.hudAt >= 30) { pace.hudAt = now; updateHUD(); }
  if (document.hasFocus()) tuneQuality(since / 1000, Math.max(pace.refresh, gap) / 1000);
  pace.frames++; pace.work += performance.now() - began;
  if (now - pace.since >= 500) {
    if (settings.showFps) {
      $('fps').textContent = Math.round(pace.frames * 1000 / (now - pace.since));
      $('fpsMs').textContent = (pace.work / Math.max(1, pace.frames)).toFixed(1) + ' ms' + (pipeW ? ' · ' + pipeH + 'p' : '');
    }
    pace.since = now; pace.frames = 0; pace.work = 0;
  }
}

window.addEventListener('load', () => {
  initRender(); initUI();
  document.querySelectorAll('input[name=map]').forEach(r => r.addEventListener('change', syncAiOptions));
  syncAiOptions();
  for (const id of ['faction', 'aiFaction']) {
    const sel = $(id);
    if (id === 'aiFaction') sel.add(new Option('Random', 'random'));
    for (const f in FACTIONS) sel.add(new Option(FACTIONS[f].name, f));
    if (id === 'faction') sel.add(new Option('Random', 'random'));
  }
  const showFaction = () => { const F = FACTIONS[$('faction').value]; $('factionDesc').textContent = F ? F.desc : 'A faction is picked for you at launch.'; };
  $('faction').addEventListener('change', showFaction); showFaction();
  const box = $('mapOptions');
  for (const k in MAP_OPTIONS) {
    const o = MAP_OPTIONS[k], lab = document.createElement('label'), sel = document.createElement('select');
    lab.className = 'field'; lab.textContent = o.label; sel.id = 'opt_' + k;
    for (const c in o.choices) sel.add(new Option(o.choices[c], c));
    sel.value = o.def; lab.appendChild(sel); box.appendChild(lab);
  }
  $('randomize').addEventListener('click', () => {
    for (const k in MAP_OPTIONS) { if (k === 'startRes' || k === 'events') continue; const ks = Object.keys(MAP_OPTIONS[k].choices); $('opt_' + k).value = ks[Math.floor(Math.random() * ks.length)]; }
    $('seed').value = '';
  });
  // The match loading screen: the same look as the launch splash, centred, with the faction, the map and a tip.
  const bay = document.createElement('div');
  bay.id = 'matchBay'; bay.hidden = true; bay.setAttribute('aria-live', 'polite');
  bay.innerHTML = `<section><span class="brief">Skirmish</span><h1></h1><strong></strong>
    <div class="track"><i></i></div><div role="status"><span></span><b>0%</b></div>
    <p class="tip"><b>Tip</b><span></span></p></section>`;
  document.body.append(bay);
  // Optional frame-rate readout beside the clock (Settings, or F3).
  const fps = document.createElement('span');
  fps.className = 'res'; fps.id = 'fpsBox'; fps.hidden = !settings.showFps;
  fps.title = 'Frames per second · time the game spends on one frame · height the 3D scene is drawn at';
  fps.innerHTML = '<b id="fps">–</b> fps <small id="fpsMs"></small>';
  $('quit').before(fps);
  window.addEventListener('keydown', ev => { if (ev.key === 'F3') { ev.preventDefault(); if (!ev.repeat) toggleFps(); } });
  $('start').addEventListener('click', () => startGame());
  $('toMenu').addEventListener('click', showMenu);
  $('quit').addEventListener('click', pauseMenu);
  initFrontMenu();
  $('keepWatching').addEventListener('click', () => { $('end').style.display = 'none'; });
  requestAnimationFrame(loop);
});
