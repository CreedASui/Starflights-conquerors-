'use strict';
/* ------------------------------------------------------------------
   Player input (mouse / keyboard), selection, HUD and command card.
------------------------------------------------------------------- */

const UI = {
  sel: [], mode: null, drag: null, groups: {}, keys: {}, lastClick: { t: 0, type: null },
  mouse: { x: 0, y: 0, wx: 0, wy: 0, inWindow: false }, cardSig: '', paused: false, mmDrag: false,
};
const $ = id => document.getElementById(id);
const costText = c => (c.ore ? c.ore + ' ore' : '') + (c.crystal ? ' · ' + c.crystal + ' crystal' : '');

function initUI() {
  const cvs = $('game');
  window.addEventListener('mousemove', ev => {
    UI.mouse.x = ev.clientX; UI.mouse.y = ev.clientY; UI.mouse.inWindow = true;
    UI.mouse.wx = cam.x + ev.clientX / cam.zoom; UI.mouse.wy = cam.y + ev.clientY / cam.zoom;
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
    const wx = UI.mouse.wx, wy = UI.mouse.wy;
    cam.zoom = clamp(cam.zoom * (ev.deltaY < 0 ? 1.1 : 0.9), 0.4, 1.6);
    cam.x = wx - UI.mouse.x / cam.zoom; cam.y = wy - UI.mouse.y / cam.zoom; clampCam();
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
  let best = null, bs = Infinity;
  for (const e of near(wx, wy, 80)) {
    if (!isVisible(e)) continue;
    const d = Math.hypot(e.x - wx, e.y - wy);
    if (d > e.r + 6) continue;
    const s = d + (e.kind === 'unit' ? 0 : 40);
    if (s < bs) { bs = s; best = e; }
  }
  return best;
}
function ping(x, y, color) { addFx('ring', x, y, { size: 22, life: 0.35, color, shrink: true, ui: true }); }

/* ---------------- mouse ---------------- */

function leftDown(ev) {
  const wx = UI.mouse.wx, wy = UI.mouse.wy;
  if (UI.mode && UI.mode.type === 'place') {
    const miners = selUnits().filter(u => u.def.builder);
    if (!miners.length) { UI.mode = null; return; }
    // pick the closest miner that is not already on its way to build something
    miners.sort((a, b) => ((a.order && a.order.type === 'build') - (b.order && b.order.type === 'build')) || (Math.hypot(a.x - wx, a.y - wy) - Math.hypot(b.x - wx, b.y - wy)));
    const err = cmdBuild(miners[0], UI.mode.btype, wx, wy);
    if (err) say(err); else { ping(wx, wy, '#5dff8a'); if (!ev.shiftKey) UI.mode = null; }
    return;
  }
  if (UI.mode && UI.mode.type === 'amove') {
    const t = entityAt(wx, wy), us = selUnits();
    if (t && t.owner >= 0 && !mine(t)) cmdAttack(us, t); else cmdMove(us, wx, wy, true);
    ping(wx, wy, '#ff5a4a'); UI.mode = null;
    return;
  }
  UI.drag = { sx: ev.clientX, sy: ev.clientY, wx, wy, active: false, shift: ev.shiftKey };
}

function finishDrag(ev) {
  const d = UI.drag, wx = UI.mouse.wx, wy = UI.mouse.wy;
  if (d.active) {
    const x0 = Math.min(d.wx, wx), x1 = Math.max(d.wx, wx), y0 = Math.min(d.wy, wy), y1 = Math.max(d.wy, wy);
    const inBox = G.ents.filter(e => mine(e) && e.x > x0 && e.x < x1 && e.y > y0 && e.y < y1);
    let pick = inBox.filter(e => e.kind === 'unit');
    if (!pick.length) pick = inBox.filter(e => e.kind === 'building');
    if (d.shift) { for (const e of pick) if (!UI.sel.includes(e)) UI.sel.push(e); } else if (pick.length) UI.sel = pick;
    return;
  }
  const e = entityAt(wx, wy), now = performance.now();
  if (!e) { if (!d.shift) UI.sel = []; return; }
  if (mine(e) && now - UI.lastClick.t < 320 && UI.lastClick.type === e.type) {      // double click: same type on screen
    const vw = VW / cam.zoom, vh = VH / cam.zoom;
    UI.sel = G.ents.filter(o => mine(o) && o.type === e.type && o.x > cam.x && o.x < cam.x + vw && o.y > cam.y && o.y < cam.y + vh);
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
    if (t && t.kind === 'asteroid') { cmdHarvest(us, t); ping(wx, wy, '#ffe27a'); }
    else if (t && t.owner >= 0 && !mine(t)) { cmdAttack(us, t); ping(wx, wy, '#ff5a4a'); }
    else if (t && mine(t) && t.kind === 'building' && t.built && t.def.dropoff && us.some(u => u.carry)) {
      for (const u of us) { if (u.carry) setOrder(u, { type: 'return' }); else setOrder(u, { type: 'move', x: wx, y: wy }); }
    } else { cmdMove(us, wx, wy, false); ping(wx, wy, '#5dff8a'); }
  } else if (bs.length) {
    for (const b of bs) if (b.def.produces) b.rally = { x: wx, y: wy, target: t && t.kind === 'asteroid' ? t.id : null };
    ping(wx, wy, '#7fd4ff');
  }
}

/* ---------------- command card ---------------- */

function getCard() {
  const us = selUnits(), bs = selBuildings(), p = G.players[G.human], card = [];
  if (us.length) {
    if (us.every(u => u.def.builder)) {
      for (const bt in BUILDINGS) {
        const d = BUILDINGS[bt], locked = d.requires && !hasBuilding(G.human, d.requires);
        card.push({
          label: d.name, key: d.key, sub: costText(d.cost), tip: d.desc, disabled: locked || !canAfford(p, d.cost),
          active: UI.mode && UI.mode.btype === bt,
          run() { if (locked) say('Requires ' + BUILDINGS[d.requires].name); else if (!canAfford(p, d.cost)) say('Not enough resources'); else UI.mode = { type: 'place', btype: bt }; },
        });
      }
    }
    if (us.some(u => u.def.dmg)) card.push({ label: 'Attack-move', key: 'a', sub: 'then click', tip: 'Move and attack anything on the way.', active: UI.mode && UI.mode.type === 'amove', run() { UI.mode = { type: 'amove' }; } });
    card.push({ label: 'Stop', key: 's', sub: '', tip: 'Cancel current orders.', run() { cmdStop(us); } });
  } else if (bs.length && bs.every(b => b.type === bs[0].type)) {
    const def = bs[0].def;
    for (const ut of def.produces || []) {
      const d = UNITS[ut], locked = d.requires && !hasBuilding(G.human, d.requires);
      card.push({
        label: d.name, key: d.key, sub: costText(d.cost) + ' · ' + d.supply + ' sup', tip: d.desc, disabled: locked || !canAfford(p, d.cost),
        run() {
          const b = bs.filter(x => x.built).sort((a, c) => a.queue.length - c.queue.length)[0] || bs[0];
          const err = cmdTrain(b, ut); if (err) say(err);
        },
      });
    }
    if (bs.some(b => b.queue.length)) card.push({ label: 'Cancel last', key: 'x', sub: 'refund', tip: 'Remove the last queued ship.', run() { const b = bs.slice().sort((a, c) => c.queue.length - a.queue.length)[0]; cmdCancelLast(b); } });
  }
  return card;
}

function updateHUD() {
  const p = G.players[G.human], s = supply(G.human);
  $('ore').textContent = Math.floor(p.res.ore);
  $('crystal').textContent = Math.floor(p.res.crystal);
  $('supply').textContent = s.used + ' / ' + s.cap;
  $('supply').style.color = s.used >= s.cap ? '#ff7a6a' : '';
  const t = Math.floor(G.time); $('clock').textContent = Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');

  // selection info
  let html = '';
  const sel = UI.sel;
  if (sel.length === 1) {
    const e = sel[0], owner = e.owner >= 0 ? G.players[e.owner] : null;
    html = `<div class="name" style="color:${owner ? owner.color : '#ddd'}">${e.def.name}</div>`;
    if (owner) html += `<div class="dim">${owner.name}</div><div>Hull ${Math.ceil(e.hp)} / ${e.maxHp}</div>`;
    if (e.kind === 'asteroid') html += `<div>${e.amount} ${e.type} remaining</div>`;
    if (e.def.dmg) html += `<div class="dim">Damage ${e.def.dmg} · Range ${e.def.range}</div>`;
    if (e.kind === 'unit' && e.carry) html += `<div>Cargo: ${e.carry} ${e.carryType}</div>`;
    if (e.kind === 'building' && mine(e)) {
      if (!e.built) html += `<div>Under construction ${Math.floor(e.progress * 100)}%</div>`;
      else if (e.queue.length) html += `<div>Building: ${e.queue.map((q, i) => UNITS[q].name + (i ? '' : ' ' + Math.floor(e.prodT / UNITS[q].buildTime * 100) + '%')).join(', ')}</div>`;
      else if (e.def.produces) html += `<div class="dim">Idle - right-click to set a rally point</div>`;
    }
    if (e.def.desc) html += `<div class="dim">${e.def.desc}</div>`;
  } else if (sel.length > 1) {
    const counts = {}; for (const e of sel) counts[e.def.name] = (counts[e.def.name] || 0) + 1;
    html = `<div class="name">${sel.length} selected</div>` + Object.keys(counts).map(n => `<div>${counts[n]} × ${n}</div>`).join('');
  } else html = '<div class="dim">Nothing selected.<br>Drag to select ships, right-click to give orders.</div>';
  if ($('info').innerHTML !== html) $('info').innerHTML = html;

  // command card - only rebuild the buttons when something actually changed
  const card = getCard();
  const sig = card.map(b => b.label + (b.disabled ? 0 : 1) + (b.active ? 'a' : '')).join('|');
  UI.card = card;
  if (sig !== UI.cardSig) {
    UI.cardSig = sig;
    const el = $('card'); el.innerHTML = '';
    card.forEach((b, i) => {
      const btn = document.createElement('button');
      btn.className = 'cmd' + (b.disabled ? ' off' : '') + (b.active ? ' on' : '');
      btn.title = b.tip || '';
      btn.innerHTML = `<span class="key">${b.key.toUpperCase()}</span><span class="lbl">${b.label}</span><span class="sub">${b.sub || ''}</span>`;
      btn.addEventListener('click', () => UI.card[i] && UI.card[i].run());
      el.appendChild(btn);
    });
  }

  const msgs = G.messages.filter(m => G.time - m.time < 5);
  const mh = msgs.map(m => `<div>${m.text}</div>`).join('');
  if ($('msgs').innerHTML !== mh) $('msgs').innerHTML = mh;
  $('game').style.cursor = UI.mode ? 'crosshair' : 'default';
}

/* ---------------- keyboard ---------------- */

function onKey(ev) {
  UI.keys[ev.key] = true;
  if (!G || ev.repeat && !ev.key.startsWith('Arrow')) return;
  const k = ev.key.toLowerCase();
  if (k === 'escape') { if (UI.mode) UI.mode = null; else UI.sel = []; return; }
  if (k === 'p') { UI.paused = !UI.paused; $('paused').style.display = UI.paused ? 'flex' : 'none'; return; }
  if (k === ' ') {
    ev.preventDefault();
    const b = G.ents.find(e => mine(e) && e.type === 'command') || G.ents.find(mine);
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
  const sp = 900 / cam.zoom * dt, m = UI.mouse, edge = 10;
  let dx = 0, dy = 0;
  if (UI.keys.ArrowLeft) dx -= 1; if (UI.keys.ArrowRight) dx += 1;
  if (UI.keys.ArrowUp) dy -= 1; if (UI.keys.ArrowDown) dy += 1;
  if (m.inWindow && !UI.drag && document.hasFocus()) {
    if (m.x < edge) dx -= 1; else if (m.x > VW - edge) dx += 1;
    if (m.y < edge) dy -= 1; else if (m.y > VH - edge) dy += 1;
  }
  cam.x += dx * sp; cam.y += dy * sp; clampCam();
  m.wx = cam.x + m.x / cam.zoom; m.wy = cam.y + m.y / cam.zoom;
  UI.sel = UI.sel.filter(e => !e.dead && isVisible(e));
  if (UI.mode && !selUnits().length) UI.mode = null;
}
