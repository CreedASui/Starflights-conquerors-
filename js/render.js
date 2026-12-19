'use strict';
/* ------------------------------------------------------------------
   Rendering. All ship / station "models" are simple code-drawn
   placeholders in MODELS below - one function per type, drawn facing
   +x at the origin. Replace them with art through SPRITES (config.js)
   or by editing the functions. Visual effects are in drawFx().
------------------------------------------------------------------- */

const cam = { x: 0, y: 0, zoom: 1 };
let cv, ctx, mmCv, mmCtx, fogCv, fogCtx, fogImg, starLayers = [], VW = 0, VH = 0, DPR = 1;
const spriteImgs = {};

function initRender() {
  cv = document.getElementById('game'); ctx = cv.getContext('2d');
  mmCv = document.getElementById('minimap'); mmCtx = mmCv.getContext('2d');
  fogCv = document.createElement('canvas'); fogCtx = fogCv.getContext('2d');
  for (const k in SPRITES) { const im = new Image(); im.src = SPRITES[k]; im.onload = () => { spriteImgs[k] = im; }; }
  const R = makeRng(7);
  [[70, 1, 0.5], [45, 1.5, 0.75], [20, 2.2, 1]].forEach(([n, sz, al]) => {
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const x = c.getContext('2d');
    for (let i = 0; i < n; i++) {
      x.fillStyle = `rgba(${200 + R() * 55 | 0},${200 + R() * 55 | 0},255,${al * (0.4 + R() * 0.6)})`;
      x.fillRect(R() * 512, R() * 512, sz, sz);
    }
    starLayers.push(c);
  });
  resize(); window.addEventListener('resize', resize);
}
function resize() {
  DPR = window.devicePixelRatio || 1; VW = window.innerWidth; VH = window.innerHeight;
  cv.width = VW * DPR; cv.height = VH * DPR;
}
function clampCam() {
  const m = 300, vw = VW / cam.zoom, vh = VH / cam.zoom;
  cam.x = vw > G.size + m * 2 ? (G.size - vw) / 2 : clamp(cam.x, -m, G.size + m - vw);
  cam.y = vh > G.size + m * 2 ? (G.size - vh) / 2 : clamp(cam.y, -m, G.size + m - vh);
}
function centerCam(x, y) { cam.x = x - VW / cam.zoom / 2; cam.y = y - (VH - 190) / cam.zoom / 2; clampCam(); }

/* ---------------- placeholder models ---------------- */

const HULL = '#2b3442', HULL2 = '#465264', DARK = '#161b24';
function poly(c, pts) { c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); }
function disc(c, x, y, r) { c.beginPath(); c.arc(x, y, r, 0, 6.2832); }

const MODELS = {
  miner(c, e, col) {
    c.fillStyle = HULL2; poly(c, [8, -3, 12, -7, 12, -3]); c.fill(); poly(c, [8, 3, 12, 7, 12, 3]); c.fill();
    c.fillStyle = HULL; c.strokeStyle = col; c.lineWidth = 1.5;
    poly(c, [9, -4, 9, 4, -4, 8, -10, 4, -10, -4, -4, -8]); c.fill(); c.stroke();
    c.fillStyle = e.carry ? ASTEROIDS[e.carryType].color : DARK; c.fillRect(-7, -3.5, 7, 7);
    c.fillStyle = col; c.fillRect(2, -2, 4, 4);
  },
  fighter(c, e, col) {
    c.fillStyle = HULL; c.strokeStyle = col; c.lineWidth = 1.5;
    poly(c, [12, 0, -8, -9, -4, 0, -8, 9]); c.fill(); c.stroke();
    c.fillStyle = col; poly(c, [5, 0, -2, -3, -2, 3]); c.fill();
  },
  frigate(c, e, col) {
    c.fillStyle = HULL2; poly(c, [-2, -6, -12, -15, -14, -6]); c.fill(); poly(c, [-2, 6, -12, 15, -14, 6]); c.fill();
    c.fillStyle = HULL; c.strokeStyle = col; c.lineWidth = 2;
    poly(c, [17, 0, 8, -6, -14, -7, -16, 0, -14, 7, 8, 6]); c.fill(); c.stroke();
    c.fillStyle = col; c.fillRect(-9, -2.5, 14, 5);
  },
  cruiser(c, e, col) {
    c.fillStyle = HULL2; c.fillRect(-22, -17, 16, 7); c.fillRect(-22, 10, 16, 7);
    c.fillStyle = HULL; c.strokeStyle = col; c.lineWidth = 2.5;
    poly(c, [27, 0, 14, -10, -8, -14, -24, -9, -24, 9, -8, 14, 14, 10]); c.fill(); c.stroke();
    c.fillStyle = HULL2; c.fillRect(-12, -7, 20, 14);
    c.fillStyle = col; c.fillRect(-16, -3, 22, 6); disc(c, 14, 0, 3.5); c.fill();
  },
  command(c, e, col) {
    const r = e.r, t = G.time * 0.25;
    c.strokeStyle = HULL2; c.lineWidth = 9; disc(c, 0, 0, r - 6); c.stroke();
    c.strokeStyle = col; c.lineWidth = 2; disc(c, 0, 0, r - 1); c.stroke();
    c.strokeStyle = HULL2; c.lineWidth = 5;
    for (let i = 0; i < 4; i++) { const a = t + i * 1.5708; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(a) * (r - 8), Math.sin(a) * (r - 8)); c.stroke(); }
    c.fillStyle = HULL; c.strokeStyle = col; c.lineWidth = 2; disc(c, 0, 0, r * 0.42); c.fill(); c.stroke();
    c.fillStyle = col; disc(c, 0, 0, r * 0.18); c.fill();
  },
  reactor(c, e, col) {
    const r = e.r, pulse = 0.5 + 0.5 * Math.sin(G.time * 3 + e.id);
    c.fillStyle = HULL; c.strokeStyle = col; c.lineWidth = 2;
    poly(c, [r, 0, r * 0.5, r * 0.87, -r * 0.5, r * 0.87, -r, 0, -r * 0.5, -r * 0.87, r * 0.5, -r * 0.87]); c.fill(); c.stroke();
    c.fillStyle = `rgba(120,255,220,${0.35 + pulse * 0.5})`; disc(c, 0, 0, r * 0.45); c.fill();
    c.fillStyle = '#eaffff'; disc(c, 0, 0, r * 0.18); c.fill();
  },
  refinery(c, e, col) {
    const r = e.r;
    c.fillStyle = HULL; c.strokeStyle = col; c.lineWidth = 2;
    c.beginPath(); c.rect(-r * 0.8, -r * 0.8, r * 1.6, r * 1.6); c.fill(); c.stroke();
    c.fillStyle = HULL2; disc(c, -r * 0.35, -r * 0.35, r * 0.3); c.fill(); disc(c, r * 0.35, -r * 0.35, r * 0.3); c.fill();
    c.fillStyle = ASTEROIDS.ore.color; c.fillRect(-r * 0.6, r * 0.2, r * 1.2, r * 0.4);
  },
  shipyard(c, e, col) {
    const r = e.r;
    c.fillStyle = HULL; c.strokeStyle = col; c.lineWidth = 2;
    poly(c, [-r, -r * 0.85, r, -r * 0.85, r, -r * 0.45, -r * 0.4, -r * 0.45, -r * 0.4, r * 0.45, r, r * 0.45, r, r * 0.85, -r, r * 0.85]);
    c.fill(); c.stroke();
    c.fillStyle = HULL2; c.fillRect(-r * 0.85, -r * 0.3, r * 0.3, r * 0.6);
    c.fillStyle = col; for (let i = 0; i < 3; i++) { c.fillRect(-r * 0.2 + i * r * 0.4, -r * 0.72, r * 0.15, r * 0.12); c.fillRect(-r * 0.2 + i * r * 0.4, r * 0.6, r * 0.15, r * 0.12); }
  },
  lab(c, e, col) {
    const r = e.r;
    c.fillStyle = HULL; c.strokeStyle = col; c.lineWidth = 2; disc(c, 0, 0, r * 0.9); c.fill(); c.stroke();
    c.strokeStyle = HULL2; c.lineWidth = 4; disc(c, 0, 0, r * 0.6); c.stroke();
    c.save(); c.rotate(G.time * 0.6);
    c.strokeStyle = col; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, r * 0.6, -0.7, 0.7); c.stroke();
    c.restore();
    c.fillStyle = '#c9a6ff'; disc(c, 0, 0, r * 0.22); c.fill();
  },
  turret(c, e, col) {
    const r = e.r;
    c.save(); c.rotate(-e.angle);          // the base does not rotate, only the barrel
    c.fillStyle = HULL; c.strokeStyle = col; c.lineWidth = 2;
    poly(c, [r, 0, 0, r, -r, 0, 0, -r]); c.fill(); c.stroke();
    c.restore();
    c.fillStyle = HULL2; c.fillRect(0, -3, r + 4, 6);
    c.fillStyle = col; disc(c, 0, 0, r * 0.45); c.fill();
  },
  ore(c, e) { rock(c, e, '#6f6254', '#8d7b68', '#b59a7a'); },
  crystal(c, e) {
    rock(c, e, '#2c4a5e', '#3d6c84', null);
    c.fillStyle = '#52d9ff'; c.strokeStyle = '#c8f6ff'; c.lineWidth = 1;
    const r = e.r;
    for (let i = 0; i < 3; i++) {
      const a = i * 2.1 + 0.4, x = Math.cos(a) * r * 0.3, y = Math.sin(a) * r * 0.3, s = r * (0.34 + e.shape[i] * 0.12);
      poly(c, [x, y - s, x + s * 0.45, y, x, y + s, x - s * 0.45, y]); c.fill(); c.stroke();
    }
  },
};
function rock(c, e, fill, edge, speck) {
  const r = e.r * (0.6 + 0.4 * e.amount / e.maxAmount), n = e.shape.length;
  c.beginPath();
  for (let i = 0; i < n; i++) { const a = i / n * 6.2832, rr = r * e.shape[i] * 1.1; i ? c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : c.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
  c.closePath(); c.fillStyle = fill; c.fill(); c.strokeStyle = edge; c.lineWidth = 2; c.stroke();
  if (speck) { c.fillStyle = speck; for (let i = 0; i < 4; i++) c.fillRect(Math.cos(i * 1.7) * r * 0.45 - 2, Math.sin(i * 1.7) * r * 0.45 - 2, 4, 4); }
}

function drawEntity(e) {
  const col = e.owner >= 0 ? G.players[e.owner].color : '#999';
  ctx.save();
  ctx.translate(e.x, e.y);
  if (e.kind === 'building' && !e.built) ctx.globalAlpha = 0.35 + 0.5 * e.progress;
  ctx.rotate(e.kind === 'building' && e.type !== 'turret' ? 0 : e.angle);
  if (e.kind === 'unit' && e.moving) {                 // engine glow
    ctx.fillStyle = 'rgba(140,210,255,0.8)';
    poly(ctx, [-e.r * 0.9, -e.r * 0.3, -e.r * (1.5 + 0.3 * Math.sin(G.time * 40 + e.id)), 0, -e.r * 0.9, e.r * 0.3]); ctx.fill();
  }
  const im = spriteImgs[e.type];
  if (im) { const s = e.r * 2.4; ctx.drawImage(im, -s / 2, -s / 2, s, s); }
  else MODELS[e.type](ctx, e, col);
  ctx.restore();
}

function drawBars(e, selected) {
  if (e.kind === 'asteroid') return;
  const w = Math.max(24, e.r * 2), x = e.x - w / 2;
  let y = e.y - e.r - 12;
  if (selected || e.hp < e.maxHp) {
    const f = clamp(e.hp / e.maxHp, 0, 1);
    ctx.fillStyle = '#000a'; ctx.fillRect(x - 1, y - 1, w + 2, 6);
    ctx.fillStyle = f > 0.6 ? '#4be06a' : f > 0.3 ? '#f2c53d' : '#ff4a3d'; ctx.fillRect(x, y, w * f, 4);
    y -= 7;
  }
  if (e.owner !== G.human && !G.revealAll) return;
  let prog = -1;
  if (e.kind === 'building' && !e.built) prog = e.progress;
  else if (e.kind === 'building' && e.queue.length) prog = e.prodT / UNITS[e.queue[0]].buildTime;
  if (prog >= 0) {
    ctx.fillStyle = '#000a'; ctx.fillRect(x - 1, y - 1, w + 2, 6);
    ctx.fillStyle = '#7fd4ff'; ctx.fillRect(x, y, w * prog, 4);
  }
}

/* ---------------- effects: swap these for real FX later ---------------- */

function drawFx(f) {
  const k = f.t / f.life;
  switch (f.type) {
    case 'laser':
      ctx.strokeStyle = f.color; ctx.globalAlpha = 1 - k; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.x2, f.y2); ctx.stroke();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke();
      break;
    case 'hit':
      ctx.fillStyle = '#ffe9a8'; ctx.globalAlpha = 1 - k; disc(ctx, f.x, f.y, 2 + k * 5); ctx.fill();
      break;
    case 'spark':
      ctx.fillStyle = f.color; ctx.globalAlpha = 1 - k; ctx.fillRect(f.x - 2, f.y - 2 - k * 10, 3, 3);
      break;
    case 'explosion':
      ctx.globalAlpha = 1 - k;
      ctx.fillStyle = '#ff9a3d'; disc(ctx, f.x, f.y, f.size * (0.4 + k * 1.3)); ctx.fill();
      ctx.fillStyle = '#fff3c4'; disc(ctx, f.x, f.y, f.size * (0.2 + k * 0.6)); ctx.fill();
      ctx.strokeStyle = '#ffd27a'; ctx.lineWidth = 2; disc(ctx, f.x, f.y, f.size * (0.6 + k * 2.2)); ctx.stroke();
      break;
    case 'ring':
      ctx.strokeStyle = f.color; ctx.globalAlpha = 1 - k; ctx.lineWidth = 2;
      disc(ctx, f.x, f.y, f.size * (f.shrink ? 1 - k * 0.8 : 0.3 + k)); ctx.stroke();
      break;
  }
  ctx.globalAlpha = 1;
}
function drawShot(s) {
  ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.angle || 0);
  if (s.kind === 'plasma') { ctx.fillStyle = '#b9f'; disc(ctx, 0, 0, 5); ctx.fill(); ctx.fillStyle = '#fff'; disc(ctx, 0, 0, 2.5); ctx.fill(); }
  else { ctx.fillStyle = '#ffb347'; ctx.fillRect(-10, -1, 6, 2); ctx.fillStyle = '#eee'; ctx.fillRect(-4, -1.5, 8, 3); }
  ctx.restore();
}

/* ---------------- frame ---------------- */

function render() {
  const z = cam.zoom;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = '#05070d'; ctx.fillRect(0, 0, VW, VH);
  starLayers.forEach((layer, i) => {                    // parallax stars
    const f = 0.08 + i * 0.12, ox = -((cam.x * f * z) % 512 + 512) % 512, oy = -((cam.y * f * z) % 512 + 512) % 512;
    for (let x = ox; x < VW; x += 512) for (let y = oy; y < VH; y += 512) ctx.drawImage(layer, x, y);
  });
  ctx.setTransform(DPR * z, 0, 0, DPR * z, -cam.x * z * DPR, -cam.y * z * DPR);
  const vx0 = cam.x - 80, vy0 = cam.y - 80, vx1 = cam.x + VW / z + 80, vy1 = cam.y + VH / z + 80;
  const onScreen = (x, y, r) => x + r > vx0 && x - r < vx1 && y + r > vy0 && y - r < vy1;

  for (const n of G.nebulae) {
    if (!onScreen(n.x, n.y, n.r)) continue;
    const g = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, n.r);
    g.addColorStop(0, `hsla(${n.hue},70%,45%,0.16)`); g.addColorStop(1, `hsla(${n.hue},70%,45%,0)`);
    ctx.fillStyle = g; ctx.fillRect(n.x - n.r, n.y - n.r, n.r * 2, n.r * 2);
  }
  ctx.strokeStyle = '#2b5a8a'; ctx.lineWidth = 3; ctx.setLineDash([16, 10]); ctx.strokeRect(0, 0, G.size, G.size); ctx.setLineDash([]);

  const selSet = new Set(UI.sel.map(e => e.id));
  const vis = G.ents.filter(e => onScreen(e.x, e.y, e.r) && isVisible(e));
  // selection rings + rally lines go under everything
  for (const e of vis) {
    if (!selSet.has(e.id)) continue;
    ctx.strokeStyle = e.owner === G.human ? '#5dff8a' : e.owner < 0 ? '#ffe27a' : '#ff5a4a'; ctx.lineWidth = 1.5 / z + 0.5;
    disc(ctx, e.x, e.y, e.r + 5); ctx.stroke();
    if (e.owner === G.human && e.kind === 'building' && e.rally) {
      ctx.setLineDash([6, 6]); ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(e.rally.x, e.rally.y); ctx.stroke(); ctx.setLineDash([]);
      disc(ctx, e.rally.x, e.rally.y, 5); ctx.stroke();
    }
    if (e.owner === G.human && e.kind === 'unit' && e.order && e.order.type === 'build') {
      ctx.globalAlpha = 0.4; disc(ctx, e.order.x, e.order.y, BUILDINGS[e.order.btype].radius); ctx.stroke(); ctx.globalAlpha = 1;
    }
  }
  for (const k of ['asteroid', 'building', 'unit']) for (const e of vis) if (e.kind === k) drawEntity(e);
  for (const s of G.shots) if (onScreen(s.x, s.y, 10) && (G.revealAll || G.fog.visible[fogIndex(s.x, s.y)])) drawShot(s);
  for (const f of G.fx) if (onScreen(f.x, f.y, 60) && (f.ui || G.revealAll || G.fog.visible[fogIndex(f.x, f.y)])) drawFx(f);
  for (const e of vis) drawBars(e, selSet.has(e.id));

  if (!G.revealAll) {                                   // fog of war, softened by upscaling a tiny canvas
    updateFogCanvas();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(fogCv, 0, 0, G.fog.w * FOG_CELL, G.fog.w * FOG_CELL);
  }

  // placement ghost
  if (UI.mode && UI.mode.type === 'place') {
    const d = BUILDINGS[UI.mode.btype], ok = canPlace(UI.mode.btype, UI.mouse.wx, UI.mouse.wy, G.human);
    ctx.fillStyle = ok ? 'rgba(90,255,140,0.25)' : 'rgba(255,80,70,0.3)'; ctx.strokeStyle = ok ? '#5dff8a' : '#ff5a4a'; ctx.lineWidth = 2;
    disc(ctx, UI.mouse.wx, UI.mouse.wy, d.radius); ctx.fill(); ctx.stroke();
    if (d.range) { ctx.globalAlpha = 0.4; ctx.setLineDash([5, 7]); disc(ctx, UI.mouse.wx, UI.mouse.wy, d.range); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; }
  }
  // drag box
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (UI.drag && UI.drag.active) {
    const d = UI.drag;
    ctx.strokeStyle = '#5dff8a'; ctx.fillStyle = 'rgba(93,255,138,0.1)'; ctx.lineWidth = 1;
    ctx.fillRect(d.sx, d.sy, UI.mouse.x - d.sx, UI.mouse.y - d.sy); ctx.strokeRect(d.sx, d.sy, UI.mouse.x - d.sx, UI.mouse.y - d.sy);
  }
}

function updateFogCanvas() {
  const f = G.fog;
  if (!f.dirty && fogImg) return;
  if (fogCv.width !== f.w || !fogImg) { fogCv.width = fogCv.height = f.w; fogImg = fogCtx.createImageData(f.w, f.w); }
  const d = fogImg.data;
  for (let i = 0; i < f.visible.length; i++) {
    d[i * 4] = 4; d[i * 4 + 1] = 6; d[i * 4 + 2] = 12;
    d[i * 4 + 3] = f.visible[i] ? 0 : f.explored[i] ? 125 : 240;
  }
  fogCtx.putImageData(fogImg, 0, 0);
  f.dirty = false;
}

function renderMinimap() {
  const S = mmCv.width, k = S / G.size, c = mmCtx;
  c.fillStyle = '#070b14'; c.fillRect(0, 0, S, S);
  for (const e of G.ents) {
    if (!isVisible(e)) continue;
    if (e.kind === 'asteroid') { c.fillStyle = e.type === 'ore' ? '#6f6254' : '#3fb6d9'; c.fillRect(e.x * k - 1, e.y * k - 1, 2, 2); continue; }
    c.fillStyle = G.players[e.owner].color;
    const s = e.kind === 'building' ? Math.max(4, e.r * k * 2) : 2.5;
    c.fillRect(e.x * k - s / 2, e.y * k - s / 2, s, s);
  }
  if (!G.revealAll) { c.imageSmoothingEnabled = false; c.drawImage(fogCv, 0, 0, S, S); }
  const p = G.players[G.human];
  if (p.alert && G.time - p.alert.time < 4 && Math.floor(G.time * 4) % 2) { c.strokeStyle = '#ff4a3d'; c.lineWidth = 2; c.strokeRect(p.alert.x * k - 6, p.alert.y * k - 6, 12, 12); }
  c.strokeStyle = '#fff'; c.lineWidth = 1; c.strokeRect(cam.x * k + 0.5, cam.y * k + 0.5, VW / cam.zoom * k, VH / cam.zoom * k);
}
