'use strict';
/* Boot, menu and the main loop. */

const STEP = 1 / 30;
let acc = 0, last = 0, frame = 0, endShown = false;

function startGame() {
  const map = document.querySelector('input[name=map]:checked').value;
  newGame({ map, ai: +$('aiCount').value, difficulty: $('difficulty').value });
  UI.sel = []; UI.mode = null; UI.groups = {}; UI.cardSig = '?'; UI.paused = false; endShown = false;
  cam.zoom = 1;
  const p = G.players[G.human]; centerCam(p.start.x, p.start.y);
  $('menu').style.display = 'none'; $('end').style.display = 'none'; $('paused').style.display = 'none';
  $('hud').style.display = 'block';
  say('Mission start: ' + MAP_SIZES[map].label + ' sector, ' + (G.players.length - 1) + ' rival fleet(s)');
}
function showMenu() { G = null; $('menu').style.display = 'flex'; $('end').style.display = 'none'; $('hud').style.display = 'none'; }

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
  if (!G) return;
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
  $('start').addEventListener('click', startGame);
  $('toMenu').addEventListener('click', showMenu);
  $('quit').addEventListener('click', showMenu);
  $('keepWatching').addEventListener('click', () => { $('end').style.display = 'none'; });
  requestAnimationFrame(loop);
});
