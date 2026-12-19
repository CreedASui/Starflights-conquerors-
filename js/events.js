'use strict';
/* ------------------------------------------------------------------
   Space events. A seeded "director" announces one event at a time;
   each is shown to every player for `warn` seconds before it starts.
   Numbers are in EVENTS / EVENT_RATES (config.js).

   An event object: { type, state: 'warn' | 'active', t, ... }
     t = seconds until the next state change.
------------------------------------------------------------------- */

function initEvents(mode, seed) {
  const rate = EVENT_RATES[mode] || null;
  G.evRand = makeRng((seed * 31 + 7919) | 0);     // separate stream, so events do not depend on what players do
  G.ev = { rate, next: rate ? rate.first : Infinity, last: null, lastHole: -1e9 };
}

const farFromStarts = (x, y, d) => G.starts.every(s => Math.hypot(s.x - x, s.y - y) >= d);
const inMap = (x, y, m) => x >= m && y >= m && x <= G.size - m && y <= G.size - m;
function clearOfObstacles(x, y, r) {
  if (G.suns.some(s => Math.hypot(s.x - x, s.y - y) < SUN.ring + r)) return false;
  for (const e of near(x, y, r + 80)) if (e.kind !== 'unit' && Math.hypot(e.x - x, e.y - y) < e.r + r) return false;
  return true;
}
function segDist(px, py, x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy || 1;
  const t = clamp(((px - x0) * dx + (py - y0) * dy) / l2, 0, 1);
  return Math.hypot(px - x0 - dx * t, py - y0 - dy * t);
}
// how close a point is to a black hole's remaining path (Infinity if there is none)
function holeDanger(x, y) {
  let d = Infinity;
  for (const ev of G.events) if (ev.type === 'blackhole') d = Math.min(d, segDist(x, y, ev.x, ev.y, ev.x1, ev.y1));
  return d;
}

/* ---------------- the events ---------------- */

const EVENT_IMPL = {
  /* A black hole enters at the map edge, drifts along a straight line and evaporates.
     It drags ships in, burns stations it passes over, and carries asteroids away to drop them
     where it dies - so whole fields move. */
  blackhole: {
    place(ev, R) {
      const C = EVENTS.blackhole, S = G.size;
      for (let i = 0; i < 60; i++) {
        const side = Math.floor(R() * 4), k = S * (0.15 + R() * 0.7);
        const x0 = side === 0 ? 0 : side === 1 ? S : k, y0 = side === 2 ? 0 : side === 3 ? S : k;
        const tx = S * (0.25 + R() * 0.5), ty = S * (0.25 + R() * 0.5), L = S * (0.35 + R() * 0.25);
        const d = Math.hypot(tx - x0, ty - y0) || 1, x1 = x0 + (tx - x0) / d * L, y1 = y0 + (ty - y0) / d * L;
        if (!inMap(x1, y1, 300)) continue;
        if (!G.starts.every(s => segDist(s.x, s.y, x0, y0, x1, y1) >= 1000)) continue;
        Object.assign(ev, { x: x0, y: y0, x0, y0, x1, y1, rocks: [], spin: 0 });
        return true;
      }
      return false;
    },
    start(ev) { ev.t = Math.hypot(ev.x1 - ev.x0, ev.y1 - ev.y0) / EVENTS.blackhole.speed; ev.total = ev.t; G.ev.lastHole = G.time; },
    tick(ev, dt) {
      const C = EVENTS.blackhole, k = 1 - ev.t / ev.total;
      ev.x = ev.x0 + (ev.x1 - ev.x0) * k; ev.y = ev.y0 + (ev.y1 - ev.y0) * k; ev.spin += dt * 0.8;
      for (const e of near(ev.x, ev.y, C.pull + 40)) {
        const dx = ev.x - e.x, dy = ev.y - e.y, d = Math.hypot(dx, dy) || 1;
        if (e.kind === 'unit') {
          if (d < C.core) { kill(e, 'nowreck'); continue; }
          if (d < C.pull) { const s = C.pullSpeed * (1 - d / C.pull) * dt; e.x += dx / d * s; e.y += dy / d * s; }
        } else if (e.kind === 'building') {
          if (d < C.burnR + e.r) damage(e, C.burn * dt / takenMult(e), null, true);   // gravity ignores shields
        } else if (d < C.capture && !e.host && !e.held && !e.ember && e.type !== 'relic') {      // a sun keeps its ember rocks
          if (e.amount < C.swallowBelow || e.type === 'wreck') { kill(e); addFx('ring', e.x, e.y, { size: 20, life: 0.4, color: '#c06bff', shrink: true }); }
          else { e.held = true; e.orbA = Math.atan2(e.y - ev.y, e.x - ev.x); ev.rocks.push(e.id); }
        }
      }
      ev.rocks.forEach((id, i) => {                 // carried rocks orbit the hole
        const a = getEnt(id); if (!a) return;
        const rr = C.orbit + (i % 3) * 26, ang = a.orbA + ev.spin * (1 + (i % 3) * 0.25);
        a.x = clamp(ev.x + Math.cos(ang) * rr, 30, G.size - 30); a.y = clamp(ev.y + Math.sin(ang) * rr, 30, G.size - 30);
      });
    },
    end(ev) {                                       // release the rocks as a new ring-shaped field
      const rocks = ev.rocks.map(getEnt).filter(Boolean);
      rocks.forEach((a, i) => {
        const inner = Math.min(rocks.length, 12), outer = rocks.length - inner;
        const ring = i < inner ? 0 : 1, n = ring ? outer : inner, j = ring ? i - inner : i;
        const ang = j / n * 6.2832 + ring * 0.3, rr = ring ? 320 : 210;
        a.x = clamp(ev.x1 + Math.cos(ang) * rr, 40, G.size - 40); a.y = clamp(ev.y1 + Math.sin(ang) * rr, 40, G.size - 40);
        a.held = false;
      });
      addFx('ring', ev.x1, ev.y1, { size: 420, life: 1.2, color: '#c06bff', ui: true });
      say('The black hole has evaporated' + (rocks.length ? ', leaving ' + rocks.length + ' asteroids behind' : ''));
    },
  },

  /* A comet crosses the map and seeds a permanent line of crystal through neutral space. */
  comet: {
    place(ev, R) {
      const S = G.size, a = R() * 6.2832, qr = R() * S / 4, qa = R() * 6.2832;
      const qx = S / 2 + Math.cos(qa) * qr, qy = S / 2 + Math.sin(qa) * qr, dx = Math.cos(a), dy = Math.sin(a);
      const span = (p, d) => d > 0 ? [-p / d, (S - p) / d] : d < 0 ? [(S - p) / d, -p / d] : [-1e9, 1e9];
      const [ax, bx] = span(qx, dx), [ay, by] = span(qy, dy);
      const t0 = Math.max(ax, ay), t1 = Math.min(bx, by);
      Object.assign(ev, { x0: qx + dx * t0, y0: qy + dy * t0, x1: qx + dx * t1, y1: qy + dy * t1, dropped: 0 });
      ev.x = ev.x0; ev.y = ev.y0;
      return true;
    },
    start(ev) { ev.t = Math.hypot(ev.x1 - ev.x0, ev.y1 - ev.y0) / EVENTS.comet.speed; ev.total = ev.t; },
    tick(ev) {
      const C = EVENTS.comet, k = 1 - ev.t / ev.total, L = Math.hypot(ev.x1 - ev.x0, ev.y1 - ev.y0);
      ev.x = ev.x0 + (ev.x1 - ev.x0) * k; ev.y = ev.y0 + (ev.y1 - ev.y0) * k;
      if (k * L - ev.dropped >= C.every) {
        ev.dropped += C.every;
        if (inMap(ev.x, ev.y, 80) && farFromStarts(ev.x, ev.y, 700) && clearOfObstacles(ev.x, ev.y, 60)) {
          const a = spawn('asteroid', 'crystal', -1, ev.x, ev.y);
          a.amount = a.maxAmount = Math.round(C.amount * G.rich); a.coolUntil = G.time + C.cool; a.r *= 0.8;
        }
      }
    },
  },

  /* A wave sweeps the whole map from one side. Ships caught in the open lose hull and their weapons
     shut down; anything in the shadow of an asteroid or station is safe. */
  flare: {
    place(ev, R) { ev.dir = Math.floor(R() * 4); ev.pos = -200; return true; },     // 0: moving +y, 1: -y, 2: +x, 3: -x
    start(ev) { ev.t = (G.size + 400) / EVENTS.flare.speed; ev.total = ev.t; },
    tick(ev) {
      const C = EVENTS.flare, prev = ev.pos;
      ev.pos = -200 + (G.size + 400) * (1 - ev.t / ev.total);
      const vert = ev.dir < 2, flip = ev.dir % 2 === 1;
      const along = e => { const v = vert ? e.y : e.x; return flip ? G.size - v : v; };
      const side = e => vert ? e.x : e.y;
      for (const u of G.ents) {
        if (u.kind !== 'unit' || u.dead) continue;
        const a = along(u); if (a <= prev || a > ev.pos) continue;
        let safe = false;
        for (const ob of near(u.x, u.y, C.shadow + 60)) {
          if (ob.kind === 'unit') continue;
          const up = a - along(ob);
          if (up > 0 && up <= C.shadow + ob.r && Math.abs(side(ob) - side(u)) <= ob.r + 20) { safe = true; break; }
        }
        if (safe) continue;
        u.hp = Math.max(1, u.hp - u.maxHp * C.hpLoss); u.offUntil = Math.max(u.offUntil, G.time + C.offline); u.lastHit = G.time;
        addFx('hit', u.x, u.y, { life: 0.4 });
      }
    },
  },

  /* Two linked mouths: a ship entering one leaves the other. A temporary shortcut. */
  wormhole: {
    place(ev, R) {
      const S = G.size, minD = Math.max(2000, S * 0.45);
      const ok = (x, y) => farFromStarts(x, y, 900) && clearOfObstacles(x, y, 260);
      for (let i = 0; i < 60; i++) {
        const ax = 300 + R() * (S - 600), ay = 300 + R() * (S - 600), bx = 300 + R() * (S - 600), by = 300 + R() * (S - 600);
        if (Math.hypot(ax - bx, ay - by) < minD || !ok(ax, ay) || !ok(bx, by)) continue;
        ev.m = [{ x: ax, y: ay }, { x: bx, y: by }];
        return true;
      }
      return false;
    },
    start(ev) { ev.t = EVENTS.wormhole.dur; },
    tick(ev) {
      const C = EVENTS.wormhole;
      ev.m.forEach((m, i) => {
        const o = ev.m[1 - i];
        for (const u of near(m.x, m.y, C.trigger + 40)) {
          if (u.kind !== 'unit' || u.wormLock > G.time || u.switchT > 0 || u.armT > 0 || Math.hypot(u.x - m.x, u.y - m.y) > C.trigger) continue;
          u.x = clamp(o.x + Math.cos(u.angle) * 80, 10, G.size - 10); u.y = clamp(o.y + Math.sin(u.angle) * 80, 10, G.size - 10);
          // an order aimed at the mouth itself is done: otherwise the ship flies back overland and loops
          const od = u.order;
          if (od && (od.type === 'move' || od.type === 'amove' || od.type === 'build') && Math.hypot(od.x - m.x, od.y - m.y) <= C.mouth) setOrder(u, null);
          u.wormLock = G.time + C.lock; u.offUntil = Math.max(u.offUntil, G.time + C.offline);
          addFx('ring', m.x, m.y, { size: 40, life: 0.4, color: C.color, shrink: true });
          addFx('ring', o.x, o.y, { size: 40, life: 0.4, color: C.color });
        }
      });
    },
  },

  /* Rocks rain on a marked band. Each impact shows a ring first, so ships can dodge.
     The shower leaves a new ore field behind. */
  meteors: {
    place(ev, R) {
      const C = EVENTS.meteors, S = G.size;
      for (let i = 0; i < 60; i++) {
        const x = 900 + R() * (S - 1800), y = 900 + R() * (S - 1800), a = R() * 3.1416;
        const ux = Math.cos(a), uy = Math.sin(a);
        const pts = [[0, 0], [1, 0], [-1, 0], [0.5, 0], [-0.5, 0]].map(([k]) => [x + ux * C.halfLen * k, y + uy * C.halfLen * k]);
        if (!pts.every(([px, py]) => farFromStarts(px, py, 900 + C.halfWid) && inMap(px, py, 100))) continue;
        Object.assign(ev, { x, y, a, acc: 0 });
        return true;
      }
      return false;
    },
    start(ev) { ev.t = EVENTS.meteors.dur; },
    point(ev, R) {
      const C = EVENTS.meteors, u = (R() * 2 - 1) * C.halfLen, v = (R() * 2 - 1) * C.halfWid;
      return { x: ev.x + Math.cos(ev.a) * u - Math.sin(ev.a) * v, y: ev.y + Math.sin(ev.a) * u + Math.cos(ev.a) * v };
    },
    tick(ev, dt) {
      const C = EVENTS.meteors;
      ev.acc += C.rate * dt;
      while (ev.acc >= 1) {
        ev.acc -= 1;
        const p = this.point(ev, G.evRand);
        addBlast({ x: p.x, y: p.y, r: C.blastR, dmg: C.dmg, owner: -1, vsStation: C.vsStation, kind: 'meteor', t: C.fuse });
      }
    },
    end(ev) {
      const C = EVENTS.meteors, n = 4 + Math.floor(G.evRand() * 3);
      let made = 0;
      for (let i = 0; i < 40 && made < n; i++) {
        const p = this.point(ev, G.evRand);
        if (!inMap(p.x, p.y, 80) || !clearOfObstacles(p.x, p.y, 70)) continue;
        const a = spawn('asteroid', 'ore', -1, p.x, p.y);
        a.amount = a.maxAmount = Math.round(C.leave * G.rich); a.r *= 0.8; made++;
        rebuildGrid();
      }
      say('The meteor shower has passed' + (made ? ', leaving ' + made + ' new ore asteroids' : ''));
    },
  },

  /* A wrecked capital ship full of ore appears at a spot roughly equally far from the two nearest players. */
  hulk: {
    place(ev, R) {
      let best = null, bs = Infinity;
      for (let i = 0; i < 40; i++) {
        const x = 300 + R() * (G.size - 600), y = 300 + R() * (G.size - 600);
        if (!farFromStarts(x, y, 1200) || !clearOfObstacles(x, y, 120)) continue;
        const ds = G.starts.map(s => Math.hypot(s.x - x, s.y - y)).sort((a, b) => a - b);
        const score = ds.length > 1 ? ds[1] - ds[0] : 0;
        if (score < bs) { bs = score; best = { x, y }; }
      }
      if (!best) return false;
      ev.x = best.x; ev.y = best.y;
      return true;
    },
    start(ev) {
      if (clearOfObstacles(ev.x, ev.y, 60)) spawn('asteroid', 'hulk', -1, ev.x, ev.y);
      ev.t = 20;                                   // keep the marker up for a moment
    },
    tick() {},
  },

  /* One asteroid field gives double yield for a while. */
  surge: {
    place(ev, R) {
      for (let i = 0; i < 60; i++) {
        const x = 300 + R() * (G.size - 600), y = 300 + R() * (G.size - 600);
        let best = null, bd = 900;
        for (const a of G.ents) {
          if (a.kind !== 'asteroid' || a.held || a.type === 'relic' || a.def.gives) continue;
          const d = Math.hypot(a.x - x, a.y - y); if (d < bd) { bd = d; best = a; }
        }
        if (!best || !farFromStarts(best.x, best.y, 900)) continue;
        ev.x = best.x; ev.y = best.y;
        return true;
      }
      return false;
    },
    start(ev) {
      const C = EVENTS.surge;
      ev.t = C.dur;
      for (const a of G.ents) if (a.kind === 'asteroid' && a.type !== 'relic' && Math.hypot(a.x - ev.x, a.y - ev.y) <= C.radius) a.surgeUntil = G.time + C.dur;
    },
    tick() {},
  },
};

/* ---------------- director ---------------- */

function announceEvent() {
  const E = G.ev, rate = E.rate, R = G.evRand;
  const hazardLive = G.events.some(ev => EVENTS[ev.type].hazard);
  const pool = [];
  for (const k in EVENTS) {
    const C = EVENTS[k];
    if (k === E.last) continue;
    if (C.hazard && (G.time < rate.hazardsFrom || (hazardLive && !rate.overlap))) continue;
    if (k === 'blackhole' && (G.time < rate.holeFrom || G.time - E.lastHole < rate.holeGap || G.events.some(ev => ev.type === 'blackhole'))) continue;
    for (let i = 0; i < C.weight; i++) pool.push(k);
  }
  if (!pool.length) return;
  let type = pool[Math.floor(R() * pool.length)];
  let ev = { type, state: 'warn', t: EVENTS[type].warn };
  if (!EVENT_IMPL[type].place(ev, R)) {           // nowhere fair to put it: fall back to a harmless surge
    type = 'surge'; ev = { type, state: 'warn', t: EVENTS.surge.warn };
    if (!EVENT_IMPL.surge.place(ev, R)) return;
  }
  E.last = type;
  if (type === 'blackhole') E.lastHole = G.time;
  G.events.push(ev);
  say(EVENTS[type].msg + ' (' + EVENTS[type].warn + ' s)');
}

function updateEvents(dt) {
  const E = G.ev;
  if (E.rate && G.time >= E.next && !G.over) {
    E.next = G.time + E.rate.gap[0] + G.evRand() * (E.rate.gap[1] - E.rate.gap[0]);
    announceEvent();
  }
  for (const ev of G.events) {
    const impl = EVENT_IMPL[ev.type];
    ev.t -= dt;
    if (ev.state === 'warn') {
      if (ev.t <= 0) { ev.state = 'active'; impl.start(ev); }
    } else {
      impl.tick(ev, dt);
      if (ev.t <= 0) { ev.done = true; if (impl.end) impl.end(ev); }
    }
  }
  if (G.events.some(ev => ev.done)) G.events = G.events.filter(ev => !ev.done);
}
