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
        } else if (d < C.capture && !e.host && !e.held && !e.ember && e.type !== 'basalt' && e.type !== 'iridium') {      // a sun keeps its ember rocks; iridium veins stay put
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
          a.amount = a.maxAmount = Math.round(C.amount * G.rich); a.coolUntil = G.time + C.cool; a.surgeUntil = a.coolUntil + C.bonus; a.r *= 0.8;
        }
      }
    },
  },

  // One seeded star expands and contracts. Its normal corona handles all
  // damage and knockback, including ships entering after the first pulse.
  flare: {
    place(ev,R) {
      if(!G.suns.length)return false;
      ev.star=G.suns[Math.floor(R()*G.suns.length)];
      ev.x=ev.star.x; ev.y=ev.star.y;
      return true;
    },
    start(ev) {
      ev.t=ev.total=EVENTS.flare.period*EVENTS.flare.pulses;
      ev.star.pulse=0;
    },
    tick(ev) {
      const phase=(ev.total-ev.t)/EVENTS.flare.period;
      ev.star.pulse=.5-.5*Math.cos(2*Math.PI*phase);
    },
    end(ev) { delete ev.star.pulse; },
  },

  /* Two linked mouths: a ship entering one leaves the other. A temporary shortcut. */
  wormhole: {
    place(ev, R) {
      const S = G.size, minD = Math.max(2000, S * 0.45);
      const ok = (x, y) => farFromStarts(x, y, 900) && clearOfObstacles(x, y, 260);
      // Sample mouths independently so one obstructed end doesn't discard
      // a good exit. Favor long shortcuts with traffic near both ends.
      const mouths=[];
      let high=-1;
      for(let i=0;i<120;i++){
        const x=300+R()*(S-600),y=300+R()*(S-600);
        if(!ok(x,y))continue;
        const busy=near(x,y,850).some(e=>e.owner>=0 && Math.hypot(e.x-x,e.y-y)<850);
        const m={x,y,busy};
        for(const other of mouths){
          const span=dist(m,other);
          if(span<minD)continue;
          const score=span/S+Number(busy)+Number(other.busy);
          if(score>high){high=score;ev.m=[other,m];}
        }
        mouths.push(m);
      }
      return high>=0;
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
          u.nav = u.mv = null;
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
      // Prefer occupied lanes without compromising the protected starts.
      const traffic=G.ents.filter(e=>!e.dead && e.owner>=0);
      let high=-1;
      for (let i = 0; i < 60; i++) {
        const x = 900 + R() * (S - 1800), y = 900 + R() * (S - 1800), a = R() * 3.1416;
        const ux = Math.cos(a), uy = Math.sin(a);
        const pts = [[0, 0], [1, 0], [-1, 0], [0.5, 0], [-0.5, 0]].map(([k]) => [x + ux * C.halfLen * k, y + uy * C.halfLen * k]);
        if (!pts.every(([px, py]) => farFromStarts(px, py, 900 + C.halfWid) && inMap(px, py, 100))) continue;
        let score=R();
        for(const e of traffic){
          const dx=e.x-x,dy=e.y-y;
          if(Math.abs(dx*ux+dy*uy)<C.halfLen && Math.abs(dy*ux-dx*uy)<C.halfWid)
            score+=e.kind==='building'?3:1;
        }
        if(score>high){high=score;Object.assign(ev,{x,y,a,acc:0});}
      }
      return high>=0;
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
      const h=ev.hulk=spawn('asteroid','hulk',-1,ev.x,ev.y);
      h.archive=true;h.study=0;
      if(G.front)G.front.sites.push(h);
      ev.t=120;
    },
    tick(ev,dt) {
      const h=ev.hulk,C=EVENTS.hulk;
      ev.x=h.x;ev.y=h.y;
      if(h.dead||h.claimed){ev.t=0;return;}
      let owner=null;
      h.contested=false;
      for(const u of near(h.x,h.y,C.radius)){
        if(u.kind!=='unit'||u.owner<0||u.def.mine||dist(u,h)>C.radius)continue;
        if(owner!==null&&owner!==u.owner){h.contested=true;return;}
        owner=u.owner;
      }
      if(owner===null){h.study=0;return;}
      if(h.researcher!==owner){h.researcher=owner;h.study=0;}
      if((h.study+=dt)>=C.hold){
        const p=G.players[owner];
        p.archives=(p.archives||0)+1;h.claimed=true;ev.t=0;
        say(p.name+' secured a targeting archive · +5% weapon damage');
      }
    },
    end(ev){if(!ev.hulk.claimed)ev.hulk.expired=true;},
  },

  /* One asteroid field gives double yield for a while. */
  surge: {
    place(ev, R) {
      let high=-1;
      for (let i = 0; i < 60; i++) {
        const x = 300 + R() * (G.size - 600), y = 300 + R() * (G.size - 600);
        let best = null, bd = 900;
        for (const a of G.ents) {
          if (a.kind !== 'asteroid' || a.held || a.type === 'basalt' || a.type === 'iridium' || a.def.gives) continue;
          const d = Math.hypot(a.x - x, a.y - y); if (d < bd) { bd = d; best = a; }
        }
        if (!best || !farFromStarts(best.x, best.y, 900)) continue;
        const score=near(best.x,best.y,EVENTS.surge.radius).reduce((n,e)=>{
          if(dist(best,e)>EVENTS.surge.radius)return n;
          if(e.type==='bore'||e.order?.type==='harvest')return n+10;
          return n+(e.kind==='asteroid'&&!e.def.gives&&e.type!=='basalt'&&e.type!=='iridium'?1:0);
        },R()*4);
        if(score>high){high=score;ev.x=best.x;ev.y=best.y;}
      }
      return high>=0;
    },
    start(ev) {
      const C = EVENTS.surge;
      ev.t = C.dur;
      for (const a of G.ents) if (a.kind === 'asteroid' && !a.def.gives && !a.held && a.type !== 'basalt' && a.type !== 'iridium' && Math.hypot(a.x - ev.x, a.y - ev.y) <= C.radius) a.surgeUntil = Math.max(a.surgeUntil||0,G.time+C.dur);
    },
    tick() {},
  },
};

/* ---------------- director ---------------- */

function announceEvent() {
  const E = G.ev, rate = E.rate, R = G.evRand;
  const hazardLive = G.front?.hazard || G.events.some(ev => EVENTS[ev.type].hazard);
  const pool = [];
  for (const k in EVENTS) {
    const C = EVENTS[k];
    if (k === E.last) continue;
    if (k === 'flare' && (!G.suns.length || G.events.some(ev=>ev.type==='flare'))) continue;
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
