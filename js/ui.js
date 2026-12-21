'use strict';
/* ------------------------------------------------------------------
   Player input (mouse / keyboard), selection, HUD and command card.
------------------------------------------------------------------- */

const UI = {
  sel: [], mode: null, drag: null, groups: {}, keys: {}, lastClick: { t: 0, type: null },
  mouse: { x: 0, y: 0, wx: 0, wy: 0, inWindow: false }, cardSig: '', paused: false, mmDrag: false,
};
const $ = id => document.getElementById(id);
const costText = (c, sup) => [c.ore && c.ore + ' ore', c.crystal && c.crystal + ' crystal', c.iridium && c.iridium + ' iridium', sup && sup + ' supply'].filter(Boolean).join(' · ');
// compact cost for the command card: numbers with the same resource icons as the top bar
// (with a player given, a resource that player is short of is marked so the button shows what is missing)
const costHTML = (c, sup, p) => [['ore', 'ore'], ['crystal', 'crystal'], ['iridium', 'iridium']].filter(([k]) => c[k])
  .map(([k, ico]) => '<span class="c' + (p && (p.res[k] || 0) < c[k] ? ' short' : '') + '">' + c[k] + '<i class="ico ' + ico + '"></i></span>').join('') + (sup ? '<span class="c">' + sup + '<i class="ico sup"></i></span>' : '');
// "Need 120 more ore and 40 more crystal", or '' when the player can pay
function shortOf(p, c) {
  const need = ['ore', 'crystal', 'iridium'].filter(k => (c[k] || 0) > (p.res[k] || 0)).map(k => Math.ceil(c[k] - (p.res[k] || 0)) + ' more ' + k);
  return need.length ? 'Need ' + need.join(' and ') : '';
}
// Why an order would be refused before resources are even counted: a missing station, the supreme-unit time gate
// (trainLock in game.js) or the one-per-headquarters limit. Returns the reason, or ''. Shown on the button before the click.
function gateOf(d, utype, btype) {
  if (d.requires && !hasBuilding(G.human, d.requires)) return 'Requires ' + BUILDINGS[d.requires].name;
  if (utype && UNITS[utype].supreme) {
    const lock = typeof trainLock === 'function' ? trainLock(utype)
      : G.time < SUPREME_UNLOCK ? 'Supreme units unlock at ' + Math.floor(SUPREME_UNLOCK / 60) + ':' + String(SUPREME_UNLOCK % 60).padStart(2, '0') : null;
    if (lock) return lock;
  }
  const station = btype || (utype && UNITS[utype].deploysTo);
  return (station && typeof incomeError === 'function' && incomeError(G.human, station)) || '';
}
// the same reason, short enough for the line under the button
function gateSub(g) {
  const at = /unlock at ([\d:]+)/i.exec(g);
  return g.startsWith('Requires ') ? 'Needs ' + g.slice(9) : at ? 'Unlocks at ' + at[1] : 'Limit reached';
}
// writes text into the HUD only when it changed (most frames nothing did)
function setText(el, text) { if (el._text !== text) { el._text = text; el.textContent = text; } }
// command-card pictures: one PNG per key in assets/icons (keep this list in step with that folder)
const ICONS = new Set(('aegis anchor ark ark_p attack barrage becalm bore brace broadside brood bulkheads burrow cancel carapace chartroom chartroom_p command cradle cruiser crystal cutter ' +
  'deepvein detonate devour driftmine fighter foundry foundry_p frigate fuse gorge grub gunraft gunraft_p harpooner hauler hauler_p heartrock hulk lab lancer larva leech leviathan lurk maw miner mite ' +
  'ore overcharge picket reactor refinery shard shipyard skiff slingstone slipstream solar sovereign sow sower spine squall stop sunroot sunsail sunsail_p tug turret veil veil_p warden windjammer worldeater wreck').split(' '));

for (const k of ['iridium', ...Object.values(BLUEPRINTS).flat(), ...BLUEPRINTS.caravan.map(id=>id+'_p')]) ICONS.add(k);

function initUI() {
  initResearchUI();
  initProductionUI();initOperations();
  // Cycle explored seams without changing selection, so a worker can mine immediately.
  let previousVein=null;
  $('findIr').addEventListener('click',()=>{
    if(!G)return;
    const p=G.players[G.human];
    const home=UI.sel.find(mine)||p.start;
    const rocks=G.ents.filter(e=>e.type==='iridium' && !e.dead && isVisible(e) &&
      (!e.host || !isVisible(getEnt(e.host)||e))).sort((a,b)=>dist(home,a)-dist(home,b));
    if(!rocks.length){say('Explore for lime Ir markers · no known free veins');return;}
    const rock=rocks[(rocks.indexOf(previousVein)+1)%rocks.length];
    previousVein=rock;
    centerCam(rock.x,rock.y);ping(rock.x,rock.y,rock.def.color);
    say(p.faction==='marrow'?'Right-click with a Grub to grow a Bore':'Right-click with a '+UNITS[FACTIONS[p.faction].worker].name+' to extract iridium');
  });
  // HUD buttons must not keep keyboard focus after a click, or Enter and Space would press them again mid-game.
  for (const id of ['topbar','forecast','bottom']) $(id).addEventListener('mousedown',ev=>{ if(ev.target.closest('button'))ev.preventDefault(); });
  $('hud').addEventListener('click',ev=>{ const b=ev.target.closest('button'); if(b&&b===document.activeElement)b.blur(); });
  const cvs = $('game');
  window.addEventListener('mousemove', ev => {
    UI.mouse.control = !!ev.target.closest?.('button,#minimap,#opsPanel,#workshop,input,select,[role="button"]');
    UI.mouse.x = ev.clientX; UI.mouse.y = ev.clientY; UI.mouse.inWindow = true;
    if (G) { const w = screenToWorld(ev.clientX, ev.clientY); UI.mouse.wx = w.x; UI.mouse.wy = w.y; }
    if (UI.drag && Math.hypot(ev.clientX - UI.drag.sx, ev.clientY - UI.drag.sy) > 6) UI.drag.active = true;
    if (UI.mmDrag) minimapJump(ev);
  });
  document.addEventListener('mouseleave', () => { UI.mouse.inWindow = false; });
  cvs.addEventListener('mousedown', ev => { if (G && ev.button === 0) leftDown(ev); });
  window.addEventListener('mouseup', ev => {
    UI.mmDrag = false;
    if (G && ev.button === 0 && UI.drag) { finishDrag(ev); UI.drag = null; }
  });
  cvs.addEventListener('contextmenu', ev => { ev.preventDefault(); if (G) rightClick(UI.mouse.wx, UI.mouse.wy); });
  cvs.addEventListener('wheel', ev => {
    ev.preventDefault(); if (!G) return;
    const before = screenToWorld(UI.mouse.x, UI.mouse.y);
    cam.zoom = clamp(cam.zoom * (ev.deltaY < 0 ? 1.1 : 0.9), 0.2, 2.15); aimCamera();
    const after = screenToWorld(UI.mouse.x, UI.mouse.y);              // keep the point under the cursor in place
    cam.x += before.x - after.x; cam.y += before.y - after.y; clampCam();
  }, { passive: false });
  const mm = $('minimap');
  mm.addEventListener('mousedown', ev => {
    if (!G) return;
    if (ev.button === 0) { UI.mmDrag = true; minimapJump(ev); }
  });
  mm.addEventListener('contextmenu', ev => {
    ev.preventDefault(); if (!G) return;
    const r = mm.getBoundingClientRect();
    rightClick((ev.clientX - r.left) / r.width * G.size, (ev.clientY - r.top) / r.height * G.size, true);
  });
  $('forecast').addEventListener('click', ev => {
    const i = ev.target.dataset && ev.target.dataset.i, e = G && G.events[i];
    if (e) { const s = eventSpot(e); centerCam(s.x, s.y); }
  });
  $('card').addEventListener('click', ev => {
    const btn = ev.target.closest && ev.target.closest('.cmd'), b = G && btn && UI.card && UI.card[btn.dataset.i];
    if (b) b.run();
  });
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', ev => { UI.keys[ev.key] = false; });
  window.addEventListener('blur', () => { UI.keys = {}; UI.mouse.inWindow = false; });
}

function minimapJump(ev) {
  const r = $('minimap').getBoundingClientRect();
  centerCam(clamp((ev.clientX - r.left) / r.width, 0, 1) * G.size, clamp((ev.clientY - r.top) / r.height, 0, 1) * G.size);
}

/* ---------------- selection helpers ---------------- */

const mine = e => e.owner === G.human;
const selUnits = () => UI.sel.filter(e => mine(e) && e.kind === 'unit');
const selBuildings = () => UI.sel.filter(e => mine(e) && e.kind === 'building');

function entityAt(wx, wy) {
  // pick in screen space: ships are drawn hovering above the plane, so test the model's pixel position (and its ground ring)
  let best = null, bs = Infinity;
  const c = worldToScreen(wx, wy, 0);
  for (const e of near(wx, wy, 120)) {
    if (!inSight(e)) continue;
    let d = Math.hypot(e.x - wx, e.y - wy);
    const h = flyH(e), p = h ? worldToScreen(e.x, e.y, h) : null;
    if (p && p.s > 0 && c.s > 0) d = Math.min(d, Math.hypot(p.x - c.x, p.y - c.y) / p.s);
    if (d > e.r + 6) continue;
    const s = d + (e.kind === 'unit' ? 0 : e.kind === 'building' ? 20 : 40);
    if (s < bs) { bs = s; best = e; }
  }
  return best;
}
function ping(x, y, color) { addFx('ring', x, y, { size: 22, life: 0.35, color, shrink: true, ui: true }); }

/* ---------------- mouse ---------------- */

function leftDown(ev) {
  const wx = UI.mouse.wx, wy = UI.mouse.wy;
  if(UI.mode?.type==='operation'){targetOperation(wx,wy);return;}
  if (UI.mode && UI.mode.type === 'place') {
    const miners = selUnits().filter(u => u.def.builder);
    if (!miners.length) { UI.mode = null; return; }
    // pick the closest miner that is not already on its way to build something
    miners.sort((a, b) => ((a.order && a.order.type === 'build') - (b.order && b.order.type === 'build')) || (Math.hypot(a.x - wx, a.y - wy) - Math.hypot(b.x - wx, b.y - wy)));
    const err = cmdBuild(miners[0], UI.mode.btype, wx, wy);
    if (err) say(err); else { ping(wx, wy, '#5dff8a'); if (!ev.shiftKey) UI.mode = null; }
    return;
  }
  if (UI.mode && UI.mode.type === 'ability') {
    const err = cmdAbility(UI.sel.filter(mine), UI.mode.key, { x: wx, y: wy });
    if (err) { say(err); if (err === 'Not ready') UI.mode = null; } else { ping(wx, wy, '#ffd27a'); if (!ev.shiftKey) UI.mode = null; }
    return;
  }
  if (UI.mode && UI.mode.type === 'amove') {
    const t = entityAt(wx, wy), us = selUnits();
    if (t && (bareRock(t)||t.owner >= 0 && !mine(t))) cmdAttack(us, t); else cmdMove(us, wx, wy, true);
    ping(wx, wy, '#ff5a4a'); UI.mode = null;
    return;
  }
  UI.drag = { sx: ev.clientX, sy: ev.clientY, wx, wy, active: false, shift: ev.shiftKey };
}

function finishDrag(ev) {
  const d = UI.drag, wx = UI.mouse.wx, wy = UI.mouse.wy;
  if (d.active) {
    const x0 = Math.min(d.sx, UI.mouse.x), x1 = Math.max(d.sx, UI.mouse.x), y0 = Math.min(d.sy, UI.mouse.y), y1 = Math.max(d.sy, UI.mouse.y);
    const inBox = G.ents.filter(e => { if (!mine(e)) return false; const p = worldToScreen(e.x, e.y, 0); return p.s > 0 && p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1; });
    let pick = inBox.filter(e => e.kind === 'unit' && !e.def.mine);            // a box never grabs mines along with the fleet
    if (!pick.length) pick = inBox.filter(e => e.kind === 'unit');
    if (!pick.length) pick = inBox.filter(e => e.kind === 'building');
    if (d.shift) { for (const e of pick) if (!UI.sel.includes(e)) UI.sel.push(e); } else if (pick.length) UI.sel = pick;
    return;
  }
  const e = entityAt(wx, wy), now = performance.now();
  if (!e) { if (!d.shift) UI.sel = []; return; }
  if (mine(e) && now - UI.lastClick.t < 320 && UI.lastClick.type === e.type) {      // double click: same type on screen
    UI.sel = G.ents.filter(o => { if (!mine(o) || o.type !== e.type) return false; const p = worldToScreen(o.x, o.y, 0); return p.s > 0 && p.x > 0 && p.x < VW && p.y > 0 && p.y < VH; });
  } else if (d.shift && mine(e) && UI.sel.every(mine)) {
    const i = UI.sel.indexOf(e); if (i >= 0) UI.sel.splice(i, 1); else UI.sel.push(e);
  } else UI.sel = [e];
  UI.lastClick = { t: now, type: e.type };
}

function rightClick(wx, wy, fromMinimap) {
  if (UI.mode) { UI.mode = null; return; }
  const us = selUnits(), bs = selBuildings();
  const t = fromMinimap ? null : entityAt(wx, wy);
  if (us.length) {
    const grubs = us.filter(u => u.def.builder && !u.def.carry);
    if(t&&bareRock(t)){
      const guns=us.filter(u=>u.def.dmg);
      if(guns.length){cmdAttack(guns,t);ping(t.x,t.y,'#ff9966');}
      else say(grubs.length?'Choose a permanent building, then select this rock':'Barren rock · attack with armed ships to clear');
    }
    else if (t && t.kind === 'asteroid' && grubs.length && canHost(t)) {          // Marrow: right-click a rock to grow a Bore in it
      grubs.sort((a, b) => ((a.order && a.order.type === 'build') - (b.order && b.order.type === 'build')) || (dist(a, t) - dist(b, t)));
      const err = cmdBuild(grubs[0], 'bore', t.x, t.y), rest = us.filter(u => u !== grubs[0]);
      if (err) say(err); else ping(t.x, t.y, '#ffe27a');
      if (rest.length) cmdMove(rest, wx, wy, false);                           // everyone else just goes there
    }
    else if (t && t.kind === 'asteroid') { cmdHarvest(us, t); ping(wx, wy, '#ffe27a'); }
    else if (t && t.owner >= 0 && !mine(t)) { cmdAttack(us, t); ping(wx, wy, '#ff5a4a'); }
    else if (t && mine(t) && t.kind === 'building' && t.built && t.def.dropoff && us.some(u => u.carry)) {
      for (const u of us) { if (u.carry) setOrder(u, { type: 'return' }); else setOrder(u, { type: 'move', x: wx, y: wy }); }
    } else { cmdMove(us, wx, wy, false); ping(wx, wy, '#5dff8a'); }
  } else if (bs.length) {
    for (const b of bs) if (b.def.produces) b.rally = { x: wx, y: wy, target: t && t.kind === 'asteroid' && t.type!=='basalt' ? t.id : null };
    ping(wx, wy, '#7fd4ff');
  }
}

/* ---------------- command card ---------------- */

function getCard(available) {
  const us = selUnits(), bs = selBuildings(), p = G.players[G.human], F = FACTIONS[p.faction], card = [];
  const own = us.length ? us : (bs.length && bs.every(b => b.type === bs[0].type) ? bs : []);
  if (us.length) {
    if (us.every(u => u.def.builder) && F.builds.length) {
      for (const bt of F.builds) {
        if (BUILDINGS[bt].tech && !p.tech.has(bt)) continue;
        const d = BUILDINGS[bt], gate = gateOf(d, null, bt), locked = !!gate;
        card.push({
          icon: bt, label: d.name, key: d.key, locked,
          ...recipe(d,p,0,d.buildTime,gate||shortOf(p,d.cost),available),
          ...(locked?{sub:gateSub(gate)}:{}),
          active: UI.mode && UI.mode.btype === bt,
          run() { if (locked) say(gate); else if (!canAfford(p, d.cost)) say(shortOf(p, d.cost) || 'Not enough resources'); else UI.mode = { type: 'place', btype: bt }; },
        });
      }
    }
    if (us.some(u => u.def.dmg)) card.push({ icon: 'attack', label: 'Attack-move', key: 'a', sub: 'then click', tip: 'Move and attack anything on the way.', active: UI.mode && UI.mode.type === 'amove', run() { UI.mode = { type: 'amove' }; } });
    card.push({ icon: 'stop', label: 'Stop', key: 's', sub: '', tip: 'Cancel current orders.', run() { cmdStop(us); } });
  } else if (own.length) {
    const def = bs[0].def;
    const yard = productionTarget(bs);
    const capacity = available || supply(G.human);
    for (const ut of def.produces || []) {
      const form = UNITS[ut].deploysTo;
      if (form && BUILDINGS[form].tech && !p.tech.has(form)) continue;
      const d = UNITS[ut], gate = gateOf(d, ut), locked = !!gate, sup = (d.supply || 0) * (d.count || 1);
      card.push({
        icon: ut, label: orderName(ut), key: d.key, big: d.supreme, locked,
        ...recipe(d,p,sup,d.buildTime/productionRate(yard),gate||trainBlocker(yard,ut,capacity),capacity,yard),
        ...(locked?{sub:gateSub(gate)}:{}),
        run() {
          const b = productionTarget(bs);
          const err = cmdTrain(b, ut); if (err) say(err === 'Not enough resources' ? shortOf(p, d.cost) || err : err);
        },
      });
    }
    if (bs.some(b => b.queue.length)) card.push({ icon: 'cancel', label: 'Cancel last', key: 'x', sub: 'refund', tip: 'Remove the last queued ship.', run() { const b = bs.slice().sort((a, c) => c.queue.length - a.queue.length)[0]; cmdCancelLast(b); } });
  }
  // active abilities of whatever is selected
  const keys = [];
  for (const e of own) for (const k of e.def.ability || []) if (hasAbility(e, k) && !keys.includes(k)) keys.push(k);
  for (const k of keys) {
    const A = ABILITIES[k], casters = own.filter(e => hasAbility(e, k));
    const left = Math.min(...casters.map(e => abilityLeft(e, k)));
    let label = A.name, sub = A.cost ? costHTML(A.cost) : '';
    if (k === 'anchor') label = casters[0].kind === 'unit' ? 'Anchor' : 'Weigh anchor';
    if (k === 'brace') label = casters.every(e => e.braced) ? 'Un-brace' : 'Brace';
    if (k === 'burrow') label = casters.every(e => e.braced) ? 'Unburrow' : 'Burrow';
    if (k === 'slingstone' && casters.some(e => !e.host)) sub = 'free (Husk)';
    if (left > 0) sub = Math.ceil(left) + ' s';
    else if (A.target) sub = (sub ? sub + ' · ' : '') + (sub.length > 10 && sub[0] !== '<' ? 'click' : 'then click');
    card.push({
      icon: k, label, key: A.key, sub, tip: A.tip, disabled: left > 0, ability: true, active: UI.mode && UI.mode.key === k,
      run() {
        if (left > 0) { say('Not ready'); return; }
        if (A.target) { UI.mode = { type: 'ability', key: k }; return; }
        const err = cmdAbility(own, k); if (err) say(err);
      },
    });
  }
  return card;
}

function updateHUD() {
  const p = G.players[G.human], s = supply(G.human);
  updateResearchUI(p);updateOperations();
  setText($('ore'), Math.floor(p.res.ore));
  setText($('iridium'), Math.floor(p.res.iridium||0));
  setText($('crystal'), Math.floor(p.res.crystal));
  setText($('supply'), s.used + ' / ' + s.cap);
  const full = s.used >= s.cap, sup = $('supply');
  if (sup._full !== full) { sup._full = full; sup.style.color = full ? '#ff7a6a' : ''; }
  const t = Math.floor(G.time); setText($('clock'), Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'));

  // selection info
  let html = '';
  const sel = UI.sel;
  if (sel.length === 1) {
    const e = sel[0], owner = e.owner >= 0 ? G.players[e.owner] : null;
    html = `<div class="name" style="color:${owner ? owner.color : '#ddd'}">${e.def.name}</div>`;
    if (owner) html += `<div class="dim">${owner.name}</div><div>Hull ${Math.ceil(e.hp)} / ${e.maxHp}</div>`;
    if (e.kind === 'asteroid') {
      if(e.type==='basalt')html+='<div>Hull '+Math.ceil(e.hp)+' / '+e.maxHp+'</div>';
      else html += `<div>${Math.ceil(e.amount)} ${e.def.gives || e.type} remaining</div>`;
      if(e.type==='iridium')html+='<div style="color:#c4ff93">Heavy · 8 Ir &nbsp; Supreme · 32 Ir</div>';
      if (e.host && isVisible(getEnt(e.host)||e)) html += `<div class="dim">Occupied by a station</div>`;
      if (e.coolUntil > G.time) html += `<div class="dim">Too hot to mine for ${Math.ceil(e.coolUntil - G.time)} s</div>`;
      if (e.surgeUntil > G.time) html += `<div style="color:#78ffdc">Resonating: double yield</div>`;
    }
    const notes = [];
    if (mine(e) && stationOnline(e)) {
      notes.push(e.linked ? '<span style="color:#82f5d5">Linked' + (e.def.produces ? ' · +' + Math.round(productionBonus(p)*100) + '% production' : '') + '</span>' : 'No link within ' + LINK_RANGE);
      if(G.front&&e.type!=='bore')notes.push('Tier '+(e.tier||1)+' · F2 Orders');
      if (e.researchRate) notes.push('+' + e.researchRate + ' RP/s');
      if (e.def.income && !e.linked) notes.push('Income paused');
    }
    if (e.kind === 'building' && e.built && !e.powered) notes.push('<span style="color:#ff7a6a">No power</span>');
    if(e.pulseUntil>G.time)notes.push('Systems offline · '+buildClock(e.pulseUntil-G.time));
    if(e.driveOut>G.time)notes.push('Engine damaged · '+buildClock(e.driveOut-G.time));
    if(e.gunOut>G.time)notes.push('Gun disabled · '+buildClock(e.gunOut-G.time));
    if(e.adapted)notes.push('Adapted +15% hull');
    if(e.refit)notes.push(refits[e.refit][0]);
    if(e.carrier)notes.push(e.wing.length+' fighter'+(e.wing.length===1?'':'s')+' deployed · F2');
    if(e.infected>G.time)notes.push('Infected');
    if(e.eclipsed)notes.push('Eclipse');
    if(e.overShield>G.time)notes.push('Overcharge · '+buildClock(e.overShield-G.time));
    if (e.boost) notes.push('Reinforced (+20%)');
    if (e.oc) notes.push('Overcharged');
    if (e.braced) notes.push(e.def.ambush ? (hidden(e) ? 'Burrowed (hidden)' : 'Burrowed (seen)') : 'Braced');
    if (e.def.mine) notes.push(hidden(e) ? 'Hidden' : 'Seen');
    if (e.dieAt) notes.push('Expires in ' + Math.max(0, Math.ceil(e.dieAt - G.time)) + ' s');
    if (e.markedUntil > G.time) notes.push('<span style="color:#ff7a6a">Marked (+25% damage taken)</span>');
    if (e.slowUntil > G.time) notes.push('<span style="color:#ff7a6a">Becalmed</span>');
    if (e.kind === 'unit' && G.clouds.length && inCloud(e)) notes.push('In dust cloud (-30% damage taken)');
    if (e.def.sunYield && e.kind === 'building') notes.push(!sunAt(e.x, e.y) ? '<span style="color:#ff7a6a">Not close enough to a sun</span>' : e.built && e.powered && !(e.switchT > 0) ? '+' + e.def.sunYield*(e.eclipsed?.2:1) + ' crystal per second' : 'Not collecting yet');
    if (e.switchT > 0) notes.push('Switching ' + Math.ceil(e.switchT) + ' s');
    if (e.husk) notes.push('Husk (rock is empty)');
    if (e.offUntil > G.time && e.def.dmg) notes.push('Weapons offline');
    if (e.def.shield && e.built) notes.push(shieldUp(e) ? `Shield ${Math.ceil(e.shieldHp)} / ${e.def.shield.hp}` : '<span style="color:#ff7a6a">Shield down' + (e.shieldDownUntil > G.time ? ' ' + Math.ceil(e.shieldDownUntil - G.time) + ' s' : '') + '</span>');
    if (e.kind === 'building' && e.host && e.def.yield) { const a = getEnt(e.host); if (a) notes.push(Math.ceil(a.amount) + ' ' + (a.def.gives || a.type) + ' left in rock'); }
    if (e.order?.phase==='mine') {
      const a=getEnt(e.order.target);
      if(a)notes.push('Extracting '+(a.def.gives||a.type));
    }
    if (notes.length) html += `<div>${notes.join(' · ')}</div>`;
    if (e.def.dmg) html += `<div class="dim">Damage ${e.def.dmg} · Range ${Math.round(rangeOf(e))}</div>`;
    if (e.kind === 'unit' && e.carry) html += `<div>Cargo: ${e.carry} ${e.carryType}</div>`;
    if (e.kind === 'building' && mine(e)) {
      if (!e.built) html += `<div>Under construction ${Math.floor(e.progress * 100)}%</div>`;
      else if (e.queue.length) {
        // one short line: the ship on the slip, then the rest of the queue counted by type (same names as the buttons)
        const nm = q => UNITS[q].deploysTo ? BUILDINGS[UNITS[q].deploysTo].name : UNITS[q].name, rest = {};
        for (const q of e.queue.slice(1)) rest[nm(q)] = (rest[nm(q)] || 0) + 1;
        const kinds = Object.keys(rest), same = kinds.length === 1 && kinds[0] === nm(e.queue[0]);
        const next = same ? rest[kinds[0]] + ' more' : kinds.map(n => (rest[n] > 1 ? rest[n] + ' × ' : '') + n).join(', ');
        html += `<div>Building: ${nm(e.queue[0])} ${Math.floor(e.prodT / UNITS[e.queue[0]].buildTime * 100)}%${next ? (same ? ' · ' : ' · then ') + next : ''}</div>`;
      }
      else if (e.def.produces) html += `<div class="dim">Idle - right-click to set a rally point</div>`;
    }
    if (e.def.desc) html += `<div class="dim">${e.def.desc}</div>`;
  } else if (sel.length > 1) {
    const counts = {}; for (const e of sel) counts[e.def.name] = (counts[e.def.name] || 0) + 1;
    html = `<div class="name">${sel.length} selected</div><div class="counts">` + Object.keys(counts).map(n => `<div>${counts[n]} × ${n}</div>`).join('') + '</div>';
  } else html = '<div class="dim">Nothing selected.<br>Drag to select ships, right-click to give orders.</div>';
  if ($('info').innerHTML !== html) $('info').innerHTML = html;

  // command card - only rebuild the buttons when something actually changed
  updateProductionUI();
  const card = getCard(s);
  // (state, cooldown text and tooltips are updated in place so a press is never lost to a rebuild mid-click)
  const sig = card.map(b => b.key + b.label).join('|'), el = $('card');
  UI.card = card;
  if (sig !== UI.cardSig || el.children.length !== card.length) {
    UI.cardSig = sig;
    el.style.setProperty('--rows', Math.max(3, Math.ceil(card.length / 3)));   // the card is 3 wide; rows shrink so every button shows
    el.innerHTML = card.map((b, i) => `<button class="cmd" data-i="${i}"><span class="key">${b.key.toUpperCase()}</span><span class="lbl">${b.label}</span><span class="buildTime"></span><span class="sub"></span></button>`).join('');
  }
  card.forEach((b, i) => {
    const btn = el.children[i], sub = btn.lastChild;
    const cls = 'cmd' + (b.disabled ? ' off' : '') + (b.active ? ' on' : '') + (b.ability ? ' ab' : '') + (b.big ? ' big' : '') + (b.locked ? ' locked' : '') + (ICONS.has(b.icon) ? '' : ' noic');
    if (btn.className !== cls) btn.className = cls;
    const time=btn.children[2];
    if (time.textContent !== (b.duration||'')) time.textContent=b.duration||'';
    if (btn.title !== (b.duration?'':b.tip||'')) btn.title=b.duration?'':b.tip||'';
    if(b.duration){
      const label=b.label+', '+b.duration+', '+b.tip;
      if(btn.getAttribute('aria-label')!==label)btn.setAttribute('aria-label',label);
    }
    if (btn.dataset.icon !== b.icon) {                                  // picture follows the button's key, not its wording
      btn.dataset.icon = b.icon;
      if (ICONS.has(b.icon)) btn.style.setProperty('--pic', 'url(assets/icons/' + b.icon + '.png)'); else btn.style.removeProperty('--pic');
    }
    if (btn._sub !== b.sub) { btn._sub = b.sub; sub.innerHTML = b.sub || ''; }
  });

  updateRecipePreview();

  // event forecast chips (click one to look at it) - kept and re-labelled in place, like the card
  const fc = $('forecast');
  while (fc.children.length > G.events.length) fc.lastChild.remove();
  G.events.forEach((ev, i) => {
    const C = EVENTS[ev.type], txt = `${C.name} · ${ev.state === 'warn' ? 'in ' : ''}${Math.ceil(ev.t)} s`;
    let c = fc.children[i];
    if (!c) { c = document.createElement('button'); c.className = 'chip'; c.dataset.i = i; fc.appendChild(c); }
    if (c._col !== C.color) { c._col = C.color; c.style.borderColor = c.style.color = C.color; }
    if (c.textContent !== txt) c.textContent = txt;
  });
  const msgs = G.messages.filter(m => G.time - m.time < 6);
  const mh = msgs.map(m => `<div>${m.text}</div>`).join('');
  if ($('msgs').innerHTML !== mh) $('msgs').innerHTML = mh;
  const cursor = UI.mode ? 'crosshair' : 'default', field = $('game');
  if (field._cursor !== cursor) { field._cursor = cursor; field.style.cursor = cursor; }
}

/* ---------------- keyboard ---------------- */

function onKey(ev) {
  if(menuOpen()||matchLoading)return;
  if($('end').style.display==='flex')return;             // Victory / Defeat is showing: its two buttons are the only controls
  if (researchOpen()) {                                 // Tab closes the tree it opened; Shift+Tab still walks the dialog
    if (ev.key === 'Tab' && !ev.shiftKey && !ev.ctrlKey && !ev.altKey && !ev.metaKey) { ev.preventDefault(); if (!ev.repeat) closeResearch(); }
    return;
  }
  if (G && ev.key === 'Tab' && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
    ev.preventDefault(); if (!ev.repeat) openResearch(); return;
  }
  UI.keys[ev.key] = true;
  if (!G || ev.repeat && !ev.key.startsWith('Arrow')) return;
  // Number keys are read by position, so the unshifted row works on AZERTY and other layouts too.
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(ev.code || '');
  const k = digit && !ev.altKey ? digit[1] : ev.key.toLowerCase();
  if(k==='f4'){ev.preventDefault();toggleBattleCamera(UI.sel[0]);return;}
  if(k==='escape'&&UI.battleCam){toggleBattleCamera();return;}
  if(k==='f2'){ev.preventDefault();toggleOps();return;}
  if(k==='escape'&&!$('opsPanel').hidden){toggleOps();return;}
  if (k === 'escape') { if (UI.mode) UI.mode = null; else if(UI.sel.length) UI.sel = []; else pauseMenu(); return; }
  if (k === 'p') { UI.paused = !UI.paused; $('paused').style.display = UI.paused ? 'flex' : 'none'; return; }
  if (k === ' ') {
    ev.preventDefault();
    const b = G.ents.find(e => mine(e) && e.type === FACTIONS[G.players[G.human].faction].hq) || G.ents.find(e => mine(e) && isBase(e)) || G.ents.find(mine);
    if (b) centerCam(b.x, b.y);
    return;
  }
  if (k >= '0' && k <= '9' && k.length === 1) {
    if (ev.ctrlKey || ev.metaKey) { ev.preventDefault(); UI.groups[k] = UI.sel.filter(mine).map(e => e.id); }
    else if (UI.groups[k]) {
      const g = UI.groups[k].map(getEnt).filter(Boolean);
      if (g.length) {
        if (UI.sel.length === g.length && g.every(e => UI.sel.includes(e))) centerCam(g[0].x, g[0].y);   // press twice: jump there
        UI.sel = g;
      }
    }
    return;
  }
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const btn = (UI.card || getCard()).find(b => b.key === k);
  if (btn) btn.run();
}

function updateCamera(dt) {
  const sp = 900 * settings.scroll / cam.zoom * dt, m = UI.mouse;
  // Keep an active gutter outside the HUD and a wider approach in open space.
  const edge = clamp(VH*.045,24,54);
  const pan = (pos,extent) => clamp((pos-extent+edge)/(edge-7),0,1)-clamp((edge-pos)/(edge-7),0,1);
  let dx = 0, dy = 0;
  if (UI.keys.ArrowLeft) dx -= 1; if (UI.keys.ArrowRight) dx += 1;
  if (UI.keys.ArrowUp) dy -= 1; if (UI.keys.ArrowDown) dy += 1;
  if (settings.edge && m.inWindow && !m.control && !UI.drag && !UI.mmDrag && !UI.paused && !G.over && document.hasFocus()) {
    dx ||= pan(m.x,VW);
    dy ||= pan(m.y,VH);
    const length=Math.max(1,Math.hypot(dx,dy));
    dx/=length; dy/=length;
  }
  if(UI.battleCam)trackBattleCamera(dt,dx||dy);
  else {cam.x += dx * sp; cam.y += dy * sp; clampCam();}
  const w = screenToWorld(m.x, m.y); m.wx = w.x; m.wy = w.y;
  UI.sel = UI.sel.filter(e => !e.dead && isVisible(e));
  if(UI.mode&&UI.mode.type!=='ability'){
    const station=UI.mode.type==='operation'&&['focus','strike'].includes(UI.mode.action);
    if(station?!selBuildings().length:!selUnits().length)UI.mode=null;
  }
  if (UI.mode && UI.mode.type === 'ability' && !UI.sel.some(e => mine(e) && hasAbility(e, UI.mode.key))) UI.mode = null;
}
