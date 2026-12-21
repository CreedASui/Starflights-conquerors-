'use strict';
/* ------------------------------------------------------------------
   Computer opponent. Runs once per `think` seconds per AI player and
   only uses the same cmd* functions the human player uses.
   One loop plays all three factions through FACTIONS[...].roles; only
   the "how do I get a station built" step differs per faction rule.
------------------------------------------------------------------- */

function aiThink(p) {
  const s = p.ai, D = s.diff, F = FACTIONS[p.faction], role = F.roles;
  const own = G.ents.filter(e => e.owner === p.id && !e.dead);
  const blds = own.filter(e => e.kind === 'building');
  if(G.front)autonomousOps(p,blds,own);
  const units = own.filter(e => e.kind === 'unit');
  const packed = units.filter(u => u.def.deploysTo);
  if (!blds.length && !packed.length) return;
  const workers = units.filter(u => u.def.carry || u.def.builder);
  const army = units.filter(u => (u.def.dmg || u.def.support) && !u.def.mine && !u.def.temp && !u.wingUntil && !u.def.carry && !u.def.deploysTo);
  const hqs = blds.filter(b => b.type === F.hq && b.built);
  const home = hqs[0] || blds[0] || packed[0];
  const dropoffs = blds.filter(isDropoff);
  const pendingBuild = t => workers.filter(m => m.order && m.order.type === 'build' && m.order.btype === t).length;
  const queued = t => blds.reduce((n, b) => n + b.queue.filter(q => q === t + '_p').length, 0);
  const count = t => blds.filter(b => b.type === t).length + pendingBuild(t) + packed.filter(u => u.def.deploysTo === t).length + queued(t);
  const unbuilt = t => count(t) - blds.filter(b => b.type === t && b.built).length;
  const sup = supply(p.id);
  const safe = (x, y) => holeDanger(x, y) > 480 && !G.events.some(ev => ev.type === 'meteors' && Math.hypot(ev.x - x, ev.y - y) < 900);

  aiEvents(p, units);
  const tree = researchTree(p);
  const next = [0,2,1,3,4,5,7,6,8,9].map(i => tree[i]).find(t => !p.tech.has(t.id));
  if (next && p.rp >= next.cost) researchBuy(p, next.id);
  const blueprint = BLUEPRINTS[p.faction].find(k => p.tech.has(k) && !count(k));
  const expansion = blueprint && canAfford(p, BUILDINGS[blueprint].cost) ? blueprint : null;

  // a builder that has been wedged on its way to a site gives the job up (refunded), so it gets planned again
  for (const m of workers) {
    if (!m.order || m.order.type !== 'build') { m.aiMark = null; continue; }
    if (!aiStalled(m)) continue;
    if (m.order.host) (s.skip = s.skip || {})[m.order.host] = G.time + 90;
    setOrder(m, null); m.aiMark = null;
  }

  // --- economy: put idle harvesters to work, a quarter of them on crystal
  const harvesters = workers.filter(u => u.def.carry);
  // Keep one dedicated hauler after the first yard. Existing metal reserves
  // cover at least one supreme order before we send a worker farther afield.
  if (count(role.yard) && harvesters.length>=5 && p.res.iridium<48 &&
      !harvesters.some(u=>u.order?.rtype==='iridium')){
    const m=harvesters.find(u=>!u.carry && (!u.order || (u.order.type==='harvest' && u.order.rtype==='ore')));
    if(m){
      const vein=nearestAsteroid(home,'iridium',G.size*.72);
      if(vein && holeDanger(vein.x,vein.y)>600)cmdHarvest([m],vein);
    }
  }
  const onCrystal = harvesters.filter(m => m.order && m.order.rtype === 'crystal').length;
  // crystal piling up while the ore runs dry: everyone back on ore until the crystal bank is spent down to 400
  const glut = s.glut = p.res.crystal > 400 && (p.res.ore < 200 || !!s.glut);
  let wantCrystal = count(role.yard) > 0 && !glut ? Math.floor(harvesters.length / 4) - onCrystal : 0;
  if (glut) for (const m of harvesters) {
    if (!m.order || m.order.type !== 'harvest' || m.order.rtype !== 'crystal' || m.carry) continue;
    let a = null; for (const d of dropoffs) { a = nearestAsteroid(d, 'ore', 700); if (a) break; }
    if (!a) break;
    cmdHarvest([m], a);
  }
  if (wantCrystal > 0) {                 // nobody is idle: move a few ore harvesters over to crystal
    for (const m of harvesters) {
      if (wantCrystal <= 0) break;
      if (!m.order || m.order.type !== 'harvest' || m.order.rtype !== 'ore' || m.carry) continue;
      let a = null; for (const d of dropoffs) { a = nearestAsteroid(d, 'crystal', 700); if (a) break; }
      if (!a) break;
      cmdHarvest([m], a); wantCrystal--;
    }
  }
  for (const m of harvesters) {
    if (m.order) continue;
    let best = null, bd = Infinity;
    for (const d of dropoffs) {
      let a = wantCrystal > 0 ? nearestAsteroid(d, 'crystal', 700) : null;
      if (!a) a = nearestAsteroid(d, 'ore', 700) || nearestAsteroid(d, null, 700);
      if (a && holeDanger(a.x, a.y) > 600 && dist(a, m) < bd) { bd = dist(a, m); best = a; }
    }
    if (best) { cmdHarvest([m], best); if (best.type === 'crystal') wantCrystal--; }
  }

  // --- what station do we want next? (shared priority list, by role)
  const oreNearby = dropoffs.some(d => nearestAsteroid(d, 'ore', 700));
  // expand while the home field can still pay for it, not after the last rock is gone
  let oreLeft = 0;
  for (const a of G.ents) if (a.kind === 'asteroid' && a.type === 'ore' && !a.dead && minable(a) && dropoffs.some(d => dist(a, d) < 700)) oreLeft += a.amount;
  const expand = !oreNearby || (oreLeft < 1500 && !!aiFreshField(p, home, blds));
  let want = null, essential = false;
  if (F.rule !== 'burrow') {
    if (!hqs.length && !unbuilt(F.hq)) { want = F.hq; essential = true; }
    else if (sup.cap - sup.used <= 3 && sup.cap < MAX_SUPPLY && !unbuilt(role.supply)) { want = role.supply; essential = true; }
    else if (count(role.yard) < 1) { want = role.yard; essential = true; }
    else if (expand && !unbuilt(F.rule === 'anchor' ? role.supply : F.hq)) { want = F.rule === 'anchor' ? role.supply : F.hq; essential = true; }
    // With no passive RP, reserve ore for a first lab once the crystal is banked.
    else if (!count(role.lab) && harvesters.length>=8 && hasBuilding(p.id,role.yard) &&
             p.res.crystal>=BUILDINGS[role.lab].cost.crystal && !(p.alert && G.time-p.alert.time<10)) {
      want=role.lab; essential=true;
    }
    else if (count(role.turret) < 1 && G.time > 150) want = role.turret;
    else if (count(role.shield) < 1 && G.time > 300 && p.res.crystal >= 75) want = role.shield;
    else if (expansion && p.res.ore > BUILDINGS[expansion].cost.ore + 70) want = expansion;
    else if (F.rule === 'grid' && blueprint && p.res.crystal >= (BUILDINGS[blueprint].cost.crystal || 0)) want = blueprint;
    else if (count(role.yard) < Math.min(2, D.yards) && p.res.ore > 400) want = role.yard;
    else if (count(role.turret) < (s.personality==='Bastion'?5:3) && p.res.ore > 350) want = role.turret;
    else if (count(role.yard) < D.yards && p.res.ore > 800) want = role.yard;
  }
  // Charter spends every ore it gets, so it holds back the fleet, spare workers and optional stations briefly to afford a sun collector
  const sunSave = F.rule === 'grid' && G.time > 300 && G.time < 600 && G.suns.length && army.length >= 6 && count(role.sun) < 2 && !!aiSun(p, home, 5200);
  if (sunSave && !essential) want = null;
  const wantDef = want && BUILDINGS[want];
  const wantOk = want && canAfford(p, wantDef.cost) && (!wantDef.requires || hasBuilding(p.id, wantDef.requires));
  // Charter ships eat the ore as it comes in, so an optional station it only lacks ore for would never get built: hold
  // the fleet for it. Never while the base is under attack or the fleet is small (it must be half again the size of the
  // first attack wave; once it has attacked, its next wave is enough), for 90 s at most, and with a 30 s pause for the
  // yards after every hold.
  const fleetNow = army.reduce((n, u) => n + u.def.supply, 0), wave0 = Math.round(D.wave * F.ai.waveMult);
  const fleetOk = fleetNow >= (s.wave > wave0 ? Math.min(s.wave, wave0 * 1.5) : wave0 * 1.5);
  const canHold = F.rule === 'grid' && want && !essential && !wantOk && fleetOk && hqs.length && !(p.alert && G.time - p.alert.time < 10) &&
    p.res.crystal >= (wantDef.cost.crystal || 0) && (!wantDef.requires || hasBuilding(p.id, wantDef.requires));
  if (s.holdFor && (!canHold || s.holdFor !== want || G.time - s.holdT > 90)) { s.holdFor = null; s.holdOff = G.time + 30; }
  if (!s.holdFor && canHold && G.time >= (s.holdOff || 0)) { s.holdFor = want; s.holdT = G.time; }
  const oreHold = !!s.holdFor;

  if (F.rule === 'grid') aiBuildCharter(p, { want, wantOk, workers, harvesters, blds, hqs, home, safe });
  else if (F.rule === 'anchor') aiBuildCaravan(p, { want, wantOk, blds, hqs, packed, home, dropoffs, safe, harvesters, count });
  else essential = aiBuildMarrow(p, { workers, blds, hqs, home, sup, count, safe, D, expansion });

  // --- workers
  if (F.rule !== 'burrow' && !(want && essential && !wantOk && !oreNearby) && !(sunSave && harvesters.length >= 8)) {      // no income left: every ore goes to the expansion
    const goal = Math.min(D.workers, 12 * (dropoffs.length > 1 ? 2 : 1));
    for (const c of hqs) if (harvesters.length + c.queue.filter(q => q === F.worker).length < goal && c.queue.length < 1) cmdTrain(c, F.worker);
  }

  // --- fleet production (hold back while saving for something essential)
  const saving = F.rule === 'burrow' ? essential : (want && essential && !wantOk);
  if (!saving && !sunSave && !oreHold) {
    let supremes = units.filter(u => u.def.supreme).length + blds.reduce((n, b) => n + b.queue.filter(q => q === role.supreme).length, 0);
    // Production is constrained by actual income, supply, yards and difficulty.
    let fleetSup = army.reduce((n, u) => n + (u.def.supreme ? 0 : u.def.supply), 0) + blds.reduce((n, b) => n + b.queue.reduce((m, q) => m + (UNITS[q].dmg && !UNITS[q].supreme ? UNITS[q].supply * (UNITS[q].count || 1) : 0), 0), 0);
    const fleetCap = D.fleetMax;
    let supFree = sup.cap - sup.used;
    for (const y of blds) {
      if ((y.type !== role.yard && !y.def.factory) || !y.built || !y.powered || y.switchT > 0 || y.queue.length >= 2) continue;
      const SU = UNITS[role.supreme];
      if (supremes < 1 && D.supremeAt && G.time > D.supremeAt && hasBuilding(p.id, SU.requires) && supFree >= SU.supply) {
        if (canAfford(p, SU.cost)) { if (!cmdTrain(y, role.supreme)) { supremes++; supFree -= SU.supply; } continue; }
        if (p.res.iridium >= SU.cost.iridium && p.res.ore > SU.cost.ore * 0.6 && p.res.crystal > (SU.cost.crystal || 0) * 0.6 && army.length >= 8) continue;      // close: save up instead of spending
      }
      if (fleetSup >= fleetCap) continue;
      // Bring a ranged escort before adding more fragile rush ships.
      const escort=UNITS[role.mid];
      if(army.length>=3&&army.filter(u=>u.type===role.mid).length<Math.floor(army.length/4)&&
          canAfford(p,escort.cost)&&!cmdTrain(y,role.mid)){
        fleetSup+=escort.supply*(escort.count||1);continue;
      }
      let r = G.rand(), pick = role.light;
      if (G.rand() < 0.3) {                         // sometimes a specialist instead; never more than two of each unarmed kind
        const x = F.extras[Math.floor(G.rand() * F.extras.length)], xd = UNITS[x];
        const have = units.filter(u => u.type === x).length + blds.reduce((n, b) => n + b.queue.filter(q => q === x).length, 0);
        if (canAfford(p, xd.cost) && (!xd.requires || hasBuilding(p.id, xd.requires)) && have < (xd.support ? 2 : 6)) { cmdTrain(y, x); fleetSup += xd.supply; continue; }
      }
      for (const k of ['heavy', 'mid', 'extra', 'light']) {
        const w = F.ai.mix[k] || 0, t = role[k];
        const reserve=k==='heavy' && D.supremeAt && G.time>D.supremeAt-160 && !supremes &&
          p.res.iridium<SU.cost.iridium+UNITS[role.heavy].cost.iridium;
        if (!reserve && r < w && t && canAfford(p, UNITS[t].cost) && (!UNITS[t].requires || hasBuilding(p.id, UNITS[t].requires))) { pick = t; break; }
        r -= w;
      }
      if (canAfford(p, UNITS[pick].cost)) { cmdTrain(y, pick); fleetSup += UNITS[pick].supply * (UNITS[pick].count || 1); }
    }
  }

  aiAbilities(p, { army, blds, units });
  if (D.abilities) aiSpecials(p, { army });

  // --- sun collectors: tap the nearest sun once the base is running
  if (G.time > 240 && G.suns.length && F.rule !== 'burrow' && count(role.sun) < 2 && (F.rule === 'grid' ? G.time > 300 && army.length >= 6 && p.res.ore >= BUILDINGS[role.sun].cost.ore : p.res.crystal < 500 && p.res.ore >= BUILDINGS[role.sun].cost.ore + 50)) {
    const sun = aiSun(p, home, 5200);
    if (sun && F.rule === 'grid') {
      const builder = workers.find(m => !m.order) || workers.find(m => m.order.type === 'harvest' && !m.carry) || workers.find(m => m.order.type !== 'build');
      const a0 = Math.atan2(home.y - sun.y, home.x - sun.x);
      for (let i = 0; builder && i < 12; i++) {
        const a = a0 + (G.rand() - 0.5) * 2.4, d = SUN.corona + 50 + G.rand() * (SUN.ring - SUN.corona - 80);
        if (!cmdBuild(builder, role.sun, sun.x + Math.cos(a) * d, sun.y + Math.sin(a) * d)) break;
      }
    } else if (sun && F.rule === 'anchor') {
      const ark = hqs.find(b => !(b.switchT > 0));
      if (ark && !ark.queue.length) cmdTrain(ark, role.sun + '_p');
    }
  }

  aiFleet(p,home,army,blds);
}

const fleetWeight=u=>u.def.dmg ? u.def.supply*clamp(u.hp/u.maxHp,.25,1) : 0;
const combatPower=ships=>ships.reduce((total,u)=>total+fleetWeight(u),0);

// Remember forces seen by our ships, not the human player's fog of war.
// An old report gradually loses weight, so a single sighting can't deter us forever.
function aiIntel(p,army,bases){
  const reports=p.ai.reports??=new Map();
  for(const [id,r] of reports)if(G.time-r.at>100)reports.delete(id);
  for(const eye of [...army,...bases]){
    if(eye.dead||eye.jammed||eye.kind==='building'&&!stationOnline(eye))continue;
    const range=eye.def.sight||320;
    for(const e of near(eye.x,eye.y,range)){
      if(e.owner<0||e.owner===p.id||e.dead||dist(e,eye)>range||hiddenFrom(e,eye))continue;
      const power=e.kind==='unit'?fleetWeight(e):e.def.shield?5:e.def.dmg?4:0;
      if(power)reports.set(e.id,{x:e.x,y:e.y,owner:e.owner,power,at:G.time});
    }
  }
}
function aiResistance(p,t,radius=620){
  let total=0;
  for(const r of p.ai.reports.values())if(r.owner===t.owner&&dist(t,r)<radius)
    total+=r.power*(1-(G.time-r.at)/100);
  return total;
}
function aiPickTarget(p,home){
  let best=null,score=Infinity;
  const raider=p.ai.personality==='Raider';
  for(const e of G.ents){
    if(e.owner<0||e.owner===p.id||e.dead||!isBase(e))continue;
    const economy=e.def.dropoff||e.def.income||e.def.sunYield;
    const value=raider&&economy?.66:e.def.produces?.83:e.def.shield||e.def.dmg?1.24:1;
    const retry=p.ai.avoid===e.id&&p.ai.avoidUntil>G.time?1.9:1;
    const risk=aiResistance(p,e);
    const cost=(dist(home,e)+risk*(raider?140:82))*value*retry*(e.def.raidWeight||1);
    if(cost<score){score=cost;best=e;}
  }
  return best;
}
function aiFleet(p,home,army,bases){
  const s=p.ai,D=s.diff,raider=s.personality==='Raider',fort=s.personality==='Bastion';
  aiIntel(p,army,bases);
  const free=u=>!(u.fleeUntil>G.time||u.switchT>0||u.armT>0);
  const fresh=army.filter(free);
  const c=G.size/2,a=Math.atan2(c-home.y,c-home.x);
  const rally={x:home.x+260*Math.cos(a),y:home.y+260*Math.sin(a)};
  const danger=p.alert&&G.time-p.alert.time<8&&dist(home,p.alert)<750;
  const group=s.sortie;
  const reserves=fresh.filter(u=>!group?.ids.has(u.id));
  // Newly trained ships always form the next group. Never send singles across the map.
  const guard=reserves.filter(u=>!u.braced&&(!u.order||u.order.type==='move'));
  if(danger){
    const local=guard.filter(u=>dist(u,home)<850);
    if(local.length)cmdMove(local,p.alert.x,p.alert.y,true);
  }else{
    const stray=guard.filter(u=>!u.order&&dist(u,rally)>175);
    if(stray.length)cmdMove(stray,rally.x,rally.y,false);
  }
  if(group){
    const members=army.filter(u=>group.ids.has(u.id));
    const active=members.filter(free),power=combatPower(active);
    let t=getEnt(s.target);
    const center={x:0,y:0};
    for(const u of active){center.x+=u.x/active.length;center.y+=u.y/active.length;}
    // Exploit a breach with the current group only. An intact strike force
    // can finish nearby objectives without marching home between stations.
    if(!t&&!danger&&power>=group.initial*.7&&active.length>=4){
      const next=aiPickTarget(p,center);
      if(next&&dist(center,next)<850&&aiResistance(p,next)<power*1.2){
        t=next;s.target=t.id;group.best=dist(center,t);group.progress=G.time;
        cmdMove(active.filter(u=>!u.braced),t.x,t.y,true);
      }
    }
    const remaining=t?dist(center,t):0;
    if(remaining<group.best-75){group.best=remaining;group.progress=G.time;}
    const fighting=active.some(u=>G.time-u.firedAt<3||G.time-u.lastHit<3);
    const outmatched=t&&remaining<900&&aiResistance(p,t)>power*(fort?1.35:1.7);
    const recall=danger&&combatPower(reserves)<Math.max(4,power*.3);
    if(!t||t.owner===p.id||recall||power<group.initial*.45||active.length<3||
        outmatched||(!fighting&&G.time-group.progress>36)||G.time-group.progress>115){
      if(t&&!recall){s.avoid=t.id;s.avoidUntil=G.time+120;}
      for(const u of members){
        delete u.marchSpeed;
        if(u.braced&&hasAbility(u,'brace'))cmdAbility([u],'brace');
      }
      cmdMove(active,recall?p.alert.x:rally.x,recall?p.alert.y:rally.y,!!recall);
      s.sortie=null;s.attacking=false;s.target=null;
      return;
    }
    // Cruise at the escort's pace until the group reaches engagement range.
    // Release the speed limit immediately for combat or emergency evasion.
    const cruise=!fighting&&remaining>620;
    const speed=cruise?Math.min(...active.map(u=>u.def.speed)):Infinity;
    for(const u of members)u.marchSpeed=cruise&&free(u)?speed:Infinity;
    const idle=active.filter(u=>!u.order&&!u.braced);
    if(idle.length)cmdMove(idle,t.x,t.y,true);
    return;
  }
  if(danger)return;
  const ready=fresh.filter(u=>dist(u,rally)<410&&!u.braced&&u.hp>=u.maxHp*.55&&
    (!u.order||u.order.type==='move'));
  const armed=ready.filter(u=>u.def.dmg);
  if(armed.length<(raider?5:7))return;
  const target=aiPickTarget(p,home);if(!target)return;
  const reserve=fort?3:raider?1:2;
  // Leave a guard on the approach and require a credible fighting force even
  // when a single capital ship or several support ships supply most of the mass.
  const watch=new Set(armed.slice().sort((a,b)=>a.def.supply-b.def.supply).slice(0,reserve));
  const squad=ready.filter(u=>!watch.has(u));
  const power=combatPower(squad);
  const resistance=aiResistance(p,target);
  const needed=Math.min(D.waveMax,Math.max(s.wave,Math.ceil(resistance*(raider?1:1.25))));
  if(power<needed||squad.filter(u=>u.def.dmg).length<4)return;
  s.attacking=true;s.target=target.id;
  s.sortie={ids:new Set(squad.map(u=>u.id)),initial:power,best:dist(rally,target),progress:G.time};
  s.wave=Math.min(s.wave+D.waveGrow,D.waveMax);
  const speed=Math.min(...squad.map(u=>u.def.speed));
  for(const u of squad)u.marchSpeed=speed;
  cmdMove(squad,target.x,target.y,true);
}

/* ---- Charter: a miner constructs it, inside the power field ---- */
function aiBuildCharter(p, c) {
  const { workers, blds, home } = c;
  const builder = workers.find(m => !m.order) || workers.find(m => m.order.type === 'harvest' && !m.carry) || workers.find(m => m.order.type !== 'build');
  if (!builder) return;
  // a station dropped between a drop-off and its rocks jams the miners, so those lanes stay clear
  const drops = blds.filter(isDropoff);
  const rocks = G.ents.filter(a => a.kind === 'asteroid' && !a.dead && minable(a) && drops.some(d => dist(a, d) < 700));
  const inLane = (x, y, r) => drops.some(d => rocks.some(a => {
    const dx = a.x - d.x, dy = a.y - d.y, l2 = dx * dx + dy * dy;
    if (l2 >= 700 * 700) return false;
    const k = clamp(((x - d.x) * dx + (y - d.y) * dy) / (l2 || 1), 0, 1);
    return Math.hypot(d.x + dx * k - x, d.y + dy * k - y) < r + 36;
  }));
  const place = (want, anchor, minD, maxD) => {
    for (let i = 0; i < 30; i++) {
      const a = G.rand() * 6.28, d = minD + G.rand() * (maxD - minD);
      const x = anchor.x + Math.cos(a) * d, y = anchor.y + Math.sin(a) * d;
      if (want !== 'command' && inLane(x, y, BUILDINGS[want].radius)) continue;
      if (c.safe(x, y) && canPlace(want, x, y, p.id) && !cmdBuild(builder, want, x, y)) return true;
    }
    return false;
  };
  // an expansion that lost its Reactor is switched off: re-link it first (if a Reactor can reach it, and never ahead of a lost Command Station)
  const dark = c.hqs.length && blds.find(b => b.built && !b.powered);
  if (dark && !workers.some(m => m.order && m.order.type === 'build' && m.order.btype === 'reactor') && canAfford(p, BUILDINGS.reactor.cost) &&
    place('reactor', dark, dark.r + BUILDINGS.reactor.radius + 30, 330)) return;
  const want = c.want;
  if (!want || !c.wantOk) return;
  const def = BUILDINGS[want];
  let anchor = home, minD = anchor.r + def.radius + 30, maxD = 420;
  if (def.tech || want === 'lab') maxD = 310;
  if (want === 'command') {            // expand next to the closest untouched ore
    const best = aiFreshField(p, home, blds);
    if (best) { anchor = best; minD = best.r + def.radius + 60; maxD = 260; }
  } else if (want === 'reactor' && G.rand() < 0.5) {
    // push the grid outward: put some Reactors near the edge of an existing field
    const srcs = blds.filter(b => b.def.field && b.built);
    if (srcs.length) { anchor = srcs[Math.floor(G.rand() * srcs.length)]; minD = anchor.def.field * 0.55; maxD = anchor.def.field * 0.95; }
  }
  place(want, anchor, minD, maxD);
}
// the nearest ore asteroid that nobody of ours is set up next to
function aiFreshField(p, home, blds) {
  let best = null, bd = Infinity;
  for (const a of G.ents) {
    if (a.kind !== 'asteroid' || a.type !== 'ore' || a.amount < 600 || !minable(a)) continue;
    if (blds.some(b => b.def.dropoff && dist(a, b) < 700) || holeDanger(a.x, a.y) < 700) continue;
    const d = dist(a, home); if (d < bd) { bd = d; best = a; }
  }
  return best;
}

/* ---- Caravan: the Ark builds a station-ship, which flies to a site and anchors ---- */
function aiBuildCaravan(p, c) {
  const { want, wantOk, blds, hqs, packed, home, dropoffs } = c;
  const ark = hqs.find(b => !(b.switchT > 0));
  if (want && wantOk) {
    if (want === 'ark') { const f = blds.find(b => b.type === 'foundry' && b.built && !(b.switchT > 0)); if (f && f.queue.length < 2) cmdTrain(f, 'ark_p'); }
    else if (ark && ark.queue.filter(q => q.endsWith('_p')).length < 1) cmdTrain(ark, want + '_p');
  }
  for (const u of packed) {
    if (u.switchT > 0 || (u.fleeUntil && G.time < u.fleeUntil)) continue;
    if (u.aiSite && !u.order) {
      if (Math.hypot(u.x - u.aiSite.x, u.y - u.aiSite.y) < 40 && !cmdAbility([u], 'anchor')) { u.aiSite = null; continue; }
      u.aiSite = null;                    // could not get there or no room: choose again
    }
    if (u.order) {                        // wedged on the way: drop the site, back out of the gap, then choose another
      if (!aiStalled(u)) continue;
      const o = u.order, back = Math.atan2(u.y - o.y, u.x - o.x) + G.rand() * 2 - 1;
      u.aiSite = null; u.aiMark = null;
      setOrder(u, { type: 'move', x: clamp(u.x + Math.cos(back) * 160, 80, G.size - 80), y: clamp(u.y + Math.sin(back) * 160, 80, G.size - 80) });
      continue;
    }
    u.aiMark = null;
    const t = u.def.deploysTo, def = BUILDINGS[t];
    let anchor = blds.find(b => b.type === 'ark') || home, minD = 110, maxD = 400;
    if (def.tech || t === 'chartroom') maxD = 310;
    if (t === 'hauler') {                 // right beside the rocks: at home first, then at a fresh field
      const homeRock = dropoffs.length && !blds.some(b => b.type === 'hauler') ? nearestAsteroid(home, 'ore', 700) : null;
      const rock = homeRock || aiFreshField(p, home, blds) || nearestAsteroid(home, 'ore', 1500);
      if (rock) { anchor = rock; minD = rock.r + def.radius + 24; maxD = minD + 60; }
    } else if (t === 'ark') { anchor = u; minD = 0; maxD = 300; }
    else if (def.needsSun) {
      const sun = aiSun(p, home, 6000);
      if (!sun) { pay(p, def.cost, -1); kill(u, 'quiet'); continue; }      // every sun is full: scrap it and take the ore back
      anchor = sun; minD = SUN.corona + 45; maxD = SUN.ring - 35;
    }
    if (anchor === u && roomFor(t, u.x, u.y)) { if (!cmdAbility([u], 'anchor')) continue; }
    for (let i = 0; i < 30; i++) {
      const a = G.rand() * 6.28, d = minD + G.rand() * (maxD - minD);
      const x = clamp(anchor.x + Math.cos(a) * d, 80, G.size - 80), y = clamp(anchor.y + Math.sin(a) * d, 80, G.size - 80);
      if (!c.safe(x, y) || !roomFor(t, x, y) || sunError(t, x, y)) continue;
      if (i < 20 && !aiPathClear(u, x, y)) continue;        // prefer a site it can fly straight to
      if (packed.some(o => o !== u && o.aiSite && Math.hypot(o.aiSite.x - x, o.aiSite.y - y) < 110)) continue;
      u.aiSite = { x, y }; setOrder(u, { type: 'move', x, y });
      break;
    }
    if (!u.aiSite && !def.needsSun && t !== 'ark') {          // nowhere good: settle next to home rather than drift forever
      for (let i = 0; i < 20; i++) {
        const a = G.rand() * 6.28, d = 120 + G.rand() * 380, x = clamp(home.x + Math.cos(a) * d, 80, G.size - 80), y = clamp(home.y + Math.sin(a) * d, 80, G.size - 80);
        if (!roomFor(t, x, y) || sunError(t, x, y)) continue;
        u.aiSite = { x, y }; setOrder(u, { type: 'move', x, y }); break;
      }
    }
  }
}

/* ---- Marrow: each idle Grub burrows into a rock. Returns true while saving for something essential. ---- */
function aiBuildMarrow(p, c) {
  const { workers, blds, hqs, home, sup, count, D } = c;
  const bores = count('bore'), cradles = count('cradle'), skip = p.ai.skip || {};
  // spent Bores (husks) do not count toward the cap
  const liveBores = blds.filter(b => b.type === 'bore' && b.host).length + workers.filter(w => w.order && w.order.type === 'build' && w.order.btype === 'bore').length;
  const free = (pos, type, maxD) => {
    let best = null, bd = maxD;
    for (const a of G.ents) {
      if (a.kind !== 'asteroid' || !canHost(a) || (!type && a.type==='iridium') || (type && a.type !== type) || a.def.gives === 'ore' && a.type === 'wreck') continue;
      if (holeDanger(a.x, a.y) < 480 || skip[a.id] > G.time) continue;
      if (workers.some(w => w.order && w.order.type === 'build' && w.order.host === a.id)) continue;
      const d = dist(a, pos); if (d < bd) { bd = d; best = a; }
    }
    return best;
  };
  const nearHive = (type, maxD) => { let best = null, bd = Infinity; for (const h of hqs.length ? hqs : [home]) { const a = free(h, type, maxD); if (a && dist(a, h) < bd) { bd = dist(a, h); best = a; } } return best; };
  // what a Grub should grow next: [station, asteroid]
  const plan = () => {
    const can = t => canAfford(p, BUILDINGS[t].cost) && (!BUILDINGS[t].requires || hasBuilding(p.id, BUILDINGS[t].requires));
    const spot = () => nearHive('basalt', 525) || nearHive(null, 800) || nearHive(null, 1400);
    if (!hqs.length && !count('heartrock')) return can('heartrock') ? ['heartrock', free(home, 'ore', 3000)] : ['save'];
    if (cradles < 1 && bores >= 4 && spot()) return can('cradle') ? ['cradle', spot()] : ['save'];
    const low = sup.cap - sup.used <= 3 && sup.cap < MAX_SUPPLY;
    const rock = (cradles && bores % 4 === 3 ? nearHive('crystal', 800) : null) || nearHive('ore', 800) || nearHive('crystal', 800) || (low ? nearHive('ore', 1400) : null);
    if(cradles && bores>=5 && p.res.iridium<48 &&
       !blds.some(b=>b.type==='bore' && getEnt(b.host)?.type==='iridium') &&
       !workers.some(w=>getEnt(w.order?.host)?.type==='iridium')){
      const seam=nearHive('iridium',G.size*.72);
      if(seam)return ['bore',seam];
    }
    if (bores < 5 || low) { if (rock) return ['bore', rock]; }
    if (count('spine') < 1 && G.time > 150 && can('spine') && spot()) return ['spine', spot()];
    if (count('deepvein') < 1 && bores >= 7 && can('deepvein') && spot()) return ['deepvein', spot()];
    if (count('carapace') < 1 && G.time > 300 && can('carapace') && spot()) return ['carapace', spot()];
    if (G.time > 240 && G.suns.length && count('sunroot') < 2 && p.res.crystal < 500 && can('sunroot')) {      // tap a sun through one of its ember rocks
      const sun = aiSun(p, home, 5200);                 // the ember rock on the near side, so the Grub does not cross the corona
      const er = sun && G.ents.filter(a => a.ember && !a.dead && canHost(a) && Math.hypot(a.x - sun.x, a.y - sun.y) <= SUN.ring).sort((a, b) => dist(a, home) - dist(b, home))[0];
      if (er && !sunError('sunroot', er.x, er.y)) return ['sunroot', er];
    }
    if (c.expansion && !count(c.expansion) && p.res.ore > BUILDINGS[c.expansion].cost.ore + 50) {
      const host=spot(); if (host) return [c.expansion, host];
    }
    if (rock && liveBores < D.workers) return ['bore', rock];
    if (cradles < Math.min(2, D.yards) && p.res.ore > 400 && spot()) return ['cradle', spot()];
    if (count('spine') < 3 && p.res.ore > 350 && spot()) return ['spine', spot()];
    if (cradles < D.yards && p.res.ore > 800 && spot()) return ['cradle', spot()];
    if (!nearHive('ore', 800) && p.res.ore >= 300 && count('heartrock') < 4) {       // out of rocks: found a new hive in a fresh field
      let best = null, bd = Infinity;
      for (const a of G.ents) {
        if (a.kind !== 'asteroid' || a.type !== 'ore' || a.amount < 600 || !canHost(a) || holeDanger(a.x, a.y) < 700) continue;
        if (blds.some(b => b.type === 'heartrock' && dist(a, b) < 800)) continue;
        const d = dist(a, home); if (d < bd) { bd = d; best = a; }
      }
      if (best) return ['heartrock', best];
    }
    return null;
  };
  let saving = false, idle = 0;
  for (const g of workers) {
    if (g.order || (g.fleeUntil && G.time < g.fleeUntil)) continue;
    const pl = plan();
    if (!pl) { idle++; continue; }
    if (pl[0] === 'save') { saving = true; idle++; continue; }
    if (!pl[1] || cmdBuild(g, pl[0], pl[1].x, pl[1].y)) idle++;
  }
  // hatch a Grub whenever there is something for it to do and none is waiting
  const next = plan();
  if (next && next[0] !== 'save' && !idle) {
    const hatching = blds.reduce((n, b) => n + b.queue.filter(q => q === 'grub').length, 0);
    for (const h of hqs) if (!hatching && h.queue.length < 1) { cmdTrain(h, 'grub'); break; }
  }
  if (next && next[0] === 'save') saving = true;
  return saving;
}

// true once a unit with an order has made no headway for 10 s
function aiStalled(u) {
  const m = u.aiMark;
  if (!m || u.switchT > 0 || Math.hypot(u.x - m.x, u.y - m.y) > 20) { u.aiMark = { x: u.x, y: u.y, t: G.time }; return false; }
  return G.time - m.t > 10;
}
// no station or asteroid on the straight line from a ship to a point
function aiPathClear(u, x, y) {
  const dx = x - u.x, dy = y - u.y, l2 = dx * dx + dy * dy || 1;
  for (const e of G.ents) {
    if (e.kind === 'unit' || e.dead || isScrap(e)) continue;
    const k = clamp(((e.x - u.x) * dx + (e.y - u.y) * dy) / l2, 0, 1);
    if (Math.hypot(u.x + dx * k - e.x, u.y + dy * k - e.y) < e.r + u.r) return false;
  }
  return true;
}

/* ---- active abilities ---- */
function aiAbilities(p, c) {
  const s = p.ai, easy = !s.diff.abilities;
  if (easy) return;
  for (const u of c.army) {
    if (u.switchT > 0) continue;
    if (hasAbility(u, 'brace')) {                  // dig in when sieging a station or facing a crowd
      const R = u.def.range * ABILITIES.brace.rangeMult;
      if (!u.braced) {
        const t = acquire(u, R);
        if (t && (t.kind === 'building' || near(u.x, u.y, 450).filter(o => o.owner >= 0 && o.owner !== p.id && o.kind === 'unit').length >= 3)) cmdAbility([u], 'brace');
      } else if (!acquire(u, R + 100)) { if ((u.aiCalm = (u.aiCalm || 0) + 1) >= 2) { u.aiCalm = 0; cmdAbility([u], 'brace'); } }
      else u.aiCalm = 0;
    }
    if (hasAbility(u, 'barrage') && !abilityLeft(u, 'barrage')) {
      let best = null, bd = ABILITIES.barrage.range;
      for (const o of near(u.x, u.y, bd)) { if (o.owner < 0 || o.owner === p.id || o.kind !== 'building') continue; const d = dist(o, u); if (d < bd) { bd = d; best = o; } }
      if (best) cmdAbility([u], 'barrage', { x: best.x, y: best.y });
    }
    if (hasAbility(u, 'broadside') && !abilityLeft(u, 'broadside') && acquire(u, u.def.range)) cmdAbility([u], 'broadside');
    if (hasAbility(u, 'devour') && !abilityLeft(u, 'devour') && u.hp < u.maxHp * 0.6) cmdAbility([u], 'devour');
  }
  if (easy) return;
  for (const b of c.blds) {
    if (!b.built || b.switchT > 0) continue;
    if (hasAbility(b, 'overcharge') && !abilityLeft(b, 'overcharge') && p.res.crystal >= 75) {
      const busy = c.blds.some(y => y.queue.length >= 2 && dist(y, b) <= b.def.field);
      if (busy && !acquire(b, 900)) cmdAbility([b], 'overcharge');
    }
    if (hasAbility(b, 'bulkheads') && !abilityLeft(b, 'bulkheads') && p.res.crystal >= 50) {
      if (c.blds.some(o => dist(o, b) <= 900 && o.hp < o.maxHp * 0.6 && G.time - o.lastHit < 2)) cmdAbility([b], 'bulkheads');
    }
    if (hasAbility(b, 'gorge') && !abilityLeft(b, 'gorge') && b.host) {
      const a = getEnt(b.host);
      if (a && a.amount > 200 && !acquire(b, 600)) cmdAbility([b], 'gorge');
    }
    if (hasAbility(b, 'slipstream') && !abilityLeft(b, 'slipstream')) {
      const hurt = c.units.filter(u => dist(u, b) < 650 && G.time - u.lastHit < 2 && u.hp < u.maxHp * 0.5).length;
      if (hurt >= 3 && !s.attacking) cmdAbility([b], 'slipstream');
    }
  }
  // Slingstone: while attacking, hurl a spent or nearly spent Bore at an enemy station in reach
  if (s.attacking && G.time - s.lastSling > 20) {
    const A = ABILITIES.slingstone;
    const bores = c.blds.filter(b => hasAbility(b, 'slingstone') && !b.sling && (!b.host || (getEnt(b.host)?.type!=='iridium' && (getEnt(b.host) || {}).amount < 400)));
    if (bores.length && (p.res.crystal >= A.cost.crystal || bores.some(b => !b.host))) {
      for (const e of G.ents) {
        if (e.owner < 0 || e.owner === p.id || e.kind !== 'building') continue;
        const inReach = bores.filter(b => dist(b, e) <= A.range);
        if (inReach.length && !cmdAbility(inReach, 'slingstone', { x: e.x, y: e.y })) { s.lastSling = G.time; break; }
      }
    }
  }
}

/* ---- reacting to space events: get ships out of a black hole's reach and out of a meteor band ---- */
function aiEvents(p, units) {
  for (const ev of G.events) {
    if (ev.state !== 'active') continue;
    let cx, cy, R;
    if (ev.type === 'blackhole') { cx = ev.x; cy = ev.y; R = EVENTS.blackhole.pull + 80; }
    else if (ev.type === 'meteors') { cx = ev.x; cy = ev.y; R = 0; }
    else continue;
    for (const u of units) {
      if (u.switchT > 0 || u.armT > 0) continue;
      let dx = u.x - cx, dy = u.y - cy, d = Math.hypot(dx, dy) || 1;
      if (ev.type === 'meteors') {
        const C = EVENTS.meteors, al = dx * Math.cos(ev.a) + dy * Math.sin(ev.a), ac = -dx * Math.sin(ev.a) + dy * Math.cos(ev.a);
        if (Math.abs(al) > C.halfLen + 60 || Math.abs(ac) > C.halfWid + 60) continue;
        const sgn = ac >= 0 ? 1 : -1;                               // leave sideways, the short way
        setOrder(u, { type: 'move', x: clamp(u.x - Math.sin(ev.a) * sgn * (C.halfWid + 160 - Math.abs(ac)), 20, G.size - 20), y: clamp(u.y + Math.cos(ev.a) * sgn * (C.halfWid + 160 - Math.abs(ac)), 20, G.size - 20) });
        u.fleeUntil = G.time + 4;
        continue;
      }
      if (d > R) continue;
      // flee straight away from the hole, or sideways if it is heading right at us
      const hx = ev.x1 - ev.x0, hy = ev.y1 - ev.y0, hl = Math.hypot(hx, hy) || 1;
      if ((dx * hx + dy * hy) / (d * hl) > 0.7) { const sgn = dx * -hy + dy * hx >= 0 ? 1 : -1; dx = -hy / hl * sgn; dy = hx / hl * sgn; d = 1; }
      if (u.braced) cmdAbility([u], 'brace');
      setOrder(u, { type: 'move', x: clamp(cx + dx / d * (R + 260), 20, G.size - 20), y: clamp(cy + dy / d * (R + 260), 20, G.size - 20) });
      u.fleeUntil = G.time + 5;
    }
  }
}
