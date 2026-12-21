'use strict';

// Main-loop controls and the tree share a single pause condition. Preserve the
// player's own pause state, including when inspecting research while paused.
function researchOpen() { return $('researchTree')?.open === true; }
function closeResearch() {
  if (researchOpen()) $('researchTree').close();
  $('researchButton')?.blur();
}
// Nothing more to buy: the bank stops showing an income rate.
const researchFinished = p => researchTree(p).every(t => p.tech.has(t.id));
const researchSpeed = p => researchFinished(p) ? 'Research complete' : '+' + Number(p.rpRate.toFixed(2)) + '/s';

const researchMarks = {
  restart:'<path d="M12 2 3 6v6q0 6 9 10 9-4 9-10V6Z M8 12h8m-4-4v8"/>',
  reclaim:'<path d="M14 2 5 14h6l-1 8 9-13h-6Z M4 4v5m-2-2 2 2 2-2m14 8v5m-2-3 2-2 2 2"/>',
  teams:'<path d="m3 18 9-9a6 6 0 0 1 7-7l-4 4 3 3 4-4a6 6 0 0 1-7 7l-9 9Z M3 3l5 5m8 8 5 5"/>',
  deck:'<path d="m12 2-4 10 4-2 4 2Zm-7 9-4 10 4-2 4 2Zm14 0-4 10 4-2 4 2Z"/>',
  signature:'<path d="M12 1 9 9l-8 3 8 3 3 8 3-8 8-3-8-3Z"/><circle cx="12" cy="12" r="3"/>',
  tree: '<circle cx="12" cy="5" r="3"/><rect x="2" y="15" width="6" height="6" rx="1"/><rect x="16" y="15" width="6" height="6" rx="1"/><path d="M5 15v-4h14v4M12 8v3"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
  check: '<path d="M3 13l6 6L21 5" stroke-width="2.5"/>',
  network: '<circle cx="12" cy="12" r="3"/><path d="M4 8l5-3m6 0 5 3m0 8-5 3m-6 0-5-3m8-1v3m0-9V6m-3 5L6 9m9 2 3-2m-9 4-3 2m9-2 3 2"/><circle cx="12" cy="4" r="2"/><circle cx="12" cy="20" r="2"/><circle cx="5" cy="8" r="2"/><circle cx="19" cy="8" r="2"/><circle cx="5" cy="16" r="2"/><circle cx="19" cy="16" r="2"/>',
  hq: '<path d="M12 3v5m0 13v-5M3 12h5m13 0h-5"/><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/>',
  labs: '<path d="M8 3h8M10 3v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3M7 15h10"/>',
  rocks: '<path d="M3 10l7-7 8 2 3 9-6 7-9-2zM10 3l1 8 7-6m-7 6 4 10M3 10l8 1"/>',
  close: '<path d="M5 5l14 14M5 19 19 5"/>'
};
function researchMark(key) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${researchMarks[key]}</svg>`;
}

function initResearchUI() {
  const button = document.createElement('button');
  button.id = 'researchButton';
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-controls', 'researchTree');
  button.title = 'Open tech tree (Tab)';
  button.innerHTML = `${researchMark('tree')}<span>Research</span><b></b><small></small><kbd>Tab</kbd>`;
  document.querySelector('#topbar .resources').after(button);
  button.addEventListener('click', openResearch);

  const dialog = document.createElement('dialog');
  dialog.id = 'researchTree';
  dialog.setAttribute('aria-labelledby', 'rtTitle');
  dialog.innerHTML = `
    <header>
      <div><span class="rt-eyebrow" id="rtFaction"></span><h2 id="rtTitle">Tech tree</h2></div>
      <span class="rt-paused">Game paused</span>
      <div id="rtBank"><b></b><span></span></div>
      <button aria-label="Close tech tree" title="Return to game (Esc)">${researchMark('close')}</button>
    </header>
    <div class="rt-layout">
      <section class="rt-library"><nav id="rtPages" aria-label="Research categories"></nav>
      <div class="rt-chart" role="group" aria-label="Technologies"></div></section>
      <section class="rt-details" aria-labelledby="rtSelected">
        <div id="rtDetailBody" aria-live="polite"></div>
        <button id="rtBuy"></button>
        <div id="rtFeedback" role="status"></div>
      </section>
    </div>
    <footer>
      <div class="rt-eyebrow">Research income <span>· RP per second</span></div>
      <div id="rtSources"></div>
    </footer>`;
  document.body.append(dialog);
  dialog.querySelector('header button').addEventListener('click', closeResearch);
  // Closing hands focus back to the Research button; drop it so Enter and Space go to the game again.
  dialog.addEventListener('close', () => button.blur());
  dialog.addEventListener('click', ev => {
    if (ev.target === dialog) {
      const box = dialog.getBoundingClientRect();
      if (ev.clientX < box.left || ev.clientX > box.right || ev.clientY < box.top || ev.clientY > box.bottom) closeResearch();
    }
    const page=ev.target.closest('[data-branch]');
    if(page){drawResearchTree(G.players[G.human],null,+page.dataset.branch);return;}
    const node = ev.target.closest('[data-tech]');
    if (node) {
      $('rtFeedback').textContent = '';
      inspectResearch(G.players[G.human], node.dataset.tech);
    }
  });
  $('rtBuy').addEventListener('click', () => {
    const p = G.players[G.human], id = dialog.dataset.selected;
    const err = researchBuy(p, id);
    if (!err) {
      updateResearchUI(p);
      drawResearchTree(p, id);
      dialog.querySelector('[data-tech][aria-pressed="true"]').focus({preventScroll:true});
    }
    $('rtFeedback').textContent = err || 'Research complete';
  });
}

// The HUD is refreshed every frame. Touch the DOM only when a displayed value changes.
function updateResearchUI(p) {
  const b = $('researchButton'), points = Math.floor(p.rp), speed = researchSpeed(p);
  const stamp = [p.faction, points, speed, p.tech.size].join('/');
  if (b.dataset.stamp === stamp) return;
  b.dataset.stamp = stamp;
  b.querySelector('b').textContent = points + ' RP';
  b.querySelector('small').textContent = speed;
  const ready = researchTree(p).some(t => !p.tech.has(t.id) && t.cost <= p.rp && t.requires.every(id => p.tech.has(id)));
  b.classList.toggle('rt-ready', ready);
  b.setAttribute('aria-label', `Tech tree, ${points} research points, ${speed}${ready ? ', research available' : ''}`);
}

function openResearch() {
  if (!G || researchOpen() || $('end').style.display === 'flex') return;
  UI.drag = null;
  UI.mmDrag = false;
  UI.keys = {};
  const dialog = $('researchTree'), p = G.players[G.human];
  drawResearchTree(p);
  silenceSpace();
  dialog.showModal();
  dialog.scrollTop = 0;
  dialog.querySelector('[data-tech][aria-pressed="true"]').focus({preventScroll:true});
}

function researchArt(t) {
  return t.building ? `<img src="assets/icons/${t.building}.png" alt="">` : researchMark(t.id);
}

function drawResearchTree(p, selected, branch) {
  const dialog = $('researchTree'), tree = researchTree(p), F = FACTIONS[p.faction];
  const lab = BUILDINGS[F.roles.lab].name;
  dialog.dataset.faction = p.faction;
  $('rtFaction').textContent = F.name;
  $('rtBank').innerHTML = `<b>${Math.floor(p.rp)} RP</b><span>${researchSpeed(p)}</span>`;
  $('rtFeedback').textContent = '';
  const page=branch??(selected?Number(tree.findIndex(t=>t.id===selected)>=5):Number(tree.slice(0,5).every(t=>p.tech.has(t.id))));
  $('rtPages').innerHTML=['Infrastructure','Fleet systems'].map((name,i)=>{
    const line=tree.slice(i*5,i*5+5);
    const ready=line.some(t=>!p.tech.has(t.id)&&p.rp>=t.cost&&t.requires.every(k=>p.tech.has(k)));
    return `<button data-branch="${i}" aria-pressed="${i===page}" class="${ready?'available':''}">${name} <span>${line.filter(t=>p.tech.has(t.id)).length}/5</span></button>`;
  }).join('');
  const shown=tree.slice(page*5,page*5+5);
  const first = shown.find(t => !p.tech.has(t.id) && t.requires.every(id => p.tech.has(id)) && t.cost <= p.rp)
    || shown.find(t => !p.tech.has(t.id) && t.requires.every(id => p.tech.has(id))) || shown[4];
  const nodes = shown.map(t => {
    const state = p.tech.has(t.id) ? 'done' : !t.requires.every(id => p.tech.has(id)) ? 'locked' : p.rp >= t.cost ? 'ready' : 'saving';
    const badge = state === 'done' ? researchMark('check') + 'Unlocked' : (state === 'locked' ? researchMark('lock') : '') + t.cost + ' RP';
    return `<button class="rt-node ${state}" data-tech="${t.id}" aria-label="${t.name}, ${state === 'done' ? 'unlocked' : t.cost + ' RP, ' + state}">
      <span class="rt-art">${researchArt(t)}</span><b>${t.name}</b><small>${badge}</small></button>`;
  });
  dialog.querySelector('.rt-chart').innerHTML = `
    <div class="rt-path"><span class="rt-eyebrow">${page?'Shields':'Industry'}</span>${nodes[0]}${nodes[1]}</div>
    <div class="rt-path"><span class="rt-eyebrow">${page?'Ship systems':'Defense'}</span>${nodes[2]}${nodes[3]}</div>
    <div class="rt-merge"><span class="rt-eyebrow">${page?'Faction doctrine':'Network'}</span>${nodes[4]}</div>`;
  const sources = [
    ['labs', lab, 'Only labs generate research. Your best lab earns 1.75 RP/s, or 2.5 when linked within 360. The next two add 0.25 each.'],
  ];
  $('rtSources').innerHTML = sources.map(([key, name, note]) =>
    `<div>${researchMark(key)}<b>${name}</b><strong>+${Number(p.rpSources[key].toFixed(2))}</strong><p>${note}</p></div>`).join('');
  inspectResearch(p, selected || first.id);
}

function inspectResearch(p, id) {
  const dialog = $('researchTree'), tree = researchTree(p), t = tree.find(t => t.id === id);
  dialog.dataset.selected = id;
  dialog.querySelectorAll('[data-tech]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tech === id)));
  const owned = p.tech.has(id), missing = t.requires.filter(req => !p.tech.has(req));
  const def = BUILDINGS[t.building];
  const how = {
    charter: 'Build with a Miner Drone inside your power field.',
    caravan: 'Build at the Ark, fly to the site and anchor.',
    marrow: 'Use a Grub to grow it inside a free asteroid.'
  };
  const hint = missing.length ? 'Requires ' + tree.filter(node => missing.includes(node.id)).map(node => node.name).join(' and ') + '.'
    : def ? how[p.faction] : t.id==='network'?'Applies to all linked stations.':t.id==='signature'?FACTIONS[p.faction].name+' exclusive.':'Applies across your fleet. No station construction required.';
  $('rtDetailBody').innerHTML = `
    <div class="rt-eyebrow">${def ? 'Station blueprint' : t.id==='network'?'Network upgrade':'Fleet systems'}</div>
    <h3 id="rtSelected">${t.name}</h3>
    <p>${t.desc}</p>
    ${def ? `<div class="rt-build">Build cost <span>${costHTML(def.cost)}</span></div>` : ''}
    <p class="rt-hint">${hint}</p>`;
  const buy = $('rtBuy');
  const over = !!G.over || !p.alive;                    // "Keep watching": the tree can be read, not bought from
  buy.disabled = owned || over || missing.length > 0 || t.cost > p.rp;
  buy.textContent = owned ? 'Unlocked' : over ? 'Match over' : missing.length ? 'Locked · ' + t.cost + ' RP'
    : t.cost > p.rp ? Math.ceil(t.cost - p.rp) + ' more RP needed' : 'Unlock · ' + t.cost + ' RP';
}
