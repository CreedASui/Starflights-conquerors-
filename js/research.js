'use strict';

const LINK_RANGE = 360, RESEARCH_RANGE = 225, LAB_EXTRA = .25, LAB_EXTRA_MAX = 2;
const TECH_TREES = {};
for (const [f, keys] of Object.entries(BLUEPRINTS)) {
  const tree = keys.map((id, i) => ({
    id, name: BUILDINGS[id].name, building: id, desc: BUILDINGS[id].desc,
    cost: i % 2 ? 350 : 150, requires: i % 2 ? [keys[i - 1]] : []
  }));
  const names = {charter:'Grid Synchrony', caravan:'Fleet Resonance', marrow:'Hive Mind'};
  tree.push({id:'network', name:names[f], building:null, cost:700, requires:[keys[1],keys[3]],
    desc:'Increases the production bonus at all linked stations from 10% to 25%. Includes future connections.'});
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

// Seed independently, preserving the original layout and event streams. Put
// every site beside a regular host rock so the Marrow can reach it too.
function initResearch() {
  for (const p of G.players) {
    p.tech = new Set(); p.rp = 0; p.rpRate = 0;
    p.rpSources = {hq:0,labs:0,rocks:0};
  }
  G.relics = []; G.links = [];
  const random = makeRng(G.seed + 4183);
  const rocks = G.ents.filter(e => e.kind === 'asteroid' && !e.ember && e.type === 'ore');
  function site(a, home) {
    const angle = home ? Math.atan2(a.y-home.y,a.x-home.x) : random()*Math.PI*2;
    for (let j = 0; j < 20; j++) {
      const t = angle + Math.ceil(j/2)*(j%2 ? .31 : -.31);
      const x = a.x+119*Math.cos(t), y = a.y+119*Math.sin(t);
      if (x<90 || y<90 || x>G.size-90 || y>G.size-90) continue;
      if (G.starts.some(h => Math.hypot(x-h.x,y-h.y) < (home ? 280 : 740))) continue;
      if (G.relics.some(r => Math.hypot(x-r.x,y-r.y)<(home ? 430 : 1000))) continue;
      if (G.ents.some(o => Math.hypot(x-o.x,y-o.y)<o.r+62)) continue;
      if (G.suns.some(s => Math.hypot(x-s.x,y-s.y)<SUN.ring)) continue;
      const r = spawn('asteroid','relic',-1,x,y);
      G.relics.push(r);
      return true;
    }
    return false;
  }
  for (const home of G.starts) {
    const local = rocks.filter(a=>dist(a,home)<340);
    local.some(a=>site(a,home));
  }
  const goal = G.relics.length + Math.ceil(G.size/1400);
  for (let i=rocks.length-1; i>=0 && G.relics.length<goal; i--) {
    const j=Math.floor(random()*(i+1));
    [rocks[i],rocks[j]]=[rocks[j],rocks[i]];
    if (G.starts.every(s=>dist(s,rocks[i])>800)) site(rocks[i],null);
  }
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
  for (const p of G.players) p.rpSources={hq:0,labs:0,rocks:0};
  // Labs do not stack: the best one pays in full (a linked lab counts first), the next LAB_EXTRA_MAX add LAB_EXTRA each, the rest nothing.
  const firstLab={}, extras={};
  for (const b of active) {
    const p=G.players[b.owner], F=FACTIONS[p.faction];
    if (b.type===F.hq) p.rpSources.hq+=(b.researchRate=.2);
    if (b.type===F.roles.lab && (!firstLab[b.owner] || (b.linked && !firstLab[b.owner].linked))) firstLab[b.owner]=b;
  }
  for (const b of active) {
    const p=G.players[b.owner];
    if (b.type!==FACTIONS[p.faction].roles.lab) continue;
    if (b===firstLab[b.owner]) b.researchRate=b.linked ? 1.5 : 1;
    else b.researchRate=(extras[b.owner]=(extras[b.owner]||0)+1)<=LAB_EXTRA_MAX ? LAB_EXTRA : 0;
    p.rpSources.labs+=b.researchRate;
  }
  for (const r of G.relics) {
    let nearest=null, distance=Infinity;
    r.contested=false;
    for (const b of near(r.x,r.y,RESEARCH_RANGE)) {
      if (!parents.has(b) || b.def.yield) continue;      // Bores only eat: claiming takes another station
      const d=dist(r,b);
      if (d>RESEARCH_RANGE) continue;
      if (nearest && b.owner!==nearest.owner) { r.contested=true; break; }
      if (d<distance) { nearest=b; distance=d; }
    }
    r.collector=r.contested ? null : nearest;
    if (r.collector) G.players[nearest.owner].rpSources.rocks+=.8;
  }
  for (const p of G.players) {
    const {hq,labs,rocks}=p.rpSources;
    p.rpRate=researchDone(p) ? 0 : hq+labs+rocks;       // nothing left to buy: stop collecting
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
