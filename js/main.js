'use strict';
/* Boot, menu and the main loop. */

const STEP = 1 / 30;
let acc = 0, last = 0, frame = 0, endShown = false;

function startGame() {
  closeResearch();
  const map = document.querySelector('input[name=map]:checked').value;
  const gen = {}; for (const k in MAP_OPTIONS) gen[k] = $('opt_' + k).value;
  const seedText = $('seed').value.trim();
  let seed = 0;                                   // blank = new random map; text is hashed so any word works
  if (/^\d+$/.test(seedText)) seed = +seedText % 2147483647;
  else for (const ch of seedText) seed = (seed * 31 + ch.charCodeAt(0)) % 2147483647;
  newGame({ map, ai: +$('aiCount').value, difficulty: $('difficulty').value, gen, seed, faction: $('faction').value, aiFaction: $('aiFaction').value });
  resetRender();
  UI.sel = []; UI.mode = null; UI.groups = {}; UI.cardSig = '?'; UI.paused = false; endShown = false;
  cam.zoom = 1;
  const p = G.players[G.human]; centerCam(p.start.x, p.start.y);
  $('menu').style.display = 'none'; $('end').style.display = 'none'; $('paused').style.display = 'none';
  $('hud').style.display = 'block';syncMusic();
  say('You command ' + FACTIONS[p.faction].name + '. ' + MAP_SIZES[map].label + ' sector, ' + (G.players.length - 1) + ' rival fleet(s) · map seed ' + G.seed);
  $('seedLabel').textContent = 'Seed ' + G.seed;
}
function showMenu() { closeResearch(); $('hud').inert=false; $('paused').style.display='none'; G = null; $('menu').style.display = 'flex'; menuPage('home'); $('end').style.display = 'none'; $('hud').style.display = 'none'; }

function syncAiOptions() {
  const map = document.querySelector('input[name=map]:checked').value, max = MAP_SIZES[map].maxAI, sel = $('aiCount');
  const cur = Math.min(+sel.value || 1, max);
  sel.innerHTML = '';
  for (let i = 1; i <= max; i++) sel.add(new Option(i + (i > 1 ? ' opponents' : ' opponent'), i));
  sel.value = cur;
}

function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now;
  if (!G || menuOpen() || researchOpen()) return;
  updateCamera(dt);
  if (!UI.paused) { acc += dt; let n = 0; while (acc >= STEP && n++ < 4) { stepGame(STEP); acc -= STEP; } if (acc > STEP) acc = 0; }
  render();
  if (frame++ % 3 === 0) renderMinimap();
  updateHUD();
  if (G.over && !endShown) {
    endShown = true;
    $('endTitle').textContent = G.over.win ? 'Victory' : 'Defeat';
    $('endTitle').className = G.over.win ? 'win' : 'lose';
    $('endText').textContent = G.over.win ? 'Every rival fleet has been destroyed. The sector is yours.' : 'Your last station has fallen.';
    $('end').style.display = 'flex';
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
  $('start').addEventListener('click', startGame);
  $('toMenu').addEventListener('click', showMenu);
  $('quit').addEventListener('click', pauseMenu);
  initFrontMenu();
  $('keepWatching').addEventListener('click', () => { $('end').style.display = 'none'; });
  requestAnimationFrame(loop);
});
