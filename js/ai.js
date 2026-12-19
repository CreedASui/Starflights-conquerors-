'use strict';
/* ------------------------------------------------------------------
   Computer opponent. Runs once per `think` seconds per AI player and
   only uses the same cmd* functions the human player uses.
------------------------------------------------------------------- */

function aiThink(p) {
  const s = p.ai;
  const mine = G.ents.filter(e => e.owner === p.id && !e.dead);
  const blds = mine.filter(e => e.kind === 'building');
  if (!blds.length) return;
  const units = mine.filter(e => e.kind === 'unit');
  const miners = units.filter(u => u.def.builder);
  const army = units.filter(u => u.def.dmg);
  const cmds = blds.filter(b => b.type === 'command' && b.built);
  const home = cmds[0] || blds[0];
  const dropoffs = blds.filter(b => b.def.dropoff && b.built);
  const pending = t => miners.filter(m => m.order && m.order.type === 'build' && m.order.btype === t).length;
  const count = t => blds.filter(b => b.type === t).length + pending(t);
  const unbuilt = t => blds.filter(b => b.type === t && !b.built).length + pending(t);
  const sup = supply(p.id);

  // --- economy: put idle miners to work, a quarter of them on crystal
  const onCrystal = miners.filter(m => m.order && m.order.rtype === 'crystal').length;
  let wantCrystal = count('shipyard') > 0 ? Math.floor(miners.length / 4) - onCrystal : 0;
  for (const m of miners) {
    if (m.order) continue;
    let best = null, bd = Infinity;
    for (const d of dropoffs) {
      let a = wantCrystal > 0 ? nearestAsteroid(d, 'crystal', 700) : null;
      if (!a) a = nearestAsteroid(d, 'ore', 700) || nearestAsteroid(d, null, 700);
      if (a && dist(a, m) < bd) { bd = dist(a, m); best = a; }
    }
    if (best) { cmdHarvest([m], best); if (best.type === 'crystal') wantCrystal--; }
  }
  const minerGoal = Math.min(26, 12 * Math.max(1, cmds.length));
  for (const c of cmds) if (miners.length + c.queue.length < minerGoal && c.queue.length < 1) cmdTrain(c, 'miner');

  // --- construction: one decision per think, in priority order
  const oreNearby = dropoffs.some(d => nearestAsteroid(d, 'ore', 700));
  let want = null, essential = false;
  if (!cmds.length && !unbuilt('command')) { want = 'command'; essential = true; }
  else if (sup.cap - sup.used <= 3 && sup.cap < MAX_SUPPLY && !unbuilt('reactor')) { want = 'reactor'; essential = true; }
  else if (count('shipyard') < 1) { want = 'shipyard'; essential = true; }
  else if (!oreNearby && !unbuilt('command')) { want = 'command'; essential = true; }
  else if (count('turret') < 1 && G.time > 150) want = 'turret';
  else if (count('lab') < 1 && miners.length >= 8) want = 'lab';
  else if (count('shipyard') < 2 && p.res.ore > 400) want = 'shipyard';
  else if (count('turret') < 3 && p.res.ore > 350) want = 'turret';
  else if (count('shipyard') < 3 && p.res.ore > 800) want = 'shipyard';

  if (want) {
    const def = BUILDINGS[want];
    if (canAfford(p, def.cost) && (!def.requires || hasBuilding(p.id, def.requires))) {
      const builder = miners.find(m => !m.order) || miners.find(m => m.order.type === 'harvest' && !m.carry) || miners.find(m => m.order.type !== 'build');
      let anchor = home, minD = home.r + def.radius + 30, maxD = 380;
      if (want === 'command') {            // expand next to the closest untouched ore
        let best = null, bd = Infinity;
        for (const a of G.ents) {
          if (a.kind !== 'asteroid' || a.type !== 'ore' || a.amount < 600) continue;
          if (blds.some(b => b.def.dropoff && dist(a, b) < 700)) continue;
          const d = dist(a, home); if (d < bd) { bd = d; best = a; }
        }
        if (best) { anchor = best; minD = best.r + def.radius + 60; maxD = 260; }
      }
      if (builder) {
        for (let i = 0; i < 25; i++) {
          const a = G.rand() * 6.28, d = minD + G.rand() * (maxD - minD);
          const x = anchor.x + Math.cos(a) * d, y = anchor.y + Math.sin(a) * d;
          if (canPlace(want, x, y, p.id) && !cmdBuild(builder, want, x, y)) break;
        }
      }
    }
  }

  // --- fleet production (hold back while saving for something essential)
  const saving = want && essential && !canAfford(p, BUILDINGS[want].cost);
  if (!saving) {
    const hasLab = hasBuilding(p.id, 'lab');
    for (const y of blds) {
      if (y.type !== 'shipyard' || !y.built || y.queue.length >= 2) continue;
      const r = G.rand();
      if (hasLab && canAfford(p, UNITS.cruiser.cost) && r < 0.5) cmdTrain(y, 'cruiser');
      else if (canAfford(p, UNITS.frigate.cost) && r < 0.7) cmdTrain(y, 'frigate');
      else if (canAfford(p, UNITS.fighter.cost)) cmdTrain(y, 'fighter');
    }
  }

  // --- fleet control
  const c = G.size / 2, hd = Math.hypot(c - home.x, c - home.y) || 1;
  const rallyX = home.x + (c - home.x) / hd * 260, rallyY = home.y + (c - home.y) / hd * 260;
  const armySupply = army.reduce((n, u) => n + u.def.supply, 0);

  if (s.attacking) {
    let t = s.target && getEnt(s.target);
    if (!t) { t = aiPickTarget(p, home); s.target = t ? t.id : null; }
    if (!t || armySupply < s.wave * 0.25) {
      s.attacking = false;
      if (army.length) cmdMove(army, rallyX, rallyY, false);
    } else {
      const idle = army.filter(u => !u.order);
      if (idle.length) cmdMove(idle, t.x, t.y, true);
    }
  } else {
    const threatened = p.alert && G.time - p.alert.time < 4;
    if (threatened) {
      const free = army.filter(u => !u.order || u.order.type === 'move');
      if (free.length) cmdMove(free, p.alert.x, p.alert.y, true);
    } else {
      const stray = army.filter(u => !u.order && Math.hypot(u.x - rallyX, u.y - rallyY) > 220);
      if (stray.length) cmdMove(stray, rallyX, rallyY, true);
    }
    if (armySupply >= s.wave && G.time > s.grace) {
      const t = aiPickTarget(p, home);
      if (t) {
        s.attacking = true; s.target = t.id;
        s.wave = Math.min(s.wave + 5, 45);
        cmdMove(army, t.x, t.y, true);
      }
    }
  }
}

function aiPickTarget(p, home) {
  let best = null, bd = Infinity;
  for (const e of G.ents) {
    if (e.owner < 0 || e.owner === p.id || e.kind !== 'building' || e.dead) continue;
    const d = dist(e, home); if (d < bd) { bd = d; best = e; }
  }
  return best;
}
