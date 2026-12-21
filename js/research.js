'use strict';

const LINK_RANGE = 360, LAB_EXTRA = .25, LAB_EXTRA_MAX = 2;
const TECH_TREES = {};
for (const [f, keys] of Object.entries(BLUEPRINTS)) {
  const tree = keys.map((id, i) => ({
    id, name: BUILDINGS[id].name, building: id, desc: BUILDINGS[id].desc,
    cost: i % 2 ? 350 : 150, requires: i % 2 ? [keys[i - 1]] : []
  }));
  const names = {charter:'Grid Synchrony', caravan:'Fleet Resonance', marrow:'Hive Mind'};
  tree.push({id:'network', name:names[f], building:null, cost:700, requires:[keys[1],keys[3]],
    desc:'Increases the production bonus at all linked stations from 10% to 25%. Includes future connections.'});
  // Independent lines let a fleet specialize without delaying Network.
  const signature={
    charter:['Reserve capacitors','Emergency overcharge restores 50% shield charge instead of 32% and lasts 18 seconds.'],
    caravan:['Slipstream relays','Fleet jumps recharge in 40 seconds instead of 65 and reach 1250 units.'],
    marrow:['Living armor','Damaged permanent warships regenerate 0.6% of maximum hull per second after 6 seconds out of combat.']
  }[f];
  tree.push(
    {id:'restart',name:'Rapid reboot',requires:[],cost:180,desc:'Collapsed shield generators restart 30% sooner. Applies to future collapses.'},
    {id:'reclaim',name:'Energy recovery',requires:['restart'],cost:320,desc:'Shield generators recover 5% of absorbed damage as crystal, up to 3 crystal per generator per second.'},
    {id:'teams',name:'Damage control',requires:[],cost:180,desc:'Engine and gun failures last half as long. Repairing to 85% still restores both systems.'},
    {id:'deck',name:'Flight deck crews',requires:['teams'],cost:320,desc:'Carriers field two additional fighters and ready their next wing in 12 seconds instead of 18.'},
    {id:'signature',name:signature[0],requires:['reclaim','deck'],cost:480,desc:signature[1]});
  TECH_TREES[f] = tree;
}
function researchTree(p) { return TECH_TREES[p.faction]; }
function researchBuy(p, id) {
  const t = researchTree(p).find(node => node.id === id);
  if (!t || !p.alive || G.over || G.players[p.id] !== p) return 'Research unavailable';
  if (p.tech.has(id)) return 'Already researched';
  if (!t.requires.every(key => p.tech.has(key))) return 'Research the prerequisites first';
  if (p.rp < t.cost) return 'Not enough research points';
  p.rp -= t.cost;
  p.tech.add(id);
  if (p.id === G.human) say(t.name + ' unlocked');
  return null;
}
const researchDone = p => researchTree(p).every(t => p.tech.has(t.id));
function productionBonus(p) { return p.tech.has('network') ? .25 : .1; }
function stationOnline(e) {
  return e.kind === 'building' && e.built && e.powered && !e.dead && !e.husk &&
    !e.sling && !(e.switchT > 0) && !isDark(e);
}

// Income stations (Ore Forge, Drift Market, Sap Gland): one per headquarters.
// Counts standing stations, builders on their way, and packed or queued ships.
function incomeLimit(pid) {
  const hq = FACTIONS[G.players[pid].faction].hq;
  let n = 0;
  for (const e of G.ents) {
    if (e.owner !== pid || e.dead) continue;
    if (e.kind === 'building' ? e.type === hq && e.built : e.def.deploysTo === hq) n++;
  }
  return n;
}
function incomeCount(pid, btype, self) {
  let n = 0;
  for (const e of G.ents) {
    if (e.owner !== pid || e.dead || e === self) continue;
    if (e.kind === 'building') n += (e.type === btype) + e.queue.filter(q => q === btype + '_p').length;
    else if (e.def.deploysTo === btype || (e.order && e.order.type === 'build' && e.order.btype === btype)) n++;
  }
  return n;
}
// the reason one more of this station is not allowed, or null. self: the builder or ship that is about to become it
function incomeError(pid, btype, self) {
  const d = BUILDINGS[btype];
  if (!d.income || incomeCount(pid, btype, self) < incomeLimit(pid)) return null;
  return 'Only one ' + d.name + ' per ' + BUILDINGS[FACTIONS[d.faction].hq].name;
}

function initResearch() {
  for (const p of G.players) {
    p.tech = new Set(); p.rp = 0; p.rpRate = 0;
    p.rpSources = {labs:0};
  }
  G.links = [];
  refreshNetwork();
}

// A minimum spanning forest gives each base a short, uncluttered set of
// conduits. Only completed, working stations on the same team can connect.
function refreshNetwork() {
  const buildings = G.ents.filter(e=>e.kind==='building');
  const active = buildings.filter(stationOnline);
  const links = [], edges = [], parents = new Map();
  for (const b of buildings) { b.linked=false; b.researchRate=0; b.paying=false; }
  for (const b of active) {
    parents.set(b,b);
    for (const a of near(b.x,b.y,LINK_RANGE)) {
      if (a===b || !parents.has(a) || a.owner!==b.owner) continue;
      const d = dist(a,b);
      if (d<=LINK_RANGE) edges.push({a,b,d});
    }
  }
  function root(b) {
    while (parents.get(b)!==b) { parents.set(b,parents.get(parents.get(b))); b=parents.get(b); }
    return b;
  }
  edges.sort((l,r)=>l.d-r.d);
  for (const edge of edges) {
    const a=root(edge.a), b=root(edge.b);
    if (a===b) continue;
    parents.set(a,b);
    links.push(edge); edge.a.linked=edge.b.linked=true;
  }
  G.links=links;
  // only one income station per headquarters pays: the oldest linked ones first
  const paying={};
  for (const b of active.filter(b=>b.def.income&&b.linked).sort((l,r)=>l.id-r.id)) {
    const n=paying[b.owner]||0;
    if (n<incomeLimit(b.owner)) { b.paying=true; paying[b.owner]=n+1; }
  }
  for (const p of G.players) p.rpSources={labs:0};
  // Labs do not stack: the best one pays in full (a linked lab counts first), the next LAB_EXTRA_MAX add LAB_EXTRA each, the rest nothing.
  const firstLab={}, extras={};
  for (const b of active) {
    const p=G.players[b.owner], F=FACTIONS[p.faction];
    if (b.type===F.roles.lab && (!firstLab[b.owner] || (b.linked && !firstLab[b.owner].linked))) firstLab[b.owner]=b;
  }
  for (const b of active) {
    const p=G.players[b.owner];
    if (b.type!==FACTIONS[p.faction].roles.lab) continue;
    if (b===firstLab[b.owner]) b.researchRate=b.linked ? 2.5 : 1.75;
    else b.researchRate=(extras[b.owner]=(extras[b.owner]||0)+1)<=LAB_EXTRA_MAX ? LAB_EXTRA : 0;
    p.rpSources.labs+=b.researchRate;
  }
  for (const p of G.players) {
    const {labs}=p.rpSources;
    p.rpRate=researchDone(p) ? 0 : labs;       // nothing left to buy: stop collecting
  }
}
function updateResearch(dt) {
  for (const p of G.players) if (p.alive) {
    if (researchDone(p)) { p.rpRate=0; continue; }
    const before=p.rp;
    p.rp += dt*p.rpRate;
    if (Math.abs(p.rp-Math.round(p.rp))<1e-9) p.rp=Math.round(p.rp);
    if (p.id===G.human && researchTree(p).some(t=>before<t.cost && p.rp>=t.cost &&
        !p.tech.has(t.id) && t.requires.every(q=>p.tech.has(q)))) say('Research available · Tab to open');
  }
}
function updateResearchStation(b,p,dt) {
  const d=b.def;
  if (b.paying && d.income) {
    p.res.ore += dt*(d.income.ore||0);
    p.res.crystal += dt*(d.income.crystal||0);
  }
  if (!d.mend || (b.mendT=(b.mendT||0)-dt)>0) return;
  b.mendT=.5;
  let target=null;
  for (const o of near(b.x,b.y,270)) {
    if (o===b || o.dead || o.owner!==b.owner || o.hp>=o.maxHp || dist(o,b)>270 ||
        (o.kind==='building'&&!o.built) || (d.mendKind && o.kind!==d.mendKind)) continue;
    if (!target || o.hp/o.maxHp<target.hp/target.maxHp) target=o;
  }
  if (target) {
    target.hp=Math.min(target.maxHp,target.hp+d.mend*.5);
    addFx('laser',b.x,b.y,{x2:target.x,y2:target.y,color:'#6bffbb',life:.22});
  }
}
