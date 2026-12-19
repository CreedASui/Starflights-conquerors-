'use strict';
/* ------------------------------------------------------------------
   Simulation: world generation, entities, orders, combat, economy.
   No drawing and no input handling in this file.
------------------------------------------------------------------- */

let G = null;

function makeRng(seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ---------------- world creation ---------------- */

function newGame(opts) {
  const ms = MAP_SIZES[opts.map];
  const seed = opts.seed || (1 + Math.floor(Math.random() * 999999));
  const R = makeRng(seed);
  const nPlayers = 1 + Math.min(opts.ai, ms.maxAI);
  const diff = DIFFICULTY[opts.difficulty] || DIFFICULTY.normal;
  const fw = Math.ceil(ms.size / FOG_CELL);
  G = {
    size: ms.size, time: 0, nextId: 1, ents: [], byId: new Map(), players: [], shots: [], fx: [],
    over: null, rand: R, grid: new Map(), messages: [], human: 0, revealAll: false, nebulae: [],
    fog: { w: fw, visible: new Uint8Array(fw * fw), explored: new Uint8Array(fw * fw), t: 0, dirty: true },
    checkT: 0,
  };
  // --- map generator settings (see MAP_OPTIONS in config.js)
  const gen = {}; for (const k in MAP_OPTIONS) gen[k] = (opts.gen && opts.gen[k] in MAP_OPTIONS[k].choices) ? opts.gen[k] : MAP_OPTIONS[k].def;
  const val = k => MAP_OPTIONS[k].v[gen[k]];
  G.gen = gen; G.seed = seed; G.rich = val('rich');
  const crystalN = n => Math.max(gen.crystal === 'scarce' ? 0 : 1, Math.round(n * val('crystal')));

  const c = ms.size / 2, rad = ms.size / 2 - 520, a0 = R() * Math.PI * 2;
  const starts = [];
  if (gen.layout === 'scattered') {
    // random spots, as far apart as the map allows
    let minD = ms.size * 1.1 / Math.sqrt(nPlayers), tries = 0;
    while (starts.length < nPlayers) {
      const x = 520 + R() * (ms.size - 1040), y = 520 + R() * (ms.size - 1040);
      if (starts.every(s => Math.hypot(s.x - x, s.y - y) >= minD)) starts.push({ x, y });
      else if (++tries % 40 === 0) minD *= 0.93;
    }
  } else {
    for (let i = 0; i < nPlayers; i++) {
      const ang = a0 + i * Math.PI * 2 / nPlayers;
      starts.push({ x: c + Math.cos(ang) * rad, y: c + Math.sin(ang) * rad });
    }
  }
  starts.forEach((st, i) => {
    const px = st.x, py = st.y, ang = Math.atan2(py - c, px - c);
    G.players.push({
      id: i, color: PLAYER_COLORS[i], name: PLAYER_NAMES[i], isAI: i > 0, alive: true,
      res: { ore: val('startRes'), crystal: 0 }, gather: i > 0 ? diff.gather : 1,
      alert: null, start: { x: px, y: py },
      ai: { t: R() * diff.think, think: diff.think, wave: diff.wave, grace: diff.grace, attacking: false, target: null },
    });
    const cmd = spawn('building', 'command', i, px, py);
    cmd.built = true; cmd.progress = 1;
    // home asteroid field: an arc behind the base (away from map centre)
    asteroidArc(px, py, ang, 290, val('home'), Math.max(1, crystalN(2)), R);
    for (let k = 0; k < 5; k++) {
      const a = ang + Math.PI + (k - 2) * 0.35;
      spawn('unit', 'miner', i, px + Math.cos(a) * 80, py + Math.sin(a) * 80);
    }
  });

  // --- neutral asteroids
  const fields = starts.map(s => ({ x: s.x, y: s.y, r: 800 }));
  if (gen.centre === 'on' && !starts.some(s => Math.hypot(s.x - c, s.y - c) < 900)) {
    fields.push({ x: c, y: c, r: 500 });
    asteroidArc(c, c, R() * 6.28, 250, 6, Math.max(2, crystalN(5)), R);
  }
  const nFields = Math.max(1, Math.round(ms.fields * val('fields')));
  const share = { clusters: [1, 0, 0], belt: [0.15, 0.85, 0], scattered: [0, 0, 1], mixed: [0.4, 0.3, 0.3] }[gen.pattern];
  const crystalChance = 0.16 * val('crystal');
  const freeSpot = (x, y) => x > 80 && y > 80 && x < ms.size - 80 && y < ms.size - 80 &&
    !starts.some(s => Math.hypot(s.x - x, s.y - y) < 460) && !G.ents.some(e => Math.hypot(e.x - x, e.y - y) < e.r + 50);
  const rock = (x, y) => { if (freeSpot(x, y)) spawn('asteroid', R() < crystalChance ? 'crystal' : 'ore', -1, x, y); };

  let tries = 0, made = 0;                                   // clusters: arcs with room for a station inside
  const nClusters = Math.round(nFields * share[0]);
  while (made < nClusters && tries++ < 600) {
    const x = 350 + R() * (ms.size - 700), y = 350 + R() * (ms.size - 700);
    if (fields.some(f => Math.hypot(f.x - x, f.y - y) < f.r + 250)) continue;
    fields.push({ x, y, r: 520 });
    asteroidArc(x, y, R() * 6.28, 250, 5 + Math.floor(R() * 3), crystalN(1 + Math.floor(R() * 2)), R);
    made++;
  }
  const nBelt = Math.round(nFields * share[1] * 7);          // belt: rings of rock around the centre
  const rings = ms.size > 6000 ? [0.4, 0.75] : [0.58];
  for (let i = 0; i < nBelt; i++) {
    const ring = rings[i % rings.length] * (ms.size / 2 - 300), a = R() * 6.28, rr = ring + (R() + R() - 1) * 190;
    rock(c + Math.cos(a) * rr, c + Math.sin(a) * rr);
  }
  const nLoose = Math.round(nFields * share[2] * 7);         // scattered: loose rocks everywhere
  for (let i = 0; i < nLoose; i++) rock(100 + R() * (ms.size - 200), 100 + R() * (ms.size - 200));

  // small drifting rocks, in every pattern
  for (let i = 0; i < ms.size / 260 * val('fields'); i++) {
    const x = 100 + R() * (ms.size - 200), y = 100 + R() * (ms.size - 200);
    if (!freeSpot(x, y)) continue;
    const a = spawn('asteroid', R() < crystalChance ? 'crystal' : 'ore', -1, x, y);
    a.amount = Math.round((200 + Math.floor(R() * 300)) * G.rich); a.maxAmount = a.amount; a.r *= 0.7;
  }
  for (let i = 0; i < ms.size / 700; i++) {
    G.nebulae.push({ x: R() * ms.size, y: R() * ms.size, r: 400 + R() * 700, hue: Math.floor(180 + R() * 160) });
  }
  // everyone's starting miners begin harvesting right away
  for (const u of G.ents.filter(e => e.kind === 'unit')) { const a = nearestAsteroid(u, 'ore', 800); if (a) cmdHarvest([u], a); }
  rebuildGrid();
  updateFog();
  return G;
}

function asteroidArc(cx, cy, facing, radius, nOre, nCrystal, R) {
  const n = nOre + nCrystal, span = Math.min(Math.PI * 1.5, n * 0.24);
  for (let k = 0; k < n; k++) {
    const a = facing - span / 2 + span * (k / Math.max(1, n - 1));
    const rr = radius + (R() - 0.5) * 50;
    // crystals sit at the two ends of the arc
    const isCrystal = k < Math.ceil(nCrystal / 2) || k >= n - Math.floor(nCrystal / 2);
    const x = clamp(cx + Math.cos(a) * rr, 60, G.size - 60), y = clamp(cy + Math.sin(a) * rr, 60, G.size - 60);
    spawn('asteroid', isCrystal ? 'crystal' : 'ore', -1, x, y);
  }
}

function spawn(kind, type, owner, x, y) {
  const def = kind === 'unit' ? UNITS[type] : kind === 'building' ? BUILDINGS[type] : ASTEROIDS[type];
  const e = {
    id: G.nextId++, kind, type, owner, x, y, def, r: def.radius, hp: def.hp || 1, maxHp: def.hp || 1,
    angle: G.rand() * 6.28, dead: false, cd: 0, lastHit: -99,
  };
  if (kind === 'unit') {
    Object.assign(e, { order: null, carry: 0, carryType: null, moving: false, acqT: G.rand() * 0.3, aim: null });
  } else if (kind === 'building') {
    Object.assign(e, { built: false, progress: 0, queue: [], prodT: 0, rally: null, acqT: 0, aim: null, angle: 0 });
  } else {
    e.amount = e.maxAmount = Math.round(def.amount * (G.rich || 1));
    e.shape = []; for (let i = 0; i < 10; i++) e.shape.push(0.75 + G.rand() * 0.35);
    e.spin = (G.rand() - 0.5) * 0.1;
  }
  G.ents.push(e); G.byId.set(e.id, e);
  return e;
}

const getEnt = id => { const e = G.byId.get(id); return e && !e.dead ? e : null; };

/* ---------------- spatial grid ---------------- */

const GRID = 160;
const gkey = (cx, cy) => (cx + 4) * 4096 + (cy + 4);
function rebuildGrid() {
  G.grid.clear();
  for (const e of G.ents) {
    if (e.dead) continue;
    const k = gkey(Math.floor(e.x / GRID), Math.floor(e.y / GRID));
    let a = G.grid.get(k); if (!a) G.grid.set(k, a = []);
    a.push(e);
  }
}
function near(x, y, r) {
  const out = [];
  const x0 = Math.floor((x - r) / GRID), x1 = Math.floor((x + r) / GRID);
  const y0 = Math.floor((y - r) / GRID), y1 = Math.floor((y + r) / GRID);
  for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
    const a = G.grid.get(gkey(cx, cy));
    if (a) for (let i = 0; i < a.length; i++) out.push(a[i]);
  }
  return out;
}

/* ---------------- economy helpers ---------------- */

function supply(pid) {
  let used = 0, cap = 0;
  for (const e of G.ents) {
    if (e.owner !== pid || e.dead) continue;
    if (e.kind === 'unit') used += e.def.supply;
    else if (e.kind === 'building') {
      if (e.built) cap += e.def.supplyGive || 0;
      for (const q of e.queue) used += UNITS[q].supply;
    }
  }
  return { used, cap: Math.min(cap, MAX_SUPPLY) };
}
function canAfford(p, cost) { return p.res.ore >= (cost.ore || 0) && p.res.crystal >= (cost.crystal || 0); }
function pay(p, cost, sign) { p.res.ore -= (cost.ore || 0) * (sign || 1); p.res.crystal -= (cost.crystal || 0) * (sign || 1); }
function hasBuilding(pid, type) { return G.ents.some(e => e.owner === pid && e.type === type && e.kind === 'building' && e.built && !e.dead); }
function say(text) { G.messages.push({ text, time: G.time }); if (G.messages.length > 5) G.messages.shift(); }

function canPlace(btype, x, y, pid) {
  const d = BUILDINGS[btype], m = d.radius + 20;
  if (x < m || y < m || x > G.size - m || y > G.size - m) return false;
  if (pid === G.human && !G.revealAll && !G.fog.explored[fogIndex(x, y)]) return false;
  for (const e of near(x, y, d.radius + 80)) {
    if (e.kind === 'unit') continue;
    if (Math.hypot(e.x - x, e.y - y) < e.r + d.radius + 10) return false;
  }
  for (const e of G.ents) {       // spots already claimed by a builder on its way
    if (e.kind === 'unit' && !e.dead && e.order && e.order.type === 'build' &&
      Math.hypot(e.order.x - x, e.order.y - y) < BUILDINGS[e.order.btype].radius + d.radius + 10) return false;
  }
  return true;
}

/* ---------------- commands (used by both the player UI and the AI) ---------------- */

function setOrder(u, o) {
  if (u.order && u.order.type === 'build') pay(G.players[u.owner], BUILDINGS[u.order.btype].cost, -1); // refund
  u.order = o; u.aim = null;
}

function formation(units, x, y) {
  const n = units.length; if (n === 1) return [{ x, y }];
  let maxR = 0; for (const u of units) maxR = Math.max(maxR, u.r);
  const sp = maxR * 2 + 10, cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols), out = [];
  for (let i = 0; i < n; i++) {
    out.push({ x: x + ((i % cols) - (cols - 1) / 2) * sp, y: y + (Math.floor(i / cols) - (rows - 1) / 2) * sp });
  }
  return out;
}
function cmdMove(units, x, y, attackMove) {
  const slots = formation(units, x, y);
  units.forEach((u, i) => {
    const s = slots[i], px = clamp(s.x, 10, G.size - 10), py = clamp(s.y, 10, G.size - 10);
    setOrder(u, { type: attackMove && u.def.dmg ? 'amove' : 'move', x: px, y: py });
  });
}
function cmdAttack(units, target) {
  for (const u of units) {
    if (u.def.dmg) setOrder(u, { type: 'attack', target: target.id });
    else setOrder(u, { type: 'move', x: target.x, y: target.y });
  }
}
function cmdHarvest(units, asteroid) {
  for (const u of units) {
    if (u.def.builder) setOrder(u, { type: 'harvest', target: asteroid.id, phase: 'go', t: 0, rtype: asteroid.type, x: asteroid.x, y: asteroid.y });
    else setOrder(u, { type: 'move', x: asteroid.x, y: asteroid.y });
  }
}
function cmdStop(units) { for (const u of units) setOrder(u, null); }

// returns an error string, or null on success
function cmdBuild(u, btype, x, y) {
  const d = BUILDINGS[btype], p = G.players[u.owner];
  if (d.requires && !hasBuilding(u.owner, d.requires)) return 'Requires ' + BUILDINGS[d.requires].name;
  if (!canPlace(btype, x, y, u.owner)) return 'Cannot build there';
  setOrder(u, null);             // refunds a previous pending build first
  if (!canAfford(p, d.cost)) return 'Not enough resources';
  pay(p, d.cost);
  u.order = { type: 'build', btype, x, y };
  return null;
}
function cmdTrain(b, utype) {
  const d = UNITS[utype], p = G.players[b.owner];
  if (!b.built) return 'Still under construction';
  if (b.queue.length >= MAX_QUEUE) return 'Queue is full';
  if (d.requires && !hasBuilding(b.owner, d.requires)) return 'Requires ' + BUILDINGS[d.requires].name;
  if (!canAfford(p, d.cost)) return 'Not enough resources';
  const s = supply(b.owner);
  if (s.used + d.supply > s.cap) return s.cap >= MAX_SUPPLY ? 'Supply limit reached' : 'Not enough supply - build Power Reactors';
  pay(p, d.cost);
  b.queue.push(utype);
  return null;
}
function cmdCancelLast(b) {
  if (!b.queue.length) return;
  const t = b.queue.pop();
  pay(G.players[b.owner], UNITS[t].cost, -1);
  if (!b.queue.length) b.prodT = 0;
}

/* ---------------- lookups ---------------- */

function nearestAsteroid(pos, type, maxDist) {
  let best = null, bd = maxDist || Infinity;
  for (const e of G.ents) {
    if (e.kind !== 'asteroid' || e.dead || (type && e.type !== type)) continue;
    const d = dist(pos, e); if (d < bd) { bd = d; best = e; }
  }
  return best;
}
function nearestDropoff(u) {
  let best = null, bd = Infinity;
  for (const e of G.ents) {
    if (e.owner !== u.owner || e.kind !== 'building' || !e.built || e.dead || !e.def.dropoff) continue;
    const d = dist(u, e); if (d < bd) { bd = d; best = e; }
  }
  return best;
}
function acquire(e, range) {
  let best = null, bs = Infinity;
  for (const o of near(e.x, e.y, range + 60)) {
    if (o.owner < 0 || o.owner === e.owner || o.dead) continue;
    const d = dist(e, o) - o.r; if (d > range) continue;
    const s = d + (o.def.dmg ? 0 : 250);       // shoot back at armed things first
    if (s < bs) { bs = s; best = o; }
  }
  return best;
}

/* ---------------- movement ---------------- */

function turnTo(u, a, dt) {
  const d = ((a - u.angle + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  u.angle += clamp(d, -9 * dt, 9 * dt);
}
// returns true once the unit is within `stop` of the point
function moveTo(u, x, y, dt, stop, ignoreId) {
  let dx = x - u.x, dy = y - u.y;
  const d = Math.hypot(dx, dy);
  if (d <= (stop || 3)) { u.moving = false; return true; }
  dx /= d; dy /= d;
  // steer around stations and asteroids
  for (const ob of near(u.x, u.y, 140)) {
    if (ob.kind === 'unit' || ob.id === ignoreId) continue;
    const ox = ob.x - u.x, oy = ob.y - u.y, od = Math.hypot(ox, oy) || 1, clear = od - ob.r - u.r;
    if (clear > 26 || ox * dx + oy * dy <= 0) continue;
    if (Math.hypot(x - ob.x, y - ob.y) < ob.r + u.r + 8) {      // destination is inside the obstacle
      if (clear < 6) { u.moving = false; return true; }
      continue;
    }
    let tx = -oy / od, ty = ox / od;
    if (tx * dx + ty * dy < 0) { tx = -tx; ty = -ty; }
    const w = 1 - Math.max(0, clear) / 26;
    dx = dx * (1 - w) + tx * w; dy = dy * (1 - w) + ty * w;
    const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
  }
  const step = Math.min(u.def.speed * dt, d);
  u.x += dx * step; u.y += dy * step; u.moving = true;
  turnTo(u, Math.atan2(dy, dx), dt);
  return false;
}

function separate(u) {
  const busyMiner = u.order && (u.order.type === 'harvest' || u.order.type === 'return');
  for (const o of near(u.x, u.y, u.r + 70)) {
    if (o === u) continue;
    let dx = u.x - o.x, dy = u.y - o.y, d = Math.hypot(dx, dy);
    const over = u.r + o.r - d;
    if (over <= 0) continue;
    if (d < 0.01) { dx = G.rand() - 0.5; dy = G.rand() - 0.5; d = Math.hypot(dx, dy) || 1; }
    if (o.kind === 'unit') {
      if (busyMiner || (o.order && (o.order.type === 'harvest' || o.order.type === 'return'))) continue;
      u.x += dx / d * over * 0.5; u.y += dy / d * over * 0.5;
    } else {
      u.x += dx / d * over; u.y += dy / d * over;
    }
  }
  u.x = clamp(u.x, 5, G.size - 5); u.y = clamp(u.y, 5, G.size - 5);
}

/* ---------------- combat ---------------- */

function fire(src, t) {
  const d = src.def;
  src.cd = d.cooldown; src.aim = t.id;
  if (d.weapon === 'laser') {
    addFx('laser', src.x, src.y, { x2: t.x, y2: t.y, color: G.players[src.owner].color, life: 0.12 });
    damage(t, d.dmg, src);
  } else {
    G.shots.push({ x: src.x, y: src.y, tid: t.id, speed: d.shotSpeed, dmg: d.dmg, owner: src.owner, srcId: src.id, kind: d.weapon, tx: t.x, ty: t.y });
  }
}
function damage(t, amt, src) {
  if (t.dead) return;
  t.hp -= amt; t.lastHit = G.time;
  addFx('hit', t.x + (G.rand() - 0.5) * t.r, t.y + (G.rand() - 0.5) * t.r, { life: 0.25 });
  const p = G.players[t.owner];
  if (p && (t.kind === 'building' || !t.def.dmg)) {
    if (p.id === G.human && (!p.alert || G.time - p.alert.time > 12)) say('Your forces are under attack!');
    p.alert = { x: t.x, y: t.y, time: G.time };
  }
  if (t.hp <= 0) { kill(t); return; }
  if (src && !src.dead && t.kind === 'unit' && t.def.dmg && !t.order) t.order = { type: 'attack', target: src.id, auto: true };
}
function kill(e) {
  if (e.dead) return;
  e.dead = true; G.byId.delete(e.id);
  if (e.kind !== 'asteroid') addFx('explosion', e.x, e.y, { size: e.r, life: 0.5 + e.r / 60 });
}
// approach a target and shoot it; returns false if the unit cannot attack
function engage(u, t, dt) {
  const d = dist(u, t) - t.r;
  if (d > u.def.range) moveTo(u, t.x, t.y, dt, 0, t.id);
  else {
    u.moving = false;
    turnTo(u, Math.atan2(t.y - u.y, t.x - u.x), dt);
    if (u.cd <= 0) fire(u, t);
  }
}

/* ---------------- per-entity updates ---------------- */

function updateUnit(u, dt) {
  u.cd = Math.max(0, u.cd - dt);
  u.moving = false;
  const d = u.def, o = u.order;
  if (!o) {
    if (d.dmg && (u.acqT -= dt) <= 0) {
      u.acqT = 0.3;
      const t = acquire(u, d.sight * 0.85);
      if (t) u.order = { type: 'attack', target: t.id, auto: true, hx: u.x, hy: u.y };
    }
    return;
  }
  switch (o.type) {
    case 'move':
      if (moveTo(u, o.x, o.y, dt)) u.order = null;
      break;
    case 'amove': {
      if ((u.acqT -= dt) <= 0) { u.acqT = 0.3; const t = acquire(u, d.sight * 0.85); o.tid = t ? t.id : 0; }
      const t = o.tid && getEnt(o.tid);
      if (t) engage(u, t, dt);
      else if (moveTo(u, o.x, o.y, dt)) u.order = null;
      break;
    }
    case 'attack': {
      const t = getEnt(o.target);
      if (!t || !d.dmg) { u.order = null; break; }
      if (o.auto && dist(u, t) > d.sight * 1.4) { u.order = null; break; }
      engage(u, t, dt);
      break;
    }
    case 'harvest': {
      if (u.carry >= d.carry) { u.order = { type: 'return', back: o.target, rtype: o.rtype, x: o.x, y: o.y }; break; }
      let a = getEnt(o.target);
      if (!a) {
        a = nearestAsteroid(o, o.rtype, 700) || nearestAsteroid(o, null, 700);
        if (!a) { u.order = u.carry ? { type: 'return' } : null; break; }
        o.target = a.id; o.rtype = a.type; o.x = a.x; o.y = a.y; o.phase = 'go';
      }
      if (o.phase === 'go') {
        if (moveTo(u, a.x, a.y, dt, a.r + u.r + 6, a.id)) { o.phase = 'mine'; o.t = 0; }
      } else {
        o.t += dt;
        turnTo(u, Math.atan2(a.y - u.y, a.x - u.x), dt);
        if (G.rand() < dt * 6) addFx('spark', a.x + (u.x - a.x) * 0.6, a.y + (u.y - a.y) * 0.6, { life: 0.3, color: a.def.color });
        if (o.t >= d.mineTime) {
          const amt = Math.min(d.carry, a.amount);
          a.amount -= amt; u.carry = amt; u.carryType = a.type;
          if (a.amount <= 0) kill(a);
          u.order = { type: 'return', back: a.id, rtype: a.type, x: a.x, y: a.y };
        }
      }
      break;
    }
    case 'return': {
      const b = nearestDropoff(u);
      if (!b) { u.order = null; break; }
      if (moveTo(u, b.x, b.y, dt, b.r + u.r + 6, b.id)) {
        const p = G.players[u.owner];
        if (u.carry) p.res[u.carryType] += u.carry * p.gather;
        u.carry = 0;
        u.order = o.back ? { type: 'harvest', target: o.back, phase: 'go', t: 0, rtype: o.rtype, x: o.x, y: o.y } : null;
      }
      break;
    }
    case 'build': {
      const bd = BUILDINGS[o.btype];
      if (moveTo(u, o.x, o.y, dt, bd.radius + u.r + 12)) {
        u.order = null;                         // (cost already paid when the order was given)
        if (canPlaceIgnoringOrders(o.btype, o.x, o.y)) {
          const b = spawn('building', o.btype, u.owner, o.x, o.y);
          b.hp = b.maxHp * 0.1;
          addFx('ring', o.x, o.y, { size: bd.radius, life: 0.6, color: G.players[u.owner].color });
        } else {
          pay(G.players[u.owner], bd.cost, -1);
          if (u.owner === G.human) say('Construction site is blocked');
        }
      }
      break;
    }
  }
}
function canPlaceIgnoringOrders(btype, x, y) {
  const d = BUILDINGS[btype];
  for (const e of near(x, y, d.radius + 80)) {
    if (e.kind !== 'unit' && Math.hypot(e.x - x, e.y - y) < e.r + d.radius + 10) return false;
  }
  return true;
}

function updateBuilding(b, dt) {
  const d = b.def;
  if (!b.built) {
    b.progress += dt / d.buildTime;
    b.hp = Math.min(b.maxHp, b.hp + b.maxHp * 0.9 * dt / d.buildTime);
    if (b.progress >= 1) {
      b.built = true; b.progress = 1;
      if (b.owner === G.human) say(d.name + ' complete');
    }
    return;
  }
  if (b.queue.length) {
    const ud = UNITS[b.queue[0]];
    b.prodT += dt;
    if (b.prodT >= ud.buildTime) {
      b.prodT = 0;
      const type = b.queue.shift();
      const a = b.rally ? Math.atan2(b.rally.y - b.y, b.rally.x - b.x) : G.rand() * 6.28;
      const u = spawn('unit', type, b.owner, b.x + Math.cos(a) * (b.r + ud.radius + 4), b.y + Math.sin(a) * (b.r + ud.radius + 4));
      u.angle = a;
      const rt = b.rally && b.rally.target && getEnt(b.rally.target);
      if (ud.builder && rt && rt.kind === 'asteroid') cmdHarvest([u], rt);
      else if (b.rally) u.order = { type: 'move', x: b.rally.x, y: b.rally.y };
      else if (ud.builder) { const ast = nearestAsteroid(b, 'ore', 800); if (ast) cmdHarvest([u], ast); }
    }
  }
  if (d.dmg) {
    b.cd = Math.max(0, b.cd - dt);
    let t = b.aim && getEnt(b.aim);
    if (t && dist(b, t) - t.r > d.range) t = null;
    if (!t && (b.acqT -= dt) <= 0) { b.acqT = 0.3; t = acquire(b, d.range); }
    b.aim = t ? t.id : null;
    if (t) { b.angle = Math.atan2(t.y - b.y, t.x - b.x); if (b.cd <= 0) fire(b, t); }
  }
}

function updateShots(dt) {
  for (const s of G.shots) {
    const t = getEnt(s.tid);
    if (t) { s.tx = t.x; s.ty = t.y; }
    const dx = s.tx - s.x, dy = s.ty - s.y, d = Math.hypot(dx, dy), step = s.speed * dt;
    s.angle = Math.atan2(dy, dx);
    if (d <= step + (t ? t.r * 0.5 : 0)) {
      s.done = true;
      if (t) damage(t, s.dmg, getEnt(s.srcId));
      addFx('explosion', s.tx, s.ty, { size: s.kind === 'plasma' ? 14 : 8, life: 0.3 });
    } else { s.x += dx / d * step; s.y += dy / d * step; }
  }
  G.shots = G.shots.filter(s => !s.done);
}

/* ---------------- effects (purely visual; drawn in render.js) ---------------- */

function addFx(type, x, y, o) {
  if (G.fx.length > 600) return;
  G.fx.push(Object.assign({ type, x, y, t: 0, life: 0.4 }, o));
}

/* ---------------- fog of war (human player only) ---------------- */

function fogIndex(x, y) {
  const w = G.fog.w;
  return clamp(Math.floor(y / FOG_CELL), 0, w - 1) * w + clamp(Math.floor(x / FOG_CELL), 0, w - 1);
}
function updateFog() {
  const f = G.fog, w = f.w;
  f.visible.fill(0);
  for (const e of G.ents) {
    if (e.owner !== G.human || e.dead) continue;
    const s = e.def.sight, r = s / FOG_CELL;
    const cx = e.x / FOG_CELL, cy = e.y / FOG_CELL;
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(w - 1, Math.floor(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(w - 1, Math.floor(cy + r));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r * r) { f.visible[y * w + x] = 1; f.explored[y * w + x] = 1; }
    }
  }
  f.dirty = true;
}
function isVisible(e) {
  if (G.revealAll || e.owner === G.human) return true;
  const i = fogIndex(e.x, e.y);
  return e.kind === 'asteroid' ? !!G.fog.explored[i] : !!G.fog.visible[i];
}

/* ---------------- main step ---------------- */

function stepGame(dt) {
  G.time += dt;
  rebuildGrid();
  for (const e of G.ents) {
    if (e.dead) continue;
    if (e.kind === 'unit') updateUnit(e, dt);
    else if (e.kind === 'building') updateBuilding(e, dt);
    else e.angle += e.spin * dt;
  }
  for (const e of G.ents) if (e.kind === 'unit' && !e.dead) separate(e);
  updateShots(dt);
  for (const f of G.fx) f.t += dt;
  G.fx = G.fx.filter(f => f.t < f.life);
  if (G.ents.some(e => e.dead)) G.ents = G.ents.filter(e => !e.dead);
  if ((G.fog.t -= dt) <= 0) { G.fog.t = 0.15; updateFog(); }
  for (const p of G.players) if (p.isAI && p.alive && (p.ai.t -= dt) <= 0) { p.ai.t = p.ai.think; aiThink(p); }
  if ((G.checkT -= dt) <= 0) { G.checkT = 1; checkVictory(); }
}

function checkVictory() {
  for (const p of G.players) {
    if (!p.alive) continue;
    if (G.ents.some(e => e.owner === p.id && e.kind === 'building')) continue;
    p.alive = false;
    for (const e of G.ents) if (e.owner === p.id) kill(e);
    if (p.id !== G.human) say(p.name + ' has been eliminated');
  }
  if (G.over) return;
  if (!G.players[G.human].alive) { G.over = { win: false }; G.revealAll = true; }
  else if (G.players.every(p => p.id === G.human || !p.alive)) { G.over = { win: true }; G.revealAll = true; }
}
