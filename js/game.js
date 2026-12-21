'use strict';
/* ------------------------------------------------------------------
   Simulation: world generation, entities, orders, combat, economy,
   faction rules and abilities. No drawing and no input handling here.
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
    size: ms.size, time: 0, nextId: 1, ents: [], byId: new Map(), players: [], shots: [], fx: [], blasts: [], events: [],
    over: null, rand: R, grid: new Map(), messages: [], human: 0, revealAll: false, nebulae: [], suns: [], clouds: [], planets: [],
    fog: { w: fw, visible: new Uint8Array(fw * fw), explored: new Uint8Array(fw * fw), t: 0, dirty: true },
    checkT: 0, powerT: 0,
  };
  // --- map generator settings (see MAP_OPTIONS in config.js)
  const gen = {}; for (const k in MAP_OPTIONS) gen[k] = (opts.gen && opts.gen[k] in MAP_OPTIONS[k].choices) ? opts.gen[k] : MAP_OPTIONS[k].def;
  const val = k => MAP_OPTIONS[k].v[gen[k]];
  G.gen = gen; G.seed = seed; G.rich = val('rich');
  const crystalN = n => Math.max(gen.crystal === 'scarce' ? 0 : 1, Math.round(n * val('crystal')));
  const fKeys = Object.keys(FACTIONS);
  const pickFaction = f => FACTIONS[f] ? f : fKeys[Math.floor(R() * fKeys.length)];

  const c = ms.size / 2, rad = ms.size / 2 - 650, a0 = R() * Math.PI * 2;
  const starts = [];
  if (gen.layout === 'scattered') {
    // random spots, as far apart as the map allows
    let minD = ms.size * 1.1 / Math.sqrt(nPlayers), tries = 0;
    while (starts.length < nPlayers) {
      const x = 650 + R() * (ms.size - 1300), y = 650 + R() * (ms.size - 1300);
      if (starts.every(s => Math.hypot(s.x - x, s.y - y) >= minD)) starts.push({ x, y });
      else if (++tries % 40 === 0) minD *= 0.93;
    }
  } else {
    for (let i = 0; i < nPlayers; i++) {
      const ang = a0 + i * Math.PI * 2 / nPlayers;
      starts.push({ x: c + Math.cos(ang) * rad, y: c + Math.sin(ang) * rad });
    }
  }
  G.starts = starts;
  starts.forEach((st, i) => {
    const px = st.x, py = st.y, ang = Math.atan2(py - c, px - c);
    const faction = pickFaction(i === 0 ? opts.faction : opts.aiFaction), F = FACTIONS[faction];
    G.players.push({
      id: i, color: PLAYER_COLORS[i], name: PLAYER_NAMES[i], isAI: i > 0, alive: true, faction,
      res: { ore: val('startRes'), crystal: 0, iridium: 0 }, gather: i > 0 ? diff.gather : 1,
      alert: null, start: { x: px, y: py },
      ai: { t: R() * diff.think, think: diff.think, wave: Math.round(diff.wave * F.ai.waveMult), diff, attacking: false, target: null, lastSling: 0 },
    });
    const hq = spawn('building', F.hq, i, px, py);
    hq.built = true; hq.progress = 1;
    // home asteroid field: a loose cloud behind the base (away from map centre). Burrowers need a few more rocks.
    asteroidCloud(px, py, ang, 290, val('home') + (F.rule === 'burrow' ? 3 : 0), Math.max(1, crystalN(2)), R);
    for (let k = 0; k < F.startWorkers; k++) {
      const a = ang + Math.PI + (k - 2) * 0.35;
      spawn('unit', F.worker, i, px + Math.cos(a) * 80, py + Math.sin(a) * 80);
    }
  });

  // --- neutral asteroids
  const fields = starts.map(s => ({ x: s.x, y: s.y, r: 800 }));
  if (gen.centre === 'on' && !starts.some(s => Math.hypot(s.x - c, s.y - c) < 900)) {
    fields.push({ x: c, y: c, r: 500 });
    asteroidCloud(c, c, R() * 6.28, 250, 6, Math.max(2, crystalN(5)), R);
  }
  genSuns(R, ms.size, val('suns'), starts, fields);
  const nFields = Math.max(1, Math.round(ms.fields * val('fields')));
  const share = { clusters: [1, 0, 0], belt: [0.15, 0.85, 0], scattered: [0, 0, 1], mixed: [0.4, 0.3, 0.3] }[gen.pattern];
  const crystalChance = 0.16 * val('crystal');
  const freeSpot = (x, y) => x > 80 && y > 80 && x < ms.size - 80 && y < ms.size - 80 &&
    !starts.some(s => Math.hypot(s.x - x, s.y - y) < 460) && !G.suns.some(s => Math.hypot(s.x - x, s.y - y) < SUN.ring + 80) && !G.ents.some(e => Math.hypot(e.x - x, e.y - y) < e.r + 50);
  const rock = (x, y) => { if (freeSpot(x, y)) spawn('asteroid', R() < crystalChance ? 'crystal' : 'ore', -1, x, y); };

  let tries = 0, made = 0;                                   // clusters with room for stations
  const nClusters = Math.round(nFields * share[0]);
  while (made < nClusters && tries++ < 900) {
    const x = 350 + R() * (ms.size - 700), y = 350 + R() * (ms.size - 700);
    if (fields.some(f => Math.hypot(f.x - x, f.y - y) < f.r + 250)) continue;
    fields.push({ x, y, r: 520 });
    asteroidCloud(x, y, R() * 6.28, 250, 5 + Math.floor(R() * 3), crystalN(1 + Math.floor(R() * 2)), R);
    made++;
  }
  const nBelt = Math.round(nFields * share[1] * 7);          // belt: rings of rock around the centre
  const rings = ms.size > 9000 ? [0.3, 0.55, 0.8] : ms.size > 6000 ? [0.4, 0.75] : [0.58];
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
  genDetails(R, ms.size, val('details'), starts);
  rebuildGrid();
  updateFog();               // the opening build orders below check what the human has explored
  // everyone's starting workers begin working right away: harvesters mine, Grubs burrow into the nearest rocks
  for (const u of G.ents.filter(e => e.kind === 'unit')) {
    if (u.def.carry) { const a = nearestAsteroid(u, 'ore', 800); if (a) cmdHarvest([u], a); }
    else if (u.def.builder) {
      const home = G.players[u.owner].start;
      const rocks = G.ents.filter(a => a.kind === 'asteroid' && a.type === 'ore' && dist(a, home) < 600).sort((a, b) => dist(a, u) - dist(b, u));
      for (const a of rocks) if (!cmdBuild(u, 'bore', a.x, a.y)) break;
    }
  }
  updatePower();
  updateShields(0);
  updateFog();
  initEvents(gen.events, seed);
  initResearch();
  seedIridium();
  rebuildGrid();
  if(typeof initFrontier==="function")initFrontier();
  seedBasalt(val('basalt'));
  return G;
}

// Basalt fields have a separate random stream. Keep home fields, the routes
// from headquarters to deposits, and lanes between neighboring pockets clear.
function seedBasalt(density){
  if(!density)return;
  const R=makeRng(G.seed+93171),S=G.size,placed=[];
  function add(x,y,r,home){
    if(!inMap(x,y,120)||G.suns.some(s=>dist(s,{x,y})<SUN.ring+130))return;
    if(G.starts.some(s=>s!==home&&dist(s,{x,y})<750))return;
    if(near(x,y,210).some(a=>dist(a,{x,y})<a.r+r+(a.type==='basalt'?11:104)))return;
    if(home&&near(home.x,home.y,800).some(a=>a.kind==='asteroid'&&
      segDist(x,y,home.x,home.y,a.x,a.y)<r+72))return;
    const a=spawn('asteroid','basalt',-1,x,y,R);
    a.r=r;a.hp=a.maxHp=4*r;a.spin*=.14;placed.push(a);indexEntity(a);
  }
  for(const s of G.starts){
    const start=placed.length,phase=R()*6.28;
    for(let i=0;i<56&&placed.length-start<3;i++){
      const t=phase+i*2.4,d=330+R()*165;
      const x=s.x+d*Math.cos(t),y=s.y+d*Math.sin(t);
      if(!placed.slice(start).some(a=>dist(a,{x,y})<215))add(x,y,31,s);
    }
  }
  // Sample a mix of broad clouds, dense satellite knots and isolated rocks.
  // A random escape lane across each cloud stays wide enough for a supreme.
  const count=Math.ceil(S*S*density/1300000);
  for(let i=0;i<count;i++){
    const x=340+R()*(S-680),y=340+R()*(S-680),angle=R()*Math.PI;
    if(near(x,y,410).some(a=>a.type==='basalt'&&dist(a,{x,y})<410))continue;
    const ca=Math.cos(angle),sa=Math.sin(angle),spread=235+R()*135;
    const knots=Array.from({length:2+Math.floor(R()*3)},(_,k)=>({
      x:(R()-.5)*spread*1.55,y:(k%2?1:-1)*(128+R()*118)
    }));
    const n=7+Math.floor(R()*10),start=placed.length;
    for(let j=0;j<n*4&&placed.length<start+n;j++){
      const knot=knots[j%knots.length],a=R()*Math.PI*2;
      const d=Math.sqrt(R())*(j%4?150:spread);
      const u=knot.x+d*Math.cos(a),v=knot.y+d*Math.sin(a);
      if(Math.abs(v)<133||Math.hypot(u,v)>500)continue;
      add(x+u*ca-v*sa,y+u*sa+v*ca,24+Math.floor(R()*21));
    }
  }
  for(let i=0;i<count*2;i++)add(120+R()*(S-240),120+R()*(S-240),20+Math.floor(R()*17));
}

// Reserve one small, visible seam per player. Richer seams are contested
// expansion targets. This runs after terrain and initial orders.
function seedIridium() {
  const rand=makeRng(G.seed+77077), placed=[];
  function clear(x,y){
    return x>80 && y>80 && x<G.size-80 && y<G.size-80 &&
      G.suns.every(s=>Math.hypot(x-s.x,y-s.y)>SUN.ring) &&
      G.ents.every(e=>Math.hypot(x-e.x,y-e.y)>e.r+51);
  }
  function deposit(x,y,home) {
    const a=spawn('asteroid','iridium',-1,x,y);
    if(home)a.amount=a.maxAmount=64;
    placed.push(a);
  }
  for(const h of G.starts) {
    const facing=Math.atan2(G.size/2-h.y,G.size/2-h.x);
    for(let i=0;i<128;i++){
      const a=facing+(i%2?1:-1)*(.57+Math.floor(i/2)*.29);
      const r=[355,413,218][Math.floor(i/40)%3];
      const x=h.x+r*Math.cos(a), y=h.y+r*Math.sin(a);
      if(clear(x,y)){deposit(x,y,true);break;}
    }
  }
  const count=Math.max(G.starts.length,Math.ceil(G.size/1750));
  for(let j=0;j<count;j++){
    for(let i=0;i<140;i++){
      const a=rand()*Math.PI*2, r=G.size*(.06+.39*rand());
      const x=G.size/2+r*Math.cos(a),y=G.size/2+r*Math.sin(a);
      if(!clear(x,y)||G.starts.some(h=>Math.hypot(h.x-x,h.y-y)<860) ||
         placed.some(b=>Math.hypot(x-b.x,y-b.y)<740))continue;
      deposit(x,y,false);break;
    }
  }
}

function asteroidCloud(cx, cy, facing, radius, nOre, nCrystal, R) {
  const n=nOre+nCrystal,home=radius===290;
  const points=[],rand=makeRng((G.seed+Math.round(cx*313+cy*7919))>>>0);
  // Keep every deposit, even in rich starts. Choose a well-spaced sample
  // from the cloud, leaving a free center for a drop-off station.
  for(let k=0;k<n;k++){
    const jitter=R(),crystal=k<Math.ceil(nCrystal/2)||k>=n-Math.floor(nCrystal/2);
    let best,score=-Infinity;
    for(let j=0;j<48;j++){
      const a=facing+(rand()-.5)*(home?3.65:Math.PI*2);
      const rr=home?205+rand()*150:97+rand()*195;
      const x=cx+Math.cos(a)*rr,y=cy+Math.sin(a)*rr;
      if(!inMap(x,y,60))continue;
      let gap=400;
      for(const q of points)gap=Math.min(gap,Math.hypot(q.x-x,q.y-y));
      const value=Math.min(gap,home?105:123)+rand()*12+jitter*Math.sin(a)*4;
      if(value>score){score=value;best={x,y};}
    }
    const q=best||{x:clamp(cx+radius*Math.cos(facing),60,G.size-60),y:clamp(cy+radius*Math.sin(facing),60,G.size-60)};
    points.push(q);spawn('asteroid',crystal?'crystal':'ore',-1,q.x,q.y);
  }
}

function spawn(kind, type, owner, x, y, random=G.rand) {
  const def = kind === 'unit' ? UNITS[type] : kind === 'building' ? BUILDINGS[type] : ASTEROIDS[type];
  const e = {
    id: G.nextId++, kind, type, owner, x, y, def, r: def.radius, hp: def.hp || 1, maxHp: def.hp || 1,
    angle: random() * 6.28, dead: false, cd: 0, lastHit: -99,
    abReady: {}, offUntil: 0, hasteUntil: 0, guardUntil: 0, switchT: 0, powered: true,
  };
  if (kind === 'unit') {setUnitFields(e);if(def.supreme){e.launchedAt=G.time;addFx('ring',x,y,{size:e.r*2,life:1.05,color:'#a7eaff',cue:'arrival'});}}
  else if (kind === 'building') { setBuildingFields(e, false); G.drops = null; }
  else {
    e.amount = e.maxAmount = Math.round(def.amount * (G.rich || 1));
    e.shape = []; for (let i = 0; i < 10; i++) e.shape.push(0.75 + random() * 0.35);
    e.spin = (random() - 0.5) * 0.1;
  }
  G.ents.push(e); G.byId.set(e.id, e);
  return e;
}
function setUnitFields(e) {
  Object.assign(e, { order: null, carry: 0, carryType: null, carryMult: 1, moving: false, acqT: G.rand() * 0.3, aim: null, braced: false, armT: 0 });
}
function setBuildingFields(e, built) {
  Object.assign(e, { built, progress: built ? 1 : 0, queue: [], prodT: 0, rally: null, acqT: 0, aim: null, angle: 0, fields: 0, boost: false, oc: false });
}

const getEnt = id => { const e = G.byId.get(id); return e && !e.dead ? e : null; };

/* ---------------- spatial grid ---------------- */

const GRID = 160;
const gkey = (cx, cy) => (cx + 4) * 4096 + (cy + 4);
function rebuildGrid() {
  for (const a of G.grid.values()) a.length = 0;      // keep the cell arrays: no garbage every step
  for(const e of G.ents)if(!e.dead)indexEntity(e);
}
function indexEntity(e){
  const k=gkey(Math.floor(e.x/GRID),Math.floor(e.y/GRID));
  let cell=G.grid.get(k);
  if(!cell)G.grid.set(k,cell=[]);
  cell.push(e);
}
// `out`: an optional scratch array to fill instead of a new one (only for callers that never call near() with the same
// array again while they are still walking it)
function near(x, y, r, out) {
  if (out) out.length = 0; else out = [];
  const x0 = Math.floor((x - r) / GRID), x1 = Math.floor((x + r) / GRID);
  const y0 = Math.floor((y - r) / GRID), y1 = Math.floor((y + r) / GRID);
  for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
    const a = G.grid.get(gkey(cx, cy));
    if (a) for (let i = 0; i < a.length; i++) if (!a[i].dead) out.push(a[i]);
  }
  return out;
}

/* ---------------- economy helpers ---------------- */

function supply(pid) {
  let used = 0, cap = 0;
  for (const e of G.ents) {
    if (e.owner !== pid || e.dead) continue;
    if (e.kind === 'unit') { used += e.def.supply; cap += e.def.supplyGive || 0; }   // station-ships under way still give supply
    else if (e.kind === 'building') {
      if (e.built) cap += (e.def.supplyGive || 0)+(e.mega==='swarm'&&e.powered?20:0);
      if(e.job)used+=fleetHulls[e.job.key]||0;
      for (const q of e.queue) used += UNITS[q].supply * (UNITS[q].count || 1);
    }
  }
  return { used, cap: Math.min(cap, MAX_SUPPLY) };
}
const RESOURCE_KEYS = ['ore','crystal','iridium'];
function canAfford(p,cost,refund={}) {
  return RESOURCE_KEYS.every(k=>(p.res[k]||0)+(refund[k]||0)>=(cost[k]||0));
}
function pay(p,cost,sign=1) {
  for(const k of RESOURCE_KEYS)if(cost[k])p.res[k]=(p.res[k]||0)-cost[k]*sign;
}
function hasBuilding(pid, type) { return G.ents.some(e => e.owner === pid && e.type === type && e.kind === 'building' && e.built && !e.dead); }
function say(text) { G.messages.push({ text, time: G.time }); if (G.messages.length > 5) G.messages.shift(); }

/* ---- asteroids: who may mine or burrow ---- */
const isScrap = e => e.type === 'wreck' || e.type === 'hulk';
const bareRock = a => a.type==='basalt' && !a.host && !a.dead;
const minable = a => a.type!=='basalt' && !a.host && !a.held && !(a.coolUntil > G.time);
const canHost = a => bareRock(a) || (minable(a) && a.type !== 'wreck');
function hostAt(x, y) {                       // the free asteroid under a point, for burrowing
  let best = null, bd = Infinity;
  for (const a of near(x, y, 80)) {
    if (a.kind !== 'asteroid' || !canHost(a)) continue;
    const d = Math.hypot(a.x - x, a.y - y); if (d <= a.r + 14 && d < bd) { bd = d; best = a; }
  }
  return best;
}

/* ---- Charter power grid ---- */
const isDark = s => s.darkUntil > G.time && G.time >= s.boostUntil;
function fieldAt(pid, x, y) {
  let n = 0;
  for (const s of G.ents) {
    if (s.owner !== pid || s.kind !== 'building' || !s.def.field || !s.built || s.dead || isDark(s)) continue;
    if (Math.hypot(s.x - x, s.y - y) <= s.def.field) n++;
  }
  return n;
}
function updatePower() {
  const src = G.ents.filter(s => s.kind === 'building' && s.def.field && s.built && !s.dead && !isDark(s));
  for (const b of G.ents) {
    if (b.kind !== 'building') continue;
    if (!b.def.needsField) { b.powered = true; continue; }
    let n = 0, reactors = 0, oc = false;
    for (const s of src) {
      if (s.owner !== b.owner || Math.hypot(s.x - b.x, s.y - b.y) > s.def.field) continue;
      n++; if (s.def.needsField) reactors++;
      if (s.boostUntil > G.time) oc = true;
    }
    b.fields = n; b.powered = n > 0; b.boost = reactors >= 2; b.oc = oc;
  }
}

// returns the reason a station cannot go here, or null if it can
function placeError(btype, x, y, pid, self) {   // self: the builder being ordered, whose own pending site does not count
  const d = BUILDINGS[btype];
  if (d.tech && !G.players[pid].tech.has(d.tech)) return 'Research ' + d.name + ' first';
  const capErr = incomeError(pid, btype, self); if (capErr) return capErr;
  const claimed = (px, py, rr) => G.ents.some(e => e.kind === 'unit' && e !== self && !e.dead && e.order && e.order.type === 'build' &&
    Math.hypot(e.order.x - px, e.order.y - py) < rr + BUILDINGS[e.order.btype].radius);
  if (d.needsHost) {
    const a = hostAt(x, y);
    if (!a || (pid === G.human && !G.revealAll && !G.fog.explored[fogIndex(a.x, a.y)])) return 'Must be grown inside a free asteroid';
    if (bareRock(a)&&d.yield)return 'Barren rock · choose a permanent station instead of a Bore';
    if (a.type==='iridium' && btype!=='bore') return 'Only a Bore can extract iridium';
    if (G.ents.some(e => e.kind === 'unit' && e !== self && !e.dead && e.order && e.order.type === 'build' && e.order.host === a.id)) return 'That asteroid is already claimed';
    if (d.needsSun) return sunError(btype, a.x, a.y, self);
    return null;
  }
  const m = d.radius + 20;
  if (x < m || y < m || x > G.size - m || y > G.size - m) return 'Cannot build there';
  if (pid === G.human && !G.revealAll && !G.fog.explored[fogIndex(x, y)]) return 'Cannot build in unexplored space';
  const sunErr = sunError(btype, x, y, self); if (sunErr) return sunErr;
  if (d.needsField && !fieldAt(pid, x, y)) return 'Must be placed inside your power field';
  if (!roomFor(btype, x, y)) return 'Cannot build there';
  if (claimed(x, y, d.radius + 10)) return 'Cannot build there';
  return null;
}
const canPlace = (btype, x, y, pid) => !placeError(btype, x, y, pid);
function roomFor(btype, x, y) {               // no station or asteroid in the way
  const d = BUILDINGS[btype];
  for (const e of near(x, y, d.radius + 80)) {
    if (e.kind !== 'unit' && Math.hypot(e.x - x, e.y - y) < e.r + d.radius + 10) return false;
  }
  return true;
}

/* ---------------- commands (used by both the player UI and the AI) ---------------- */

function setOrder(u, o) {
  if (u.order && u.order.type === 'build') pay(G.players[u.owner], BUILDINGS[u.order.btype].cost, -1); // refund
  u.boarding=null;u.nav=u.mv=null;u.route=null;u.order = o; u.aim = null;
}

function formation(units, x, y) {
  const n = units.length; if (n === 1) return [{ x, y }];
  let maxR = 0; for (const u of units) maxR = Math.max(maxR, u.r);
  const p=G.players[units[0]?.owner];
  const sp = (maxR * 2 + 10)*(p?.spacing||1), cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols), out = [];
  const shape=p?.pattern;
  for (let i = 0; i < n; i++) {
    if(shape==='Ring'){const a=i*Math.PI*2/n,d=sp/(2*Math.sin(Math.PI/n));out.push({x:x+Math.cos(a)*d,y:y+Math.sin(a)*d});continue;}
    if(shape==='Column'){out.push({x,y:y+(i-(n-1)/2)*sp});continue;}
    if(shape==='Line'){out.push({x:x+(i-(n-1)/2)*sp,y});continue;}
    if(shape==='Wedge'){const row=Math.ceil(i/2);out.push({x:x+(i%2?-1:1)*row*sp,y:y+(row-n/4)*sp});continue;}
    out.push({ x: x + ((i % cols) - (cols - 1) / 2) * sp, y: y + (Math.floor(i / cols) - (rows - 1) / 2) * sp });
  }
  if(p?.facing){
    const c=Math.cos(p.facing),s=Math.sin(p.facing);
    for(const q of out){const dx=q.x-x,dy=q.y-y;q.x=x+dx*c-dy*s;q.y=y+dx*s+dy*c;}
  }
  return out;
}
function cmdMove(units, x, y, attackMove) {
  const slots = formation(units, x, y);
  units.forEach((u, i) => {
    const s = slots[i], px = clamp(s.x, 10, G.size - 10), py = clamp(s.y, 10, G.size - 10);
    setOrder(u, { type: attackMove && (u.def.dmg || u.def.support) ? 'amove' : 'move', x: px, y: py });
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
    if (u.def.carry && minable(asteroid)) setOrder(u, { type: 'harvest', target: asteroid.id, phase: 'go', t: 0, rtype: asteroid.type, x: asteroid.x, y: asteroid.y });
    else setOrder(u, { type: 'move', x: asteroid.x, y: asteroid.y });
  }
}
function cmdStop(units) { for (const u of units) setOrder(u, null); }

// returns an error string, or null on success
function cmdBuild(u, btype, x, y) {
  const d = BUILDINGS[btype], p = G.players[u.owner];
  if (!u.def.builder || !FACTIONS[p.faction].builds.includes(btype) || d.faction !== p.faction) return 'Cannot build that';
  if (d.requires && !hasBuilding(u.owner, d.requires)) return 'Requires ' + BUILDINGS[d.requires].name;
  const err = placeError(btype, x, y, u.owner, u);
  if (err) return err;
  const back = u.order && u.order.type === 'build' ? BUILDINGS[u.order.btype].cost : {};      // a pending build is refunded first
  if (!canAfford(p,d.cost,back)) return 'Not enough resources';
  setOrder(u, null);
  pay(p, d.cost);
  const host = d.needsHost ? hostAt(x, y) : null;
  u.order = host ? { type: 'build', btype, x: host.x, y: host.y, host: host.id } : { type: 'build', btype, x, y };
  return null;
}
// supreme units cannot be ordered in the opening minutes (SUPREME_UNLOCK in config.js). Returns the reason, or null.
function trainLock(utype) {
  if (!UNITS[utype].supreme || G.time >= SUPREME_UNLOCK) return null;
  return 'Supreme units unlock at ' + Math.floor(SUPREME_UNLOCK / 60) + ':' + String(SUPREME_UNLOCK % 60).padStart(2, '0');
}
// does the player have this unit type, alive or on order?
function hasUnit(pid, utype) {
  return G.ents.some(e => e.owner === pid && !e.dead && (e.kind === 'unit' ? e.type === utype : e.kind === 'building' && e.queue.includes(utype)));
}
function trainBlocker(b, utype, available) {
  const d = UNITS[utype], p = G.players[b.owner], n = d.count || 1;
  if (!b.def.produces?.includes(utype)) return 'Cannot train that here';
  const lock = trainLock(utype); if (lock) return lock;
  if (d.deploysTo && BUILDINGS[d.deploysTo].tech && !p.tech.has(d.deploysTo)) return 'Research ' + BUILDINGS[d.deploysTo].name + ' first';
  if (d.deploysTo) { const capErr = incomeError(b.owner, d.deploysTo); if (capErr) return capErr; }
  if (!b.built) return 'Still under construction';
  if (b.switchT > 0) return 'Busy';
  if (!b.powered) return 'No power: build a Reactor nearby';
  if (b.queue.length >= MAX_QUEUE) return 'Queue is full';
  if (d.requires && !hasBuilding(b.owner, d.requires)) return 'Requires ' + BUILDINGS[d.requires].name;
  if (d.cost.iridium > (p.res.iridium||0)) return 'Need ' + Math.ceil(d.cost.iridium-(p.res.iridium||0)) + ' more iridium · find a lime Ir vein';
  if (!canAfford(p, d.cost)) return 'Not enough resources';
  // station-ships cost no supply, and a player with no worker at all may always order one, so being over the cap is never a dead end
  const s = available || supply(b.owner), lifeline = utype === FACTIONS[p.faction].worker && !hasUnit(b.owner, utype);
  if (d.supply * n > 0 && !lifeline && s.used + d.supply * n > s.cap) return s.cap >= MAX_SUPPLY ? 'Supply limit reached' : 'Not enough supply - ' + FACTIONS[p.faction].supplyHint;
  return null;
}
function cmdTrain(b, utype) {
  const error = trainBlocker(b, utype);
  if (error) return error;
  pay(G.players[b.owner], UNITS[utype].cost);
  b.queue.push(utype);
  return null;
}
function cmdCancelAt(b,index) {
  if (!Number.isInteger(index) || index < 0 || index >= b.queue.length) return;
  const [type] = b.queue.splice(index,1);
  pay(G.players[b.owner],UNITS[type].cost,-1);
  // Only the current order owns accumulated build progress.
  if (index === 0) b.prodT = 0;
}
function cmdCancelLast(b) { cmdCancelAt(b,b.queue.length-1); }
function cmdMakeNext(b,index) {
  if (!Number.isInteger(index) || index < 2 || index >= b.queue.length) return;
  b.queue.splice(1,0,b.queue.splice(index,1)[0]);
}

// Both the HUD and simulation use the same multipliers. Forecasts assume
// the current power and link conditions hold until the order completes.
function stationRate(b) {
  return (1+.12*((b.tier||1)-1)) * (b.boost ? 1.2 : 1) * (b.oc ? ABILITIES.overcharge.rate : 1);
}
function productionRate(b) {
  return (b.fit==='assembly'?1.25:1)*(b.mega==='forge'?1.35:1)*(b.linked&&G.players[b.owner].redirect?1.3:1)*stationRate(b) * (b.def.factory || 1) * (b.linked ? 1 + productionBonus(G.players[b.owner]) : 1);
}

/* ---------------- abilities ---------------- */

const abilityLeft = (e, key) => Math.max(0, (e.abReady[key] || 0) - G.time);
const hasAbility = (e, key) => !!(e.def.ability && e.def.ability.includes(key)) && (e.kind === 'unit' || e.built);

// Use an ability with every entity in `ents` that can. Returns an error string if nobody could, else null.
function cmdAbility(ents, key, target) {
  const A = ABILITIES[key];
  let err = 'Not ready', done = 0;
  const casters = ents.filter(e => !e.dead && hasAbility(e, key) && !(e.switchT > 0) && !e.sling);
  if (key === 'slingstone') {                  // one stone per command: a Husk first, then the emptiest rock
    const inRange = casters.filter(b => Math.hypot(b.x - target.x, b.y - target.y) <= A.range);
    if (!inRange.length) return casters.length ? 'Out of range' : err;
    const amt = b => { const a = b.host && getEnt(b.host); return a ? a.amount : 0; };
    inRange.sort((a, b) => amt(a) - amt(b));
    const b = inRange[0], p = G.players[b.owner], free = !b.host;
    if (!free && !canAfford(p, A.cost)) return 'Not enough crystal';
    if (!free) pay(p, A.cost);
    b.sling = { x: clamp(target.x, 0, G.size), y: clamp(target.y, 0, G.size), t: A.windup };
    addFx('ring', b.x, b.y, { size: 40, life: 0.6, color: G.players[b.owner].color });
    return null;
  }
  for (const e of casters) {
    const p = G.players[e.owner];
    if (A.cd && abilityLeft(e, key) > 0) continue;
    if (A.target && A.range && Math.hypot(e.x - target.x, e.y - target.y) > A.range) { err = 'Out of range'; continue; }
    if (A.cost && !canAfford(p, A.cost)) { err = 'Not enough crystal'; continue; }
    switch (key) {
      case 'brace': case 'burrow':
        if (!e.braced && e.order && (e.order.type === 'move' || (key === 'burrow' && e.order.type === 'amove'))) e.order = null;   // digging in ends the trip
        if (!e.braced && e.order) e.order.dug = true;      // braced on purpose under this order: hold until told otherwise
        e.switchT = A.switchTime; e.switchKind = 'brace'; e.moving = false;
        break;
      case 'anchor':
        if (e.kind === 'unit') {
          const m = e.def.radius + 20;
          if (!roomFor(e.def.deploysTo, e.x, e.y) || e.x < m || e.y < m || e.x > G.size - m || e.y > G.size - m) { err = 'No room to anchor here'; continue; }
          const sunErr = sunError(e.def.deploysTo, e.x, e.y, e); if (sunErr) { err = sunErr; continue; }
          const capErr = incomeError(e.owner, e.def.deploysTo, e); if (capErr) { err = capErr; continue; }
          setOrder(e, null); e.switchT = A.anchorTime;
        } else {
          if(e.job||e.mega){err='Finish or cancel active projects first. Megastructures cannot move.';continue;}
          e.loop=null;while (e.queue.length) cmdCancelLast(e);
          e.switchT = A.weighTime;
        }
        e.switchKind = 'anchor'; e.switchTotal = e.switchT;
        break;
      case 'overcharge':
        e.boostUntil = G.time + A.dur; e.darkUntil = G.time + A.dur + A.dark;
        addFx('ring', e.x, e.y, { size: e.def.field, life: 0.8, color: '#78ffdc' });
        break;
      case 'bulkheads':
        for (const b of G.ents) if (b.owner === e.owner && b.kind === 'building' && dist(b, e) <= A.radius) b.guardUntil = G.time + A.dur;
        addFx('ring', e.x, e.y, { size: A.radius, life: 0.8, color: '#7fd4ff' });
        break;
      case 'slipstream':
        for (const u of G.ents) if (u.owner === e.owner && u.kind === 'unit' && dist(u, e) <= A.radius) { u.hasteUntil = G.time + A.dur; u.offUntil = Math.max(u.offUntil, G.time + A.dur); }
        addFx('ring', e.x, e.y, { size: A.radius, life: 0.8, color: '#7fd4ff' });
        break;
      case 'gorge':
        if (!e.host) { err = 'Nothing left to eat'; continue; }
        e.gorgeUntil = G.time + A.dur;
        break;
      case 'barrage':
        for (let i = 0; i < A.count; i++) {
          const a = G.rand() * 6.2832, r = i ? Math.sqrt(G.rand()) * A.spread : 0;
          addBlast({ x: target.x + Math.cos(a) * r, y: target.y + Math.sin(a) * r, r: A.radius, dmg: A.dmg, owner: e.owner, vsStation: A.vsStation, kind: 'meteor', t: 1.4 + i * 0.22 });
        }
        addFx('laser', e.x, e.y, { x2: target.x, y2: target.y, color: '#ffd27a', life: 0.4 });
        break;
      case 'broadside':
        e.frenzyUntil = G.time + A.dur;
        break;
      case 'devour': {
        let best = null, bd = A.range + e.r;
        for (const a of near(e.x, e.y, A.range + e.r + 60)) { if (a.kind !== 'asteroid' || a.type === 'iridium' || a.host || a.held) continue; const dd = dist(a, e); if (dd < bd) { bd = dd; best = a; } }
        if (!best) { err = 'No free asteroid in reach'; continue; }
        addFx('laser', e.x, e.y, { x2: best.x, y2: best.y, color: '#78ffdc', life: 0.4, wide: true });
        kill(best); e.hp = Math.min(e.maxHp, e.hp + A.heal);
        break;
      }
      case 'sow': {
        const m = spawn('unit', 'driftmine', e.owner, e.x - Math.cos(e.angle) * (e.r + 8), e.y - Math.sin(e.angle) * (e.r + 8));
        m.dieAt = G.time + m.def.life; m.revealUntil = G.time + 1.5;
        break;
      }
      case 'becalm':
        for (const o of near(target.x, target.y, A.radius + 40)) if (o.kind === 'unit' && o.owner >= 0 && o.owner !== e.owner && Math.hypot(o.x - target.x, o.y - target.y) <= A.radius + o.r) o.slowUntil = G.time + A.dur;
        addFx('laser', e.x, e.y, { x2: target.x, y2: target.y, color: '#9fd8ff', life: 0.35 });
        addFx('ring', target.x, target.y, { size: A.radius, life: 1.0, color: '#9fd8ff', shrink: true });
        break;
      case 'detonate':
        if (!e.armT) { e.armT = e.def.armTime; setOrder(e, null); }
        break;
    }
    if (A.cost) pay(p, A.cost);
    if (A.cd) e.abReady[key] = G.time + A.cd;
    done++;
  }
  return done ? null : err;
}

function finishSwitch(e) {
  const kind = e.switchKind; e.switchKind = null; e.switchT = 0;
  if (kind === 'brace') e.braced = !e.braced;
  else if (kind === 'anchor') {
    if (e.kind === 'unit') {
      if (!roomFor(e.def.deploysTo, e.x, e.y)) { if (e.owner === G.human) say('No room to anchor here'); return; }
      const sunErr = sunError(e.def.deploysTo, e.x, e.y, e) || incomeError(e.owner, e.def.deploysTo, e); if (sunErr) { if (e.owner === G.human) say(sunErr); return; }
      morph(e, 'building', e.def.deploysTo);
      if (e.owner === G.human) say(e.def.name + ' anchored');
    } else morph(e, 'unit', e.def.packsTo);
  }
}
// turn a station-ship into its anchored station or back, keeping its identity, health and cooldowns
function morph(e, kind, type) {
  const frac = e.hp / e.maxHp;
  e.kind = kind; e.type = type; e.def = kind === 'unit' ? UNITS[type] : BUILDINGS[type];
  e.r = e.def.radius; e.maxHp = e.def.hp;
  if(kind==='building'&&e.tier)applyTier(e);
  e.hp = e.maxHp * frac; e.aim = null; e.cd = 0;
  if (kind === 'unit') setUnitFields(e); else { setBuildingFields(e, true); G.drops = null; }
  e.linked = false; e.researchRate = 0;
  e.powered = true;          // shield strength and its collapse timer carry over a re-anchor
}

const speedOf = u => Math.min(u.def.speed,u.fleeUntil>G.time?Infinity:(u.marchSpeed??Infinity)) * (u.pulseUntil>G.time?0:1)*(u.driveOut>G.time?.45:1)*(u.accelerated>G.time?1.38:1)*(u.refit==='siege'?.75:1)* (u.hasteUntil > G.time ? ABILITIES.slipstream.speed : 1) * (u.slowUntil > G.time ? ABILITIES.becalm.slow : 1);
const rangeOf = e => (e.def.range+(e.refit==='siege'?320:0)) * (e.braced && !e.def.ambush ? ABILITIES.brace.rangeMult : 1);
function takenMult(t) {
  let m = 1;
  if (t.braced && !t.def.ambush) m *= ABILITIES.brace.taken;
  if (t.markedUntil > G.time) m *= t.markMult;
  if (t.kind === 'unit' && G.clouds.length && inCloud(t)) m *= CLOUD.cover;
  if (t.guardUntil > G.time) m *= 0.5;
  if (t.switchT > 0 && t.switchKind === 'anchor') m *= ABILITIES.anchor.taken;
  if (t.gorgeUntil > G.time) m *= ABILITIES.gorge.taken;
  return m;
}

/* ---------------- lookups ---------------- */

function nearestAsteroid(pos, type, maxDist) {
  let best = null, bd = maxDist || Infinity;
  for (const e of G.ents) {
    if (e.kind !== 'asteroid' || e.dead || (type && e.type !== type) || !minable(e)) continue;
    const d = dist(pos, e); if (d < bd) { bd = d; best = e; }
  }
  return best;
}
const isDropoff = e => e.kind === 'building' && e.built && !e.dead && e.def.dropoff && e.powered && !(e.switchT > 0);
function nearestDropoff(u) {
  if (!G.drops) G.drops = G.ents.filter(e => e.kind === 'building' && e.def.dropoff);     // remade when a station appears or a ship anchors
  let best = null, bd = Infinity;
  for (const e of G.drops) {
    if (e.owner !== u.owner || !isDropoff(e)) continue;
    const d = dist(u, e); if (d < bd) { bd = d; best = e; }
  }
  return best;
}
const ACQ = [], SEP = [], STEER = [];          // scratch arrays for near(): acquire, separate and moveTo
function acquire(e, range) {
  if(e.jammed)range*=.55;
  let best = null, bs = Infinity;
  for (const o of near(e.x, e.y, range + 60, ACQ)) {
    if (o.owner < 0 || o.owner === e.owner || o.dead) continue;
    const dx = e.x - o.x, dy = e.y - o.y, lim = range + o.r;
    if (dx * dx + dy * dy > lim * lim * 1.000001) continue;          // clearly out of range: skip the square root
    if (hiddenFrom(o, e)) continue;
    const d = dist(e, o) - o.r; if (d > range || d < (e.def.minRange || 0)) continue;
    const s = d + ((o.def.dmg || o.echo) && !o.def.lowThreat ? 0 : 250);       // shoot back at real threats first
    if (s < bs) { bs = s; best = o; }
  }
  return best;
}

/* ---------------- movement ---------------- */

function turnTo(u, a, dt) {
  const d = ((a - u.angle + Math.PI * 3) % (Math.PI * 2)) - Math.PI, rate = (u.braced ? 4.5 : 9) * dt;
  u.angle += clamp(d, -rate, rate);
}
// Unstick rule. A ship that makes no headway for a second and a half picks one side and follows the edge of whatever is
// in its way (two touching rocks, a station beside a rock, a whole arc of them) until it has a clear run at its goal
// again and is closer to it than where it got stuck (m.hit); if that side is a dead end it tries the other. u.mv.jam counts the times it got stuck since it last got closer.
function detourSide(u, x, y, d) {
  let m = u.mv;
  if (!m) m = u.mv = { tx: x, ty: y, best: d, since: G.time, cx: u.x, cy: u.y, ct: G.time, last: G.time, slow: 0, jam: 0, side: 0, hit: 0, pref: u.id & 1 ? 1 : -1 };
  else if (G.time - m.last > 0.25) { m.tx = x; m.ty = y; m.best = d; m.since = m.ct = G.time; m.cx = u.x; m.cy = u.y; m.slow = 0; m.jam = 0; m.side = 0; }
  else if (Math.abs(x - m.tx) + Math.abs(y - m.ty) > 80) { m.tx = x; m.ty = y; m.best = m.hit = d; m.since = G.time; m.jam = 0; }       // new goal, or the target moved on
  m.last = G.time;
  if (d < m.best - 30) { m.best = d; m.since = G.time; m.jam = 0; }
  if (G.time - m.ct >= 0.75) {
    m.slow = Math.hypot(u.x - m.cx, u.y - m.cy) < speedOf(u) * 0.22 ? m.slow + 1 : 0;
    m.cx = u.x; m.cy = u.y; m.ct = G.time;
    if (m.slow >= 2) { m.slow = 0; m.jam++; if (m.side) m.pref = -m.pref; else m.hit = d; m.side = m.pref; }
  }
  return m.side;
}
// a move order ends where the ship cannot get any closer: blocked right beside its spot, boxed in, or after a long way round that led nowhere
function jammed(u, o) {
  const m = u.mv;
  if (!m || m.last !== G.time || !m.jam) return false;
  return m.jam >= 6 || (m.jam >= 2 && Math.hypot(o.x - u.x, o.y - u.y) < u.r + 100) || (G.time - m.since) * u.def.speed > 3200;
}
const WALL = { x: [], y: [], c: [] };          // scratch: the obstacles a detouring ship is touching
// Local A* only when a solid blocks the approach. Inflate every obstacle by
// the ship's radius and test whole edges so diagonal steps cannot cut corners.
function navClear(a,b,solids,pad) {
  const dx=b.x-a.x,dy=b.y-a.y,len=dx*dx+dy*dy||1;
  for(const o of solids){
    const x=o.x-a.x,y=o.y-a.y,dot=x*dx+y*dy;
    if(dot<=0)continue; // allow a ship touching a hull to move away
    const k=Math.min(1,dot/len),rx=x-dx*k,ry=y-dy*k,r=o.r+pad;
    if(rx*rx+ry*ry<r*r)return false;
  }
  return true;
}
function planDetour(u,goal,solids) {
  const pad=u.r+5,step=28,limit=16,width=2*limit+1;
  const start={x:u.x,y:u.y,i:0,j:0,g:0,f:0},open=[start],best=new Map([[0,0]]);
  for(let count=0;open.length && count<(u.r>=30?480:160);count++){
    let k=0;
    for(let n=1;n<open.length;n++)if(open[n].f<open[k].f)k=n;
    const a=open[k];open[k]=open[open.length-1];open.pop();
    if(a.g>best.get(a.i*width+a.j))continue;
    if(navClear(a,goal,solids,pad)){
      // String-pull the grid path into a few unobstructed legs.
      const path=[];
      for(let p=a;p!==start;){
        path.unshift({x:p.x,y:p.y});
        let prev=p.prev;
        while(prev.prev && navClear(prev.prev,p,solids,pad))prev=prev.prev;
        p=prev;
      }
      return path;
    }
    for(let di=-1;di<=1;di++)for(let dj=-1;dj<=1;dj++){
      const i=a.i+di,j=a.j+dj,key=i*width+j,g=a.g+step*(di&&dj?Math.SQRT2:1);
      if(Math.abs(i)>limit||Math.abs(j)>limit||best.get(key)<=g)continue;
      const x=start.x+i*step,y=start.y+j*step;
      if(x<5||y<5||x>G.size-5||y>G.size-5||!navClear(a,{x,y},solids,pad))continue;
      best.set(key,g);
      open.push({x,y,i,j,g,f:g+dist({x,y},goal),prev:a});
    }
  }
  return []; // retain wall-following for sealed or very large fields
}
function waypoint(u,x,y,ignoreId){
  let n=u.nav;
  if(!n||n.id!==ignoreId||Math.hypot(n.x-x,n.y-y)>48)
    n=u.nav={x,y,id:ignoreId,path:[],check:0};
  if(n.path.length && dist(u,n.path[0])<2){n.path.shift();n.check=0;}
  if(G.time>=n.check){
    const solid=o=>o.kind!=='unit'&&!isScrap(o)&&o.id!==ignoreId&&Math.hypot(x-o.x,y-o.y)>o.r+u.r+5;
    const goal={x,y},leg=n.path[0]||goal;
    const close=near(u.x,u.y,245,STEER).filter(solid);
    if(!navClear(u,leg,close,u.r+3)){
      // Stagger searches for large fleets. Local steering still runs between searches.
      if(G.navBudget===0){n.check=G.time+.03*(1+u.id%5);return;}
      if(G.navBudget>0)G.navBudget--;
      const obstacles=near(u.x,u.y,620,STEER).filter(solid);
      n.path=planDetour(u,goal,obstacles);
      n.check=G.time+(n.path.length ? .3 : 1.2);
    }else n.check=G.time+.3;
  }
  return n.path[0];
}
// returns true once the unit is within `stop` of the point
function moveTo(u, x, y, dt, stop, ignoreId) {
  let dx = x - u.x, dy = y - u.y;
  const d = Math.hypot(dx, dy);
  if (d <= (stop || 3)) { u.nav=null; u.moving = false; return true; }
  const via=waypoint(u,x,y,ignoreId);
  if(via){
    const vx=via.x-u.x,vy=via.y-u.y,k=Math.min(1,speedOf(u)*dt/(Math.hypot(vx,vy)||1));
    u.x+=vx*k;u.y+=vy*k;u.moving=true;
    turnTo(u,Math.atan2(vy,vx),dt);
    detourSide(u,x,y,d);
    return false;
  }
  dx /= d; dy /= d;
  const side = detourSide(u, x, y, d), gx = dx, gy = dy;
  let nw = 0, blocked = false;
  // steer around stations and asteroids
  for (const ob of near(u.x, u.y, side ? 240 : 140, STEER)) {
    if (ob.kind === 'unit' || ob.id === ignoreId || isScrap(ob)) continue;
    const ox = ob.x - u.x, oy = ob.y - u.y, od = Math.hypot(ox, oy) || 1, clear = od - ob.r - u.r;
    if (side) {
      if (clear < 34) { WALL.x[nw] = ox / od; WALL.y[nw] = oy / od; WALL.c[nw++] = clear; }
      const al = ox * gx + oy * gy;              // is it on the straight run toward the goal?
      if (al > 0 && al < Math.min(d, 200) + ob.r && Math.abs(ox * gy - oy * gx) < ob.r + u.r + 2 && Math.hypot(x - ob.x, y - ob.y) >= ob.r + u.r + 8) blocked = true;
    }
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
  if (side && !blocked && d < u.mv.hit - 10) u.mv.side = 0;             // a clear run at the goal from closer than before: the detour is over
  else if (side && nw) {
    // follow the edge of the nearest obstacle on the chosen side; where that leads into another one it touches, follow that one
    let k = 0;
    for (let i = 1; i < nw; i++) if (WALL.c[i] < WALL.c[k]) k = i;
    for (let n = 0; n < 3; n++) {
      const tx = -WALL.y[k] * side, ty = WALL.x[k] * side;
      let into = -1, most = 0.15;
      for (let i = 0; i < nw; i++) { if (i === k || WALL.c[i] > 6) continue; const a = tx * WALL.x[i] + ty * WALL.y[i]; if (a > most) { most = a; into = i; } }
      if (into < 0) break;
      k = into;
    }
    const out = clamp((8 - WALL.c[k]) / 8, -1, 1) * 0.6;       // keep a few px off it
    dx = -WALL.y[k] * side - WALL.x[k] * out; dy = WALL.x[k] * side - WALL.y[k] * out;
    const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
  }
  const step = Math.min(speedOf(u) * dt, d);
  u.x += dx * step; u.y += dy * step; u.moving = true;
  turnTo(u, Math.atan2(dy, dx), dt);
  return false;
}

function separate(u) {
  const busyMiner = u.order && (u.order.type === 'harvest' || u.order.type === 'return');
  for (const o of near(u.x, u.y, u.r + 90, SEP)) {
    if (o === u || isScrap(o)) continue;
    let dx = u.x - o.x, dy = u.y - o.y;
    const rr = u.r + o.r;
    if (dx * dx + dy * dy > rr * rr * 1.000001) continue;           // clearly apart: skip the square root
    let d = Math.hypot(dx, dy);
    const over = rr - d;
    if (over <= 0) continue;
    if (d < 0.01) { dx = G.rand() - 0.5; dy = G.rand() - 0.5; d = Math.hypot(dx, dy) || 1; }
    if (o.kind === 'unit') {
      if (busyMiner || (o.order && (o.order.type === 'harvest' || o.order.type === 'return'))) continue;
      // Friendly ships yield to larger hulls. Head-on traffic slides to
      // opposite sides instead of pushing along the same line forever.
      const allied=u.owner===o.owner, fixed=u.braced||u.switchT>0;
      const w=fixed ? 0 : o.braced||o.switchT>0 ? 1 : allied ? o.r/rr : .5;
      if(allied && u.moving && o.moving && Math.cos(u.angle-o.angle)<-.7){
        const slide=Math.min(over,2)*w;
        u.x-=dy/d*slide;u.y+=dx/d*slide;
      }
      u.x += dx / d * over * w; u.y += dy / d * over * w;
    } else {
      u.x += dx / d * over; u.y += dy / d * over;
    }
  }
  u.x = clamp(u.x, 5, G.size - 5); u.y = clamp(u.y, 5, G.size - 5);
}

/* ---------------- combat ---------------- */

const isWorker = e => e.kind === 'unit' && (e.def.carry || e.def.builder);
function fire(src, t, rate) {
  if(src.gunOut>G.time||src.boarding)return;
  const d = src.def;
  src.port=(src.port||0)+1;
  const concealed=hidden(src);src.firedAt=G.time;src.revealUntil=G.time+HIDE.shown;
  src.heat=Math.min(1.6,Math.max(0,(src.heat||0)-(G.time-(src.hotAt||0))*.34)+.27);src.hotAt=G.time;
  src.cd = d.cooldown / (rate || 1)*(src.delayed>G.time?1.55:1)*(src.refit==='siege'?1.35:1); src.aim = t.id;
  if(src.heat>1.25)src.cd*=1.28;
  if (d.weapon === 'fuse') { if (!src.armT) src.armT = d.armTime; return; }
  if (src.frenzyUntil > G.time) src.cd /= ABILITIES.broadside.rate;
  const amb = d.ambush && concealed ? d.ambush : 1;                  // first volley from hiding

  const hitDmg = o => d.dmg * (1+.06*(src.rank||0)+.05*(G.players[src.owner].archives||0)) * amb * (d.vsWorker && isWorker(o) ? d.vsWorker : 1) * (d.vsStation && o.kind === 'building' ? d.vsStation : 1) * (d.vsHeavy && o.kind === 'unit' && o.def.supply >= 4 ? d.vsHeavy : 1);
  const dmg = hitDmg(t);
  if (d.weapon === 'laser') {
    const targets = [t];
    if (d.salvo) {                                 // several beams, each at a different target in range
      const others = near(src.x, src.y, d.range + 60).filter(o => o !== t && o.owner >= 0 && o.owner !== src.owner && !hiddenFrom(o, src) && dist(src, o) - o.r <= d.range);
      others.sort((a, b) => dist(src, a) - dist(src, b));
      for (const o of others) { if (targets.length >= d.salvo) break; targets.push(o); }
    }
    let port=src.port;
    for (const o of targets) {
      addFx('laser', src.x, src.y, { port:port++, x2: o.x, y2: o.y, color: G.players[src.owner].color, life: d.lifesteal || d.supreme || src.type==='harpooner' ? .32 : .17, wide: d.supreme, source:src.type, srcId:src.id, target:o.id, faction:d.faction, drain:!!d.lifesteal });
      const dealt = damage(o, hitDmg(o), src) || 0;                      // hull damage actually done
      if (d.lifesteal) src.hp = Math.min(src.maxHp, src.hp + dealt * d.lifesteal);
    }
  } else {
    addFx('muzzle',src.x,src.y,{source:src.type,faction:d.faction,weapon:d.weapon,srcId:src.id,port:src.port,life:d.supreme?.23:.125});
    G.shots.push({ port:src.port,penetration:src.refit==='lance'?.4:0,source:src.type, faction:d.faction, ox:src.x, oy:src.y, x: src.x, y: src.y, tid: t.id, speed: d.shotSpeed, dmg, owner: src.owner, srcId: src.id, kind: d.weapon, tx: t.x, ty: t.y, splash: d.splash || 0 });
  }
}
/* ---- shield generators: a bubble soaks up damage for everything of its owner inside, then collapses and reboots ---- */
const shieldUp = s => s.built && !s.dead && s.powered && !(s.switchT > 0) && !s.ion && s.shieldHp > 0;
function updateShields(dt) {
  const sh = G.shields || (G.shields = []); sh.length = 0;
  for (const e of G.ents) if (e.kind === 'building' && e.def.shield && !e.dead) sh.push(e);
  for (const s of G.shields) {
    const S = s.def.shield;
    if (s.shieldHp === undefined) { s.shieldHp = 0; s.shieldDownUntil = 0; s.shieldHit = -99; s.wasBuilt = false; }
    if (!s.built) continue;
    if (!s.wasBuilt) { s.wasBuilt = true; s.shieldHp = S.hp; }          // comes online at full strength
    if(!s.powered||s.ion||s.switchT>0)continue;
    if (s.shieldHp <= 0) { if (G.time >= s.shieldDownUntil && s.powered) { s.shieldHp = S.hp * 0.5; addFx('ring', s.x, s.y, { size: S.radius, life: 0.6, color: '#7fd4ff' }); } }
    else if (G.time - s.shieldHit > S.delay) s.shieldHp = Math.min(S.hp, s.shieldHp + S.regen * dt*(s.eclipsed?.5:1)*(G.players[s.owner].redirect?.55:s.def.faction==="marrow"?1.3:1));
  }
  if(G.front)for(const s of sh)shareShield(s,dt);
}
function shieldFor(t) {
  let best = null;
  for (const s of G.shields || []) {
    if (s.owner !== t.owner || !shieldUp(s) || dist(s, t) > s.def.shield.radius) continue;
    if (!best || s.shieldHp > best.shieldHp) best = s;
  }
  return best;
}
function damage(t, amt, src, pierce, impact=src) {
  if(t.dead)return;
  if(t.kind==='asteroid'){
    if(!bareRock(t))return;
    t.hp-=amt;t.lastHit=G.time;
    if(t.hp<=0)kill(t);
    else addFx('spark',t.x,t.y,{life:.22,color:'#bed4ee'});
    return;  // no lifesteal or kill credit from terrain
  }
  const sh = pierce ? null : shieldFor(t);
  if (sh) {
    const bypass=(impact?.penetration??(src?.refit==='lance'?.4:0))*amt;
    amt-=bypass;
    let layers=0;
    for(const s of G.shields)if(s!==sh&&s.owner===sh.owner&&shieldUp(s)&&dist(s,t)<=s.def.shield.radius)layers++;
    amt*=1-(sh.def.faction==='charter'?.38:.26)*layers/(layers+1);
    const dx=(impact?.x??t.x)-t.x,dy=(impact?.y??t.y)-t.y,d=Math.hypot(dx,dy);
    const vx=d?dx/d:1,vy=d?dy/d:0,px=t.x-sh.x,py=t.y-sh.y,k=px*vx+py*vy;
    const radius=sh.def.shield.radius,run=Math.sqrt(Math.max(0,k*k+radius*radius-px*px-py*py))-k;
    sh.impact=[(px+vx*run)/radius,(py+vy*run)/radius];
    if(G.front)amt*=shieldFactor(sh);
    const soak = Math.min(sh.shieldHp, amt);
    const owner=G.players[sh.owner];
    if(owner.tech?.has('reclaim')){
      const second=Math.floor(G.time);
      if(sh.recoveredAt!==second){sh.recoveredAt=second;sh.recovered=0;}
      const gain=Math.min(3-sh.recovered,.05*soak);owner.res.crystal+=gain;sh.recovered+=gain;
    }
    sh.shieldHp -= soak; sh.shieldHit = G.time; amt = amt-soak+bypass;
    if (sh.shieldHp <= 0) {
      sh.shieldDownUntil = G.time + sh.def.shield.down*(G.players[sh.owner].tech?.has('restart')?.7:1);
      addFx('ring', sh.x, sh.y, { size: sh.def.shield.radius, life: 0.7, color: '#ff8a7a', shrink: true,cue:'collapse' });
      if (sh.owner === G.human) say('A shield has collapsed!');
    }
    if (amt <= 0) {
      const a = Math.atan2(sh.impact[1],sh.impact[0]);
      if (G.rand() < 0.5) addFx('spark', sh.x + Math.cos(a) * sh.def.shield.radius, sh.y + Math.sin(a) * sh.def.shield.radius, { life: 0.3, color: '#7fd4ff',cue:'shield' });
      return;
    }
  }
  if(impact)t.wound=Math.atan2(impact.y-t.y,impact.x-t.x)-t.angle;
  const dealt = Math.min(t.hp, amt * takenMult(t));
  t.hp -= amt * takenMult(t); t.lastHit = G.time;
  if(G.front&&impact)componentHit(t,dealt);
  addFx('hit', t.x + (G.rand() - 0.5) * t.r, t.y + (G.rand() - 0.5) * t.r, { life: 0.25 });
  const p = G.players[t.owner];
  if (p && (t.kind === 'building' || !t.def.dmg)) {
    if (p.id === G.human && (!p.alert || G.time - p.alert.time > 12)) say('Your forces are under attack!');
    p.alert = { x: t.x, y: t.y, time: G.time };
  }
  if (t.hp <= 0) { if(src?.kind==="unit"&&src.owner!==t.owner){src.kills=(src.kills||0)+1;src.rank=Math.min(3,Math.floor(src.kills/3));} kill(t); return dealt; }
  if (src && !src.dead && t.kind === 'unit' && t.def.dmg && t.def.weapon !== 'fuse' && !t.order && !t.route && !t.braced) t.order = { type: 'attack', target: src.id, auto: true };
  return dealt;
}
// mode: undefined = explode and leave a wreck, 'nowreck' = explode only, 'quiet' = just vanish
function kill(e, mode) {
  if (e.dead) return;
  e.dead = true; G.byId.delete(e.id);
  if (e.kind === 'asteroid') {
    if(mode!=='quiet'&&['basalt','ore','crystal','iridium'].includes(e.type)){
      const scale=e.type==='basalt'?1:(MODEL_SCALE[e.type]||1)*(.6+.4*clamp(e.amount/(e.maxAmount||1),0,1));
      addFx('shatter',e.x,e.y,{id:e.id,rock:e.type,radius:e.r,spin:e.spin,size:e.r*scale,life:1.54});
    }
    const b = e.host && getEnt(e.host);
    if (b) { b.host = null; b.husk = true; }
    return;
  }
  if (e.kind === 'building' && e.host) { const a = getEnt(e.host); if (a) a.host = null; }
  if (mode === 'quiet') return;
  e.exploded=true;
  if(e.carrier)for(const id of e.wing){const v=getEnt(id);if(v)kill(v,'quiet');}
  if(e.kind==='unit'&&e.def.supply>=4){
    addFx('escape',e.x,e.y,{size:e.r,angle:e.angle,life:3,faction:e.def.faction});
    for(let i=1;i<=(e.def.supreme?3:1);i++){
      const a=e.angle+i*2.4;
      addBlast({t:.55*i,x:e.x+Math.cos(a)*e.r*.9,y:e.y+Math.sin(a)*e.r*.9,r:e.r*1.55,dmg:e.def.supreme?95:38,owner:e.owner,kind:'rupture'});
    }
  }
  if(e.type==='reactor'&&(e.boostUntil>G.time||e.oc))addBlast({x:e.x,y:e.y,r:205,t:1.25,dmg:600,owner:-1,kind:'meteor'});
  if(e.def.supreme||e.mega||e.def.supply>=4)addFx('breakup',e.x,e.y,{size:e.r,life:4.5,capital:!!e.def.supreme,faction:e.def.faction});
  addFx('explosion', e.x, e.y, { size: e.r, life: 0.5 + e.r / 60,capital:!!e.def.supreme });
  if (e.def.deathBlast && mode !== 'nowreck') addBlast({ x: e.x, y: e.y, r: e.def.deathBlast.r, dmg: e.def.deathBlast.dmg, owner: e.owner, t: 1.5, kind: 'meteor' });
  const ore = ((e.def.cost || {}).ore || 0) / (e.def.count || 1);
  if (mode !== 'nowreck' && ore >= 100 && !e.def.needsHost) {
    const w = spawn('asteroid', 'wreck', -1, e.x, e.y);
    w.restore=!!e.def.dmg;w.from=e.type;
    w.amount = w.maxAmount = Math.round(ore * WRECK_VALUE); w.decayAt = G.time + WRECK_LIFE;
    if(e.kind==='unit'&&e.def.supply>=4){
      w.decayAt=G.time+420;
      const total=w.amount;w.amount=w.maxAmount=Math.ceil(total*.6);
      let left=total-w.amount;
      for(const side of [-1,1]){
        const a=e.angle+side*.86,d=e.r*1.8;
        const piece=spawn('asteroid','wreck',-1,clamp(e.x+side*Math.cos(a)*d,10,G.size-10),clamp(e.y+side*Math.sin(a)*d,10,G.size-10),makeRng(e.id+side));
        piece.amount=piece.maxAmount=side===1?left:Math.floor(left/2);left-=piece.amount;
        piece.decayAt=w.decayAt;piece.r*=.65;
      }
    }
  }
}
// approach a target and shoot it
function engage(u, t, dt) {
  if (u.def.braceOnly) {                           // artillery: brace by itself in range, pack up when the target leaves
    const dd = dist(u, t) - t.r, R = u.def.range * ABILITIES.brace.rangeMult;
    if (!u.braced) { if (dd > R * 0.92) moveTo(u, t.x, t.y, dt, 0, t.id); else { u.moving = false; cmdAbility([u], 'brace'); } return; }
    if (dd > R + 20) { cmdAbility([u], 'brace'); return; }
    if (dd < u.def.minRange) {                     // too close to shell: look for something farther away
      u.moving = false;
      if (u.order && u.order.auto) u.order = null; else if (u.order && u.order.type === 'amove') u.order.tid = 0;
      return;
    }
  }
  const d = dist(u, t) - t.r;
  if (d > rangeOf(u)) { if (!u.braced) moveTo(u, t.x, t.y, dt, 0, t.id); }
  else {
    u.moving = false;
    turnTo(u, Math.atan2(t.y - u.y, t.x - u.x), dt);
    if (u.cd <= 0 && G.time >= u.offUntil) fire(u, t);
  }
}

/* delayed area blasts: Fuses, Slingstones and meteors. owner -1 hurts everyone. */
function addBlast(b) { b.total = b.t; G.blasts.push(b); }
function applyBlast(b) {
  if(b.weapon==='charter')addFx('laser',b.origin.x,b.origin.y,{x2:b.x,y2:b.y,color:'#adeaff',life:.85,wide:true});
  if(b.weapon==='marrow'&&!b.origin.dead)for(const a of near(b.x,b.y,b.r)){
    if(a.kind==='asteroid'&&!a.host&&!a.ember&&dist(a,b)<b.r){b.origin.hp=Math.min(b.origin.maxHp,b.origin.hp+350);kill(a);}
  }
  for (const e of near(b.x, b.y, b.r + 80)) {
    if(bareRock(e)&&b.owner>=0&&dist(e,b)<=b.r+e.r*.5)damage(e,b.dmg,null);
    if (e.kind === 'asteroid' || e.owner === b.owner) continue;
    if (dist(e, b) > b.r + e.r * 0.5) continue;
    damage(e, b.dmg * (e.kind === 'building' ? (b.vsStation || 1) : 1), null);
  }
  addFx('explosion', b.x, b.y, { size: b.r * 0.55, life: 0.6,capital:b.origin?.type==='sovereign'||b.r>=120 });
  addFx('ring', b.x, b.y, { size: b.r, life: 0.5, color: '#ffd27a' });
}
function updateBlasts(dt) {
  // A reactor chain gets a fresh warning interval at each hop.
  const count=G.blasts.length;
  for(let i=0;i<count;i++){
    const b=G.blasts[i];
    if ((b.t -= dt) <= 0) { b.done = true; applyBlast(b); }
  }
  G.blasts = G.blasts.filter(b => !b.done);
}

/* ---------------- per-entity updates ---------------- */

function updateUnit(u, dt) {
  u.cd = Math.max(0, u.cd - dt);
  u.moving = false;
  const d = u.def;
  if(u.boarding)return;
  if (u.armT > 0) {                               // a Fuse counting down
    if ((u.armT -= dt) <= 0) {
      applyBlast({ x: u.x, y: u.y, r: d.blastR, dmg: d.dmg, owner: u.owner, vsStation: d.vsStation });
      kill(u, 'quiet');
    }
    return;
  }
  if (u.switchT > 0) { if ((u.switchT -= dt) <= 0) finishSwitch(u); return; }
  if(u.dodge){
    const q=u.dodge,k=Math.min(1,dt/Math.max(dt,q.until-G.time+dt));
    u.x+=(q.x-u.x)*k;u.y+=(q.y-u.y)*k;u.moving=true;
    if(G.time>=q.until)u.dodge=null;
    return;
  }
  const o = u.order;
  if (!o&&u.route)return;
  if (!o) {
    if (d.dmg && d.weapon !== 'fuse' && (u.acqT -= dt) <= 0) {
      u.acqT = 0.3;
      const t = acquire(u, u.braced ? rangeOf(u) : (u.engageRange||(u.refit==='siege'?rangeOf(u):d.sight * 0.85)));
      if (t) u.order = { type: 'attack', target: t.id, auto: true, hx: u.x, hy: u.y };
    }
    return;
  }
  switch (o.type) {
    case 'move':
      if (u.braced) { cmdAbility([u], d.ambush ? 'burrow' : 'brace'); break; }      // a move order un-braces first
      // A normal move keeps its destination. Scan only when the gun is ready.
      if (d.dmg && !d.braceOnly && d.weapon !== 'fuse' && G.time >= u.offUntil &&
          (u.acqT -= dt) <= 0 && u.cd <= 0) {
        u.acqT = 0.18;
        const t = acquire(u, rangeOf(u));
        if (t) fire(u, t);
      }
      if (moveTo(u, o.x, o.y, dt) || jammed(u, o)) u.order = null;
      break;
    case 'amove': {
      if (!d.dmg) {                                 // unarmed support ships stay just behind the fighting
        if ((u.acqT -= dt) <= 0) { u.acqT = 0.3; o.hold = !!acquire(u, 320); }
        if (!o.hold && (moveTo(u, o.x, o.y, dt) || jammed(u, o))) u.order = null;
        break;
      }
      if ((u.acqT -= dt) <= 0) { u.acqT = 0.3; const t = acquire(u, u.braced ? rangeOf(u) : (u.engageRange||(u.refit==='siege'?rangeOf(u):d.sight * 0.85))); o.tid = t ? t.id : 0; }
      const t = o.tid && getEnt(o.tid);
      if(t&&!hiddenFrom(t,u)&&(!u.route||segDist(t.x,t.y,u.route.from.x,u.route.from.y,u.route.to.x,u.route.to.y)<(u.engageRange||d.sight)))engage(u,t,dt);
      else if (u.braced && (d.braceOnly || d.ambush || !o.dug)) cmdAbility([u], d.ambush ? 'burrow' : 'brace');      // artillery and Lurks pack up by themselves; others when the order came after they braced
      else if (!u.braced && (moveTo(u, o.x, o.y, dt) || jammed(u, o))) u.order = null;
      break;
    }
    case 'attack': {
      const t = getEnt(o.target);
      if (!t || !d.dmg || (t.type==='basalt'&&!bareRock(t)) || hiddenFrom(t, u)) { u.order = null; break; }       // a target that hides is lost
      if (o.auto && dist(u, t) - t.r > (u.braced ? rangeOf(u) : Math.max(d.sight * 1.4,rangeOf(u)))) { u.order = null; break; }
      if (u.braced && !o.auto && !o.dug && !d.braceOnly && dist(u, t) - t.r > rangeOf(u)) { cmdAbility([u], d.ambush ? 'burrow' : 'brace'); break; }   // ordered onto something out of reach: un-brace and go
      engage(u, t, dt);
      break;
    }
    case 'harvest': {
      if (u.carry > 0) { u.order = { type: 'return', back: o.target, rtype: o.rtype, x: o.x, y: o.y }; break; }
      let a = getEnt(o.target);
      if (a && !minable(a)) a = null;
      if (!a) {
        a = nearestAsteroid(o, o.rtype, 700) || nearestAsteroid(o, null, 700);
        if (!a) { u.order = u.carry ? { type: 'return' } : null; break; }
        o.target = a.id; o.rtype = a.type; o.x = a.x; o.y = a.y; o.phase = 'go';
      }
      if (o.phase === 'go') {
        if (moveTo(u, a.x, a.y, dt, a.r + u.r + 6, a.id)) {
          if (dist(u, a) <= a.r + u.r + 14) { o.phase = 'mine'; o.t = 0; break; }
          // stopped against something else lying next to the rock: mine that instead if it is the same stuff, else slide round it
          let ob = null, od = 1e9;
          for (const e of near(u.x, u.y, 140)) {
            if (e.kind === 'unit' || e === a || e.dead || isScrap(e)) continue;
            const c = dist(u, e) - e.r; if (c < od) { od = c; ob = e; }
          }
          if (!ob) break;
          if (ob.kind === 'asteroid' && minable(ob) && ob.type === a.type && od <= u.r + 14) { o.target = ob.id; o.x = ob.x; o.y = ob.y; o.phase = 'mine'; o.t = 0; break; }
          let tx = -(ob.y - u.y), ty = ob.x - u.x; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
          if (tx * (a.x - u.x) + ty * (a.y - u.y) < 0) { tx = -tx; ty = -ty; }
          const step = speedOf(u) * dt;
          u.x += tx * step; u.y += ty * step; u.moving = true; turnTo(u, Math.atan2(ty, tx), dt);
        }
      } else {
        if (dist(u, a) > a.r + u.r + 14) { o.phase = 'go'; break; }      // the rock moved away
        o.t += dt;
        turnTo(u, Math.atan2(a.y - u.y, a.x - u.x), dt);
        if (G.rand() < dt * 6) addFx('spark', a.x + (u.x - a.x) * 0.6, a.y + (u.y - a.y) * 0.6, { life: 0.3, color: a.def.color });
        const salvage = a.def.gives && d.salvage ? d.salvage : 1;
        if (o.t >= (a.def.mineTime || d.mineTime) / salvage) {
          const amt = Math.min(a.def.load || d.carry, a.amount);
          a.amount -= amt; u.carry = amt; u.carryType = a.def.gives || a.type; u.carryMult = a.surgeUntil > G.time && a.type !== 'iridium' ? 2 : 1;
          if (a.amount <= 0) kill(a);
          u.order = { type: 'return', back: a.id, rtype: a.type, x: a.x, y: a.y };
        }
      }
      break;
    }
    case 'return': {
      const b = nearestDropoff(u);
      if (!b) { u.moving = false; break; }       // no usable drop-off right now: wait, and carry on when one is back
      if (moveTo(u, b.x, b.y, dt, b.r + u.r + 6, b.id)) {
        if (u.carry && (o.dock = (o.dock || 0) + dt) < UNLOAD_TIME) break;      // unloading takes a moment
        const p = G.players[u.owner];
        if (u.carry) p.res[u.carryType] += u.carry * p.gather * u.carryMult;
        u.carry = 0; u.carryMult = 1;
        u.order = o.back ? { type: 'harvest', target: o.back, phase: 'go', t: 0, rtype: o.rtype, x: o.x, y: o.y } : null;
      }
      break;
    }
    case 'build': {
      const bd = BUILDINGS[o.btype], p = G.players[u.owner];
      if (o.host) {                                // Marrow: burrow into the asteroid
        const a = getEnt(o.host);
        const capErr = incomeError(u.owner, o.btype, u);
        if (capErr || !a || !canHost(a) || (bd.needsSun && sunError(o.btype, a.x, a.y, u))) { u.order = null; pay(p, bd.cost, -1); if (u.owner === G.human) say(capErr || 'That asteroid is no longer free'); break; }
        if (moveTo(u, a.x, a.y, dt, a.r + u.r + 8, a.id)) {
          const b = spawn('building', o.btype, u.owner, a.x, a.y);
          b.hp = b.maxHp * 0.1; b.host = a.id; a.host = b.id;
          addFx('ring', a.x, a.y, { size: bd.radius + 10, life: 0.6, color: p.color });
          u.order = null; kill(u, 'quiet');        // the Grub becomes the station
        }
        break;
      }
      if (moveTo(u, o.x, o.y, dt, bd.radius + u.r + 12)) {
        u.order = null;                            // (cost already paid when the order was given)
        const capErr = incomeError(u.owner, o.btype, u);
        if (!capErr && roomFor(o.btype, o.x, o.y) && (!bd.needsField || fieldAt(u.owner, o.x, o.y)) && !sunError(o.btype, o.x, o.y, u)) {
          const b = spawn('building', o.btype, u.owner, o.x, o.y);
          b.hp = b.maxHp * 0.1;
          addFx('ring', o.x, o.y, { size: bd.radius, life: 0.6, color: p.color });
        } else {
          pay(p, bd.cost, -1);
          if (u.owner === G.human) say(capErr || 'Construction site is blocked');
        }
      }
      break;
    }
  }
}

function updateBuilding(b, dt) {
  const d = b.def, p = G.players[b.owner];
  if (!b.built) {
    b.progress += dt / d.buildTime;
    b.hp = Math.min(b.maxHp, b.hp + b.maxHp * 0.9 * dt / d.buildTime);
    if (b.progress >= 1) {
      b.built = true; b.progress = 1;
      if (b.owner === G.human) {
        say(d.name + ' complete');
        addFx('ring',b.x,b.y,{size:b.r*1.2,life:.52,color:p.color,cue:'complete'});
      }
    }
    return;
  }
  if (b.switchT > 0) { if ((b.switchT -= dt) <= 0) finishSwitch(b); return; }
  if (b.sling) {                                   // winding up a Slingstone: the Bore and its rock become the projectile
    if ((b.sling.t -= dt) <= 0) {
      const A = ABILITIES.slingstone, s = b.sling, a = b.host && getEnt(b.host);
      addBlast({ x: s.x, y: s.y, r: A.radius, dmg: A.dmg, owner: b.owner, vsStation: A.vsStation, kind: 'stone', sx: b.x, sy: b.y, t: Math.max(0.5, Math.hypot(s.x - b.x, s.y - b.y) / A.speed) });
      b.host = null; if (a) { a.host = null; kill(a); }
      kill(b, 'quiet');
    }
    return;
  }
  if (d.trickle) p.res.ore += d.trickle * p.gather * dt;
  if (d.yield && b.host) {                         // a Bore eating its rock
    const a = getEnt(b.host);
    if (a) {
      const amt = Math.min(a.amount, (a.def.boreRate || d.yield) * (b.gorgeUntil > G.time ? ABILITIES.gorge.mult : 1) * dt);
      a.amount -= amt; p.res[a.def.gives || a.type] += amt * p.gather * (a.surgeUntil > G.time && a.type !== 'iridium' ? 2 : 1);
      if(a.type==='iridium' && Math.abs(p.res.iridium-Math.round(p.res.iridium))<1e-8) p.res.iridium=Math.round(p.res.iridium);
      if (a.amount <= 0.001) kill(a);
    }
  }
  if (!b.powered) return;
  if (d.tech) updateResearchStation(b,p,dt);
  if (b.queue.length) {
    const ud = UNITS[b.queue[0]];
    b.prodT += dt * productionRate(b);
    if (b.prodT >= ud.buildTime) {
      b.prodT = 0;
      const type = b.queue.shift(), n = ud.count || 1;
      const a0 = b.rally ? Math.atan2(b.rally.y - b.y, b.rally.x - b.x) : G.rand() * 6.28;
      for (let i = 0; i < n; i++) {
        const a = a0 + (i - (n - 1) / 2) * 0.5;
        const u = spawn('unit', type, b.owner, b.x + Math.cos(a) * (b.r + ud.radius + 4), b.y + Math.sin(a) * (b.r + ud.radius + 4));
        u.angle = a;
        if(!i&&!ud.supreme)addFx('ring',u.x,u.y,{size:u.r+6,color:p.color,life:.32,cue:'launch'});
        const rt = b.rally && b.rally.target && getEnt(b.rally.target);
        if (ud.carry && rt && rt.kind === 'asteroid') cmdHarvest([u], rt);
        else if (b.rally) u.order = { type: 'move', x: b.rally.x + (i ? 20 : 0), y: b.rally.y };
        else if (ud.carry) { const ast = nearestAsteroid(b, 'ore', 800); if (ast) cmdHarvest([u], ast); }
      }
    }
  }
  if (d.dmg) {
    b.cd = Math.max(0, b.cd - dt);
    let t = b.aim && getEnt(b.aim);
    if (t && hiddenFrom(t, b)) t = null;
    if (t && dist(b, t) - t.r > d.range) t = null;
    if (!t && (b.acqT -= dt) <= 0) { b.acqT = 0.3; t = acquire(b, d.range); }
    b.aim = t ? t.id : null;
    if (t) { b.angle = Math.atan2(t.y - b.y, t.x - b.x); if (b.cd <= 0 && G.time >= b.offUntil) fire(b, t, stationRate(b)); }
  }
}

function updateShots(dt) {
  for (const s of G.shots) {
    if(s.done||G.front&&intercept(s,dt)){s.done=true;continue;}
    let t = getEnt(s.tid);
    if(G.front&&t&&s.kind==='missile'){evadeMissile(t,s);if(!s.tid)t=null;}
    if (t) { s.tx = t.x; s.ty = t.y; }
    const dx = s.tx - s.x, dy = s.ty - s.y, d = Math.hypot(dx, dy), step = s.speed * dt*(G.shields?.some(b=>b.def.faction==='caravan'&&b.owner!==s.owner&&shieldUp(b)&&dist(s,b)<b.def.shield.radius)?.55:1);
    s.angle = Math.atan2(dy, dx);
    if (d <= step + (t ? t.r * 0.5 : 0)) {
      s.done = true;
      if (t) {
        damage(t, s.dmg, getEnt(s.srcId),false,s);
        if (s.splash) for (const o of near(s.tx, s.ty, s.splash + 60)) {
          if (o !== t && o.owner >= 0 && o.owner !== s.owner && Math.hypot(o.x - s.tx, o.y - s.ty) <= s.splash + o.r) damage(o, s.dmg * 0.5, null);
        }
      }
      addFx('explosion', s.tx, s.ty, { size: s.kind === 'plasma' ? 14 + s.splash * 0.4 : 15, life: 0.3, impact:s.faction,source:s.source });
    } else { s.x += dx / d * step; s.y += dy / d * step; }
  }
  keep(G.shots, s => !s.done);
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
    const s = e.def.sight*(e.jammed?.35:e.fit==='radar'&&stationOnline(e)?2:1), r = s / FOG_CELL;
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
  if (e.kind === 'unit' && hidden(e) && !spotted(e)) return false;
  const i = fogIndex(e.x, e.y);
  return e.kind === 'asteroid' ? !!G.fog.explored[i] : !!G.fog.visible[i];
}

/* ---------------- main step ---------------- */

// drop the items that fail the test, in place and in order (no new array every step)
function keep(a, ok) {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (ok(a[i])) a[n++] = a[i];
  a.length = n;
}

function stepGame(dt) {
  G.navBudget=4;
  G.time += dt;
  rebuildGrid();
  if ((G.powerT -= dt) <= 0) { G.powerT = 0.5; updatePower(); refreshNetwork(); }
  updateResearch(dt);
  if(G.front)frontierTick(dt);
  updateShields(dt);
  for (const e of G.ents) {
    if (e.dead) continue;
    if (e.kind === 'unit') updateUnit(e, dt);
    else if (e.kind === 'building') updateBuilding(e, dt);
    else { e.angle += e.spin * dt; if (e.decayAt && G.time >= e.decayAt) kill(e); }
  }
  updateFeatures(dt);
  updateEvents(dt);
  updateCoronas(dt);
  for (const e of G.ents) if (e.kind === 'unit' && !e.dead) separate(e);
  updateShots(dt);
  updateBlasts(dt);
  for (const f of G.fx) f.t += dt;
  keep(G.fx, f => f.t < f.life);
  keep(G.ents, e => !e.dead);
  if ((G.fog.t -= dt) <= 0) { G.fog.t = 0.15; updateFog(); }
  for (const p of G.players) if (p.isAI && p.alive && (p.ai.t -= dt) <= 0) { p.ai.t = p.ai.think; aiThink(p); }
  if ((G.checkT -= dt) <= 0) { G.checkT = 1; checkVictory(); }
}

// A player lives while they own a station (or a station-ship that could still anchor) AND something that can still make
// things or fight: a station or station-ship that trains units, a worker that can build, or an armed ship. So a spent Bore
// whose rock is gone (a husk), or a lone Solar Array, Gun Raft or Hauler with no fleet left, does not keep a beaten player
// in the match, while a player who lost production but still has stations and warships fights on.
const isBase = e => (e.kind === 'building' && !e.husk) || (e.kind === 'unit' && !!e.def.deploysTo);
const canRebuild = e => e.kind === 'building' ? !e.husk && !!e.def.produces : !!(e.def.builder || e.def.dmg || (e.def.deploysTo && BUILDINGS[e.def.deploysTo].produces));
// A headquarters whose owner has lost every harvester, has none on order and cannot pay for one gets one for free,
// so losing the workers while broke is a setback and not a dead end. (The Marrow need none: the Heartrock trickles ore.)
function freeWorker(p) {
  const F = FACTIONS[p.faction], d = UNITS[F.worker];
  if (!d.carry || p.res.ore >= (d.cost.ore || 0) || hasUnit(p.id, F.worker)) return;
  const hq = G.ents.find(e => e.owner === p.id && e.type === F.hq && e.kind === 'building' && e.built && !e.dead && !(e.switchT > 0));
  if (!hq) return;
  const a = G.rand() * 6.28, u = spawn('unit', F.worker, p.id, hq.x + Math.cos(a) * (hq.r + d.radius + 4), hq.y + Math.sin(a) * (hq.r + d.radius + 4));
  u.angle = a;
  const ast = nearestAsteroid(hq, 'ore', 800); if (ast) cmdHarvest([u], ast);
  if (p.id === G.human) say('Your ' + hq.def.name + ' scraped together a free ' + d.name);
}
function checkVictory() {
  for (const p of G.players) {
    if (!p.alive) continue;
    let base = false, maker = false;
    for (const e of G.ents) if (e.owner === p.id && !e.dead) { base = base || isBase(e); maker = maker || canRebuild(e); if (base && maker) break; }
    if (base && maker) { freeWorker(p); continue; }
    p.alive = false;
    for (const e of G.ents) if (e.owner === p.id) kill(e, 'nowreck');
    if (p.id !== G.human) say(p.name + ' has been eliminated');
  }
  if (G.over) return;
  if (!G.players[G.human].alive) { G.over = { win: false }; G.revealAll = true; }
  else if (G.players.every(p => p.id === G.human || !p.alive)) { G.over = { win: true }; G.revealAll = true; }
}
