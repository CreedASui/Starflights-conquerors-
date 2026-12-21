'use strict';
/* ============================================================
   MAP FEATURES and SPECIALIST UNITS

   Map features (made once per map, never move):
     G.suns    - stars. Sun collectors beside them give crystal forever; the corona burns ships.
     G.clouds  - dust clouds. Ships inside take less damage.
     G.planets - background only, drawn far below the play plane.
     debris    - small fields of neutral wreckage that can be salvaged for ore.

   Specialist units (flags on the unit in config.js):
     repair  - mends the most damaged friend in range        (Warden)
     mark    - enemies in range take more damage             (Picket)
     mine    - hidden, explodes when an enemy comes close    (Drift Mine)
     spawner - births short-lived units while fighting       (Broodmother)
     ambush  - invisible while burrowed                      (Lurk)
   ============================================================ */

/* ---------------- map generation ---------------- */

// suns go in neutral space, before the asteroid fields, so the fields keep clear of them
function genSuns(R, size, mult, starts, fields) {
  G.suns = [];
  if (!mult) return;
  const want = Math.max(1, Math.round(size / 4500 * mult));
  let far = Math.min(1700, size * 0.3), tries = 0;
  while (G.suns.length < want && tries++ < 600) {
    if (tries % 150 === 0) far *= 0.85;                       // crowded map: allow suns a little closer to the bases
    const x = 700 + R() * (size - 1400), y = 700 + R() * (size - 1400);
    if (starts.some(s => Math.hypot(s.x - x, s.y - y) < far)) continue;
    if (fields.some(f => Math.hypot(f.x - x, f.y - y) < f.r + SUN.ring + 120)) continue;
    const sun = { x, y, r: SUN.radius, hue: [44, 28, 200, 12][Math.floor(R() * 4)], seed: Math.floor(R() * 1000) };
    G.suns.push(sun); fields.push({ x, y, r: SUN.ring + 200 });
    // ember rocks circle every sun: ordinary asteroids, and the only place the Marrow can grow a Sunroot
    const a0 = R() * 6.28, rr = (SUN.corona + SUN.ring) / 2 + 20;
    for (let i = 0; i < SUN.embers; i++) {
      const a = a0 + i * 6.2832 / SUN.embers + (R() - 0.5) * 0.3;
      const rock = spawn('asteroid', i === 0 ? 'crystal' : 'ore', -1, x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      rock.amount = rock.maxAmount = Math.round(500 * (G.rich || 1)); rock.r *= 0.8; rock.ember = true;
    }
  }
}

// dust clouds, debris fields and background planets, after the asteroids are in place
function genDetails(R, size, mult, starts) {
  G.clouds = []; G.planets = [];
  for (let i = 0; i < Math.round(size / 2300 * mult); i++) {
    const x = 300 + R() * (size - 600), y = 300 + R() * (size - 600), r = 340 + R() * 320;
    if (starts.some(s => Math.hypot(s.x - x, s.y - y) < r + 420) || G.suns.some(s => Math.hypot(s.x - x, s.y - y) < r + SUN.ring)) continue;
    G.clouds.push({ x, y, r, seed: Math.floor(R() * 1000), hue: 20 + Math.floor(R() * 30) });
  }
  for (let i = 0; i < Math.round(size / 3200 * mult); i++) {
    const x = 400 + R() * (size - 800), y = 400 + R() * (size - 800);
    if (starts.some(s => Math.hypot(s.x - x, s.y - y) < 900) || G.suns.some(s => Math.hypot(s.x - x, s.y - y) < SUN.ring + 200)) continue;
    const n = 4 + Math.floor(R() * 4);
    for (let k = 0; k < n; k++) {
      const a = R() * 6.28, d = 30 + R() * 130, wx = x + Math.cos(a) * d, wy = y + Math.sin(a) * d;
      if (G.ents.some(e => Math.hypot(e.x - wx, e.y - wy) < e.r + 30)) continue;
      const w = spawn('asteroid', 'wreck', -1, wx, wy);
      w.amount = w.maxAmount = 120 + Math.floor(R() * 160); w.r = 10 + R() * 8; w.debris = true;
    }
  }
  const nP = 2 + (size > 9000 ? 1 : 0) + (R() < 0.5 ? 1 : 0);
  for (let i = 0; i < nP; i++) {
    G.planets.push({
      x: -0.2 * size + R() * size * 1.4, y: -0.2 * size + R() * size * 1.4, r: 600 + R() * 1100, depth: 2600 + R() * 2200,
      hue: Math.floor(R() * 360), ring: R() < 0.4, gas: R() < 0.5, seed: Math.floor(R() * 1000),
    });
  }
}

/* ---------------- suns ---------------- */

// the sun whose collector band contains this point
function sunAt(x, y) {
  for (const s of G.suns) { const d = Math.hypot(s.x - x, s.y - y); if (d >= SUN.corona && d <= SUN.ring) return s; }
  return null;
}
// collectors at a sun: finished ones, ones a builder is on its way to place, and station-ships dropping anchor
function collectorsAt(s, except) {
  const at = (x, y) => Math.hypot(x - s.x, y - s.y) <= SUN.ring + 5;
  let n = 0;
  for (const e of G.ents) {
    if (e.dead || e === except) continue;
    if (e.kind === 'building') { if (e.def.sunYield && at(e.x, e.y)) n++; }
    else if (e.kind === 'unit') {
      if (e.order && e.order.type === 'build' && BUILDINGS[e.order.btype].sunYield && at(e.order.x, e.order.y)) n++;
      else if (e.switchT > 0 && e.switchKind === 'anchor' && e.def.deploysTo && BUILDINGS[e.def.deploysTo].sunYield && at(e.x, e.y)) n++;
    }
  }
  return n;
}
// why a station of this type may not stand here because of a sun (null = fine). `self` is the station-ship that is anchoring, if any.
function sunError(btype, x, y, self) {
  const d = BUILDINGS[btype];
  if (!d.needsSun) return G.suns.some(s => Math.hypot(s.x - x, s.y - y) < SUN.corona + d.radius) ? 'Too close to the sun' : null;
  const s = sunAt(x, y);
  if (!s) return G.suns.length ? 'Must be placed close to a sun' : 'There is no sun on this map';
  if (collectorsAt(s, self) >= SUN.slots) return 'This sun already has ' + SUN.slots + ' collectors';
  return null;
}
const inCloud = e => G.clouds.some(c => (e.x - c.x) * (e.x - c.x) + (e.y - c.y) * (e.y - c.y) < c.r * c.r);

/* ---------------- hidden units ---------------- */

const hidden = e => (e.kind==="unit"&&(inCloud(e)||e.veiledUntil>G.time&&!e.echo)||e.def.mine || (e.def.ambush && e.braced)) && G.time >= (e.revealUntil || 0);
// can this viewer target that unit?
const hiddenFrom = (o, viewer) => hidden(o) && !(viewer.fit==="radar"&&!viewer.jammed&&stationOnline(viewer)) && dist(o, viewer) > HIDE.reveal + o.r;
// is an enemy hidden unit close enough to one of the human's ships or stations to be drawn?
function spotted(e) {
  if(G.front?.radar?.some(b=>!b.dead&&!b.jammed&&dist(b,e)<b.def.sight*2))return true;
  for (const o of near(e.x, e.y, HIDE.reveal + e.r)) if (o.owner === G.human && o.kind !== 'asteroid' && dist(o, e) <= HIDE.reveal + e.r) return true;
  return false;
}

/* ---------------- per-step update ---------------- */

const coronaRadius = s => SUN.corona+(EVENTS.flare.radius-SUN.corona)*(s.pulse||0);

function updateCoronas(dt) {
  // sun coronas burn ships (shields do not help)
  for (const s of G.suns) {
    const radius=coronaRadius(s);
    for (const e of near(s.x, s.y, radius)) {
      if (e.kind !== 'unit' || e.dead) continue;
      const dx = e.x - s.x, dy = e.y - s.y, dd = Math.hypot(dx, dy) || 1;
      if (dd >= radius) continue;
      damage(e, SUN.burn * dt / takenMult(e), null, true);
      if (e.dead || !e.def.speed) continue;
      // the corona shoves ships outward and sideways, so anything flying straight at a sun slides around it
      e.x += (dx / dd * 150 - dy / dd * 170) * dt; e.y += (dy / dd * 150 + dx / dd * 170) * dt;
    }
  }
}

function updateFeatures(dt) {
  for (const u of G.ents) {
    if (u.dead) continue;
    const d = u.def;
    if (u.kind === 'building') {
      if (d.sunYield && u.built && u.powered && !(u.switchT > 0) && sunAt(u.x, u.y)) { const p = G.players[u.owner]; p.res.crystal += d.sunYield * p.gather * dt * (u.eclipsed?.2:1); }
      continue;
    }
    if (u.kind !== 'unit') continue;
    if (u.dieAt && G.time >= u.dieAt) { kill(u, 'quiet'); addFx('ring', u.x, u.y, { size: 14, life: 0.3, color: '#c9a6ff', shrink: true }); continue; }
    if (d.mine) {
      if (!u.dieAt) u.dieAt = G.time + d.life;
      if (!u.armT && (u.acqT -= dt) <= 0) {
        u.acqT = 0.2;
        for (const o of near(u.x, u.y, d.range + 40)) if (o.kind === 'unit' && o.owner >= 0 && o.owner !== u.owner && !o.def.mine && dist(u, o) - o.r <= d.range) { u.armT = d.armTime; u.revealUntil = G.time + 5; break; }
      }
      continue;
    }
    if (d.repair) {
      if ((u.repT = (u.repT || 0) - dt) <= 0) {
        u.repT = 0.3; let best = null, worst = 0.999;
        for (const o of near(u.x, u.y, d.repair.range + 50)) {
          if (o === u || o.owner !== u.owner || o.kind === 'asteroid' || (o.kind === 'building' && !o.built) || dist(u, o) - o.r > d.repair.range) continue;
          const f = o.hp / o.maxHp; if (f < worst) { worst = f; best = o; }
        }
        u.repId = best ? best.id : 0;
      }
      const t = u.repId && getEnt(u.repId);
      if (t && t.hp < t.maxHp) {
        t.hp = Math.min(t.maxHp, t.hp + d.repair.rate * dt);
        if (G.rand() < dt * 5) addFx('laser', u.x, u.y, { x2: t.x, y2: t.y, color: '#6dffa0', life: 0.18 });
      }
    }
    if (d.mark && (u.markT = (u.markT || 0) - dt) <= 0) {
      u.markT = 0.3;
      for (const o of near(u.x, u.y, d.mark.range + 40)) {
        if (o.owner < 0 || o.owner === u.owner || o.kind === 'asteroid' || dist(u, o) - o.r > d.mark.range) continue;
        o.markedUntil = G.time + 0.7; o.markMult = d.mark.mult;
        if (o.def.mine || o.def.ambush) o.revealUntil = Math.max(o.revealUntil || 0, G.time + 0.7);
      }
    }
    if (d.spawner) {
      u.spawnT = Math.max(0, (u.spawnT || 0) - dt);
      const o = u.order, t = o && (o.type === 'attack' ? getEnt(o.target) : o.type === 'amove' && o.tid ? getEnt(o.tid) : null);
      if (t && u.spawnT <= 0 && dist(u, t) - t.r <= d.range + 160) {
        u.kids = (u.kids || []).filter(id => getEnt(id));
        if (u.kids.length < d.spawner.max) {
          u.spawnT = d.spawner.every;
          const a = G.rand() * 6.28, k = spawn('unit', d.spawner.type, u.owner, u.x + Math.cos(a) * (u.r + 8), u.y + Math.sin(a) * (u.r + 8));
          k.dieAt = G.time + d.spawner.life; k.order = { type: 'attack', target: t.id };
          u.kids.push(k.id); addFx('ring', k.x, k.y, { size: 12, life: 0.3, color: G.players[u.owner].color });
        }
      }
    }
  }
}

/* ---------------- computer players ---------------- */

// specialist abilities
function aiSpecials(p, c) {
  for (const u of c.army) {
    if (u.switchT > 0) continue;
    if (hasAbility(u, 'sow') && !abilityLeft(u, 'sow') && acquire(u, 420)) cmdAbility([u], 'sow');
    if (hasAbility(u, 'becalm') && !abilityLeft(u, 'becalm')) {
      const A = ABILITIES.becalm; let best = null, bn = 2;
      for (const o of near(u.x, u.y, A.range)) {
        if (o.owner < 0 || o.owner === p.id || o.kind !== 'unit' || o.def.mine || dist(o, u) > A.range) continue;
        const n = near(o.x, o.y, A.radius).filter(q => q.kind === 'unit' && q.owner >= 0 && q.owner !== p.id).length;
        if (n > bn) { bn = n; best = o; }
      }
      if (best) cmdAbility([u], 'becalm', { x: best.x, y: best.y });
    }
  }
}
// the nearest sun to the AI's home that still has a free collector slot
function aiSun(p, home, maxD) {
  let best = null, bd = maxD;
  for (const s of G.suns) {
    const d = Math.hypot(s.x - home.x, s.y - home.y);
    if (d < bd && collectorsAt(s) < SUN.slots && holeDanger(s.x, s.y) > 700) { bd = d; best = s; }
  }
  return best;
}
