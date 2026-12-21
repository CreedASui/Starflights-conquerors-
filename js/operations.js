'use strict';

function initOperations(){
  $('hud').insertAdjacentHTML('beforeend',`
    <button id="opsOpen" aria-expanded="false" aria-controls="opsPanel">Operations <kbd>F2</kbd></button>
    <aside id="opsPanel" hidden aria-label="Operations">
      <header><strong>Operations</strong><button id="opsClose" aria-label="Close operations">×</button></header>
      <nav><button data-tab="orders">Orders</button><button data-tab="projects">Projects</button><button data-tab="sector">Sector</button></nav>
      <div id="opsList"></div>
    </aside>`);
  $('opsOpen').onclick=$('opsClose').onclick=toggleOps;
  $('opsPanel').onclick=ev=>{
    const btn=ev.target.closest('button');
    if(!btn||!G)return;
    if(btn.dataset.tab){UI.opsTab=btn.dataset.tab;$('opsList').scrollTop=0;}
    if(btn.dataset.action){
      const error=runOperation(btn.dataset.action);
      if(error)say(error);
    }
    updateOperations(true);
  };
}
function toggleOps(){
  const panel=$('opsPanel');panel.hidden=!panel.hidden;
  $('opsOpen').setAttribute('aria-expanded',String(!panel.hidden));updateOperations(true);
}
function targetOperation(x,y){
  const mode=UI.mode.action,us=selUnits(),p=G.players[G.human];
  let error;UI.mode=null;
  if(G.over||!inMap(x,y,0))return;
  if(mode==='focus'||mode==='strike'){
    const b=selBuildings()[0];if(!b)return;
    if(mode==='focus'&&b.def.shield)b.focus=Math.atan2(y-b.y,x-b.x);
    if(mode==='strike')error=activateStructure(b,x,y);
    if(error)say(error);else ping(x,y,p.color);return;
  }
  if(!us.length)return;
  if(mode==='board'){
    const err=boardShip(us[0],entityAt(x,y));if(err)say(err);else say('Boarding · hold range for four seconds');return;
  }
  if(mode==='jump'){
    if(p.jumpAt>G.time||Math.hypot(x-us[0].x,y-us[0].y)>(p.tech.has('signature')?1250:900))return say('Out of range or charging');
    jumpFleet(us,x-us[0].x,y-us[0].y);p.jumpAt=G.time+(p.tech.has('signature')?40:65);
  }else if(mode==='fire'){
    const u=us.find(u=>u.titan);
    if(u)error=superweapon(u,x,y);
  }else routeFleet(us,x,y,mode==='guard');
  if(error)say(error);else ping(x,y,p.color);
}
function runOperation(action){
  const p=G.players[G.human],b=selBuildings()[0],us=selUnits();
  const [key,value]=action.split(':');
  if(G.over&&key!=='locate'&&key!=='zoom')return 'Match complete';
  if(key==='locate'){
    const a=value==='hazard'?G.front.hazard:getEnt(+value);
    if(a){centerCam(a.x,a.y);ping(a.x,a.y,'#ffc977');toggleOps();}
    return;
  }
  if(key==='zoom'){cam.zoom=cam.zoom>.4?.28:1;aimCamera();return;}
  if(key==='redirect'){p.redirect=!p.redirect;return;}
  if(key==='shape'){p.pattern=value;return;}
  if(key==='rotate'){p.facing=((p.facing||0)+Math.PI/4)%(Math.PI*2);return;}
  if(key==='spacing'){p.spacing=+value;return;}
  if(key==='camera'){toggleBattleCamera(UI.sel[0]);toggleOps();return;}
  if(['focus','strike','board','patrol','guard','jump','fire'].includes(key)){
    UI.mode={type:'operation',action:key};toggleOps();
    say(key==='board'?'Choose a damaged enemy warship':key==='focus'?'Click toward the threat':'Choose a point on the map · right-click to cancel');return;
  }
  if(us.length){
    if(key==='range'){for(const u of us)u.engageRange=+value;return;}
    if(key==='evolve')return evolveFleet(p,us);
    if(key==='restore')return recoverSite(us[0],getEnt(+value));
    if(key==='refit')return refitShip(us[0],value);
    if(key==='recall')for(const u of us)if(u.carrier)u.recall=value==='on';
  }
  if(!b||b.dead)return;
  if(key==='balance')b.focus=null;
  if(key==='charge')return chargeShield(b);
  if(key==='share')b.share=!b.share;
  if(key==='tunnel')return broodTunnel(b);
  if(key==='fit')return fitStation(b,value);
  if(key==='start')return beginProject(b,value);
  if(key==='cancel'&&b.job){pay(p,b.job.cost,-1);b.job=null;}
  if(key==='gate')return useGate(b);
  if(key==='refine')b.converterOff=!b.converterOff;
  if(key==='save'&&b.queue.length)p.templates[b.type]=b.queue.slice();
  if(key==='load')for(const type of p.templates[b.type]||[]){
    const err=cmdTrain(b,type);if(err)return err;
  }
  if(key==='loop')b.loop=b.loop?null:b.queue.length?b.queue.slice():null;
}
function updateOperations(force=false){
  if(!G.front)return;
  if(UI.opsMatch!==G){
    UI.opsMatch=G;UI.opsTab='orders';$('opsPanel').hidden=true;
    $('opsOpen').setAttribute('aria-expanded','false');
  }
  const h=G.front.hazard;
  const label=h?h.name+' · '+buildClock(h.at>G.time?h.at-G.time:h.at+(h.duration||24)-G.time):'Operations <kbd>F2</kbd>';
  const trigger=$('opsOpen');
  if(trigger.dataset.label!==label){trigger.dataset.label=label;trigger.innerHTML=label;trigger.classList.toggle('warning',!!h);}
  if($('opsPanel').hidden)return;
  const p=G.players[G.human],b=selBuildings()[0],us=selUnits(),tab=UI.opsTab,d=doctrines[p.faction];
  const stamp=[tab,b?.id,us[0]?.id,us.length,Math.floor(G.time*4)].join('/');
  if(!force&&stamp===UI.opsStamp)return;UI.opsStamp=stamp;
  for(const btn of $('opsPanel').querySelectorAll('[data-tab]'))btn.classList.toggle('active',btn.dataset.tab===tab);
  let html='';
  function note(text){html+='<p>'+text+'</p>';}
  function heading(text){html+='<h4>'+text+'</h4>';}
  function option(key,name,desc='',active=false,locked=false){
    html+='<button data-action="'+key+'" class="'+(active?'active':'')+'" '+(locked?'disabled':'')+'>'+name+(desc?'<small>'+desc+'</small>':'')+'</button>';
  }
  if(h)option('locate:hazard',h.name+' · locate',h.tip||'Shields and sensors disrupted');
  if(tab==='sector'){
    heading('Sector intelligence');
    option('zoom','Strategic zoom','Toggle tactical identification markers');
    note('Dust hides silent ships. Radar reveals them. Hold a ship within 180 of a derelict hulk uncontested for 15 seconds to gain +5% damage. Archives secured · '+(p.archives||0));
    note(G.players.filter(q=>q.isAI).map(q=>FACTIONS[q.faction].name+' · '+q.ai.personality).join('<br>'));
    heading('Known sites');
    for(const a of G.front.sites.filter(a=>!a.dead&&isVisible(a)).sort((a,c)=>dist(a,cam)-dist(c,cam)).slice(0,12))
      option('locate:'+a.id,a.archive?'Hulk archive':'Derelict fleet',a.archive?(a.claimed?'Decoded':a.expired?'Expired':a.contested?'Contested':Math.floor(a.study||0)+' / 15s'):'Approach within 165 to restore');
  }else if(tab==='projects'){
    heading(b?b.def.name:'Megastructures');
    note('Select a completed station. Projects permanently anchor the host and pause without power.');
    if(!p.tech.has('network'))note('Unlock '+researchTree(p).find(n=>n.id==='network').name+' in Research first.');
    if(b?.job){
      note(projects[b.job.key][0]+' · '+(stationOnline(b)?buildClock(b.job.left):'Paused'));
      option('cancel','Cancel project','Full resource refund');
    }else for(const [key,[name,ore,crystal,iridium,time,desc]] of Object.entries(projects)
      .sort(([a],[c])=>Number(signatureProjects[p.faction].includes(c))-Number(signatureProjects[p.faction].includes(a)))){
      if(specialOwner[key]&&specialOwner[key]!==p.faction)continue;
      if(key.startsWith('tier'))continue;
      if(b?.mega&&(!fleetHulls[key]||b.mega!=='forge'))continue;
      const err=b?projectError(b,key):'Select a station';
      option('start:'+key,(key==='titan'?d[0]:key==='carrier'?carrierNames[p.faction]:name)+' · '+buildClock(time),desc+'<br>'+costHTML({ore,crystal,iridium})+(err?'<br>'+err:''),false,!!err);
    }
    heading('Active projects');
    for(const e of G.ents)if(mine(e)&&(e.job||e.mega))option('locate:'+e.id,e.def.name+' · '+projects[e.job?.key||e.mega][0],e.job?buildClock(e.job.left):'Operational');
  }else{
    if(b){
      heading(b.def.name+' · Tier '+(b.tier||1));
      if(b.def.shield){
        option('charge','Emergency overcharge',b.pulseReady>G.time?'Recharging · '+buildClock(b.pulseReady-G.time):'65 crystal · instant charge and 38% damage reduction',b.overShield>G.time,!shieldUp(b)||b.pulseReady>G.time||p.res.crystal<65);
        option('focus','Aim shield sector','120° front takes 48% less damage. Other angles take 19% more.',b.focus!=null);
        if(b.focus!=null)option('balance','Restore all-round protection');
        if(b.mega!=='citadel')option('share','Draw from nearby shields','When linked and below 65%, draw up to 85/s from linked neighbors above 70%.',!!b.share);
      }
      if(['massdriver','vortex'].includes(b.mega))option('strike','Target '+projects[b.mega][0],b.strikeAt>G.time?buildClock(b.strikeAt-G.time):projects[b.mega][5],false,!stationOnline(b)||b.strikeAt>G.time||b.ion);
      if(b.type!=='bore'){
        const path=stationPaths[p.faction],n=b.tier||1;
        if(n>1)note(path[0]+' · '+path[2]+' Linked upgrades intercept missiles.');
        if(n===3){
          note(path[1]+' · '+path[3]+' Linked berth repairs a stationary ship within 125.');
          if(p.faction==='marrow')option('tunnel','Enter brood tunnel',b.tunnelAt>G.time?buildClock(b.tunnelAt-G.time):'Move nearby ships to another Brood heart');
        }else if(!b.job){
          const key='tier'+(n+1),[,ore,crystal,iridium,time,desc]=projects[key],err=projectError(b,key);
          option('start:'+key,'Upgrade · '+path[n-1]+' · '+buildClock(time),
            desc+'<br>'+path[n+1]+(b.def.shield?'<br>+30 shield radius · +6 recharge/s':'')+'<br>'+costHTML({ore,crystal,iridium})+(err?'<br>'+err:''),false,!!err);
        }
        if(b.job)option('cancel',projects[b.job.key][0]+' · '+(stationOnline(b)?buildClock(b.job.left):'Paused'),'Cancel and refund');
      }
      if(b.mega)note(projects[b.mega][0]+' · '+projects[b.mega][5]);
      if(b.mega==='gate')option('gate','Transfer nearby ships',b.gateAt>G.time?buildClock(b.gateAt-G.time):'Radius 165 · next online gate');
      if(b.mega==='converter')option('refine',b.converterOff?'Resume conversion':'Suspend conversion');
      if(b.def.produces){
        option('loop',b.loop?'Stop repeating':'Repeat current queue','Pays for each order as room opens',!!b.loop,!b.loop&&!b.queue.length);
        option('save','Save template','Store this queue for '+b.def.name,false,!b.queue.length);
        if(p.templates[b.type])option('load','Append template',p.templates[b.type].map(orderName).join(' · '));
      }
      if(b.type==='bore')note('Bores are temporary hosts. Fit a permanent station instead.');
      else heading('One attachment · '+costHTML(fittingCost));
      for(const [key,[name,desc]] of Object.entries(fittings)){
        if(b.type==='bore'||key==='industry'&&p.faction!=='charter'||key==='assembly'&&!b.def.produces)continue;
        option('fit:'+key,name,desc,b.fit===key,b.fit===key||!stationOnline(b)||!canAfford(p,fittingCost));
      }
    }else if(us.length){
      const u=us[0],t=us.find(e=>e.titan);
      heading(us.length===1?u.def.name:us.length+' ships');
      note('Lead ship · '+(u.kills||0)+' kills · rank '+(u.rank||0)+' / 3 · +6% damage per rank');
      const carrier=us.find(v=>v.carrier);
      if(carrier)option('recall:'+(carrier.recall?'off':'on'),carrier.recall?'Resume carrier launches':'Recall fighter wings',carrier.wing.length+' deployed · engage within 570',!!carrier.recall);
      if(u.refit==='marines')option('board','Board enemy ship',u.boardAt>G.time?buildClock(u.boardAt-G.time):'Target a regular warship at 35% hull or less · hold within 160 for 4s',!!u.boarding,u.boardAt>G.time);
      if(t)option('fire',d[1],t.specialAt>G.time?buildClock(t.specialAt-G.time):'Range 1250 · 90s recharge',false,t.specialAt>G.time);
      const w=near(u.x,u.y,165).find(o=>o.restore&&!o.dead&&dist(u,o)<165);
      if(w)option('restore:'+w.id,'Restore derelict','35 crystal · recover a damaged '+UNITS[FACTIONS[p.faction].roles.mid].name);
      option('patrol','Patrol route','Sweep between here and a destination');
      option('guard','Guard position','Intercept nearby enemies and return');
      if(u.def.supply>=4&&u.def.dmg){
        heading('Lead ship refit · '+costHTML({ore:220,crystal:95,iridium:2}));
        note('One installation at a time. Dock within 220 of an online shipyard.');
        for(const [key,[name,desc]] of Object.entries(refits))option('refit:'+key,name,desc,u.refit===key,u.refit===key);
      }
      heading('Engagement distance');
      for(const n of [180,340,520])option('range:'+n,n+' units','',u.engageRange===n);
    }else note('Select a station for attachments and production orders, or ships for patrols, recovery and tactics.');
    if(UI.sel[0]||UI.battleCam)option('camera',UI.battleCam?'Exit battle camera':'Battle camera · F4','Follow selection · Esc to return',!!UI.battleCam);
    heading('Formation · next order');
    html+='<div class="fleet-controls">';
    for(const shape of ['Box','Line','Wedge','Ring','Column'])option('shape:'+shape,shape,'',shape===p.pattern);
    option('rotate','Rotate '+Math.round((p.facing||0)*180/Math.PI)+'°');
    for(const [n,label] of [[1,'Close'],[1.45,'Open'],[2,'Wide']])option('spacing:'+n,label,'',(p.spacing||1)===n);
    html+='</div>';
    heading('Faction doctrine');
    note({charter:'Overlapping shields reinforce each other. Overloaded reactors can set off a chain reaction.',caravan:'Mobile stations skim nearby ore. Veils slow hostile projectiles.',marrow:'Injured warships consume wrecks to heal. Carapaces regenerate faster.'}[p.faction]);
    if(p.faction==='charter')option('redirect',p.redirect?'Restore balanced grid':d[2],d[3],p.redirect);
    if(p.faction==='caravan')option('jump',d[2],p.jumpAt>G.time?buildClock(p.jumpAt-G.time):p.tech.has('signature')?'Jump up to 1250 units':d[3],false,!us.length||p.jumpAt>G.time);
    if(p.faction==='marrow')option('evolve',d[2],d[3],false,!us.length);
    option('zoom','Strategic zoom');
  }
  const list=$('opsList');
  if(list._html!==html){list.innerHTML=html;list._html=html;}
}

// Shared geometry and materials stay resident when a station changes fittings.
// Shared, UV-unwrapped cross sections along the weapon axis. Shoulder
// ridges, recessed collars and flared lips survive close-up inspection.
function shellLoft(profile,sides,form){
  const pos=[],uv=[],idx=[];
  const section=(v,p)=>Math.sign(v)*Math.pow(Math.abs(v),p);
  for(let i=0;i<profile.length;i++){
    const [x,h,w,lift=0]=profile[i];
    for(let j=0;j<=sides;j++){
      const a=2*Math.PI*j/sides,k=i*(sides+1)+j;
      const y=Math.cos(a),z=Math.sin(a);
      const flute=form==='marrow'?1+.11*Math.cos(6*a+x*3):1;
      const p=form==='charter'?.38:form==='caravan'?1.34:1;
      pos.push(x,lift+h*section(y,p)*flute,w*section(z,p)*flute);
      uv.push(x+.5,j/sides);
      if(i&&j){
        const b=k-sides-1;
        idx.push(b-1,b,k,b-1,k,k-1);
      }
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);
  g.computeVertexNormals();return g;
}
const moduleKits=new Map();
function moduleKit(faction){
  if(moduleKits.has(faction))return moduleKits.get(faction);
  const bio=faction==='marrow',sail=faction==='caravan';
  const loft=rows=>shellLoft(rows,bio?18:sail?16:12,faction);
  const shell=loft(bio?[
    [-1,0,0],[-.84,.41,.47],[-.56,.88,.8],[-.41,1,1],[-.34,.71,.78],
    [-.28,.94,.95,.1],[-.04,.9,.9,.17],[.04,.62,.6,.2],[.1,.78,.79,.2],
    [.34,.65,.67,.21],[.41,.43,.46,.23],[.48,.54,.52,.28],[.71,.31,.34,.36],[1,0,0,.54]
  ]:sail?[
    [-1,0,0,.46],[-.65,.21,.36,.28],[-.26,.74,.85,.15],[0,1,1],[.24,.78,.84,-.18],
    [.38,.43,.57,-.23],[.44,.52,.59,-.19],[.71,.26,.32,0],[1,0,0,.56]
  ]:[
    [-1,0,0],[-.93,.56,.75],[-.74,.85,1],[-.31,.85,1],[-.27,.61,.86],[-.2,.61,.86],[-.15,1,1],[.43,1,1],[.8,.64,.86],[1,.3,.47],[1,0,0]
  ]);
  const barrel=loft(bio?[
    [-.5,0,0],[-.4,.76,.7],[-.27,1,.93],[-.19,.69,.65],[-.14,1,1,.12],
    [-.02,.74,.78,.2],[.02,.56,.56,.21],[.06,.82,.84,.23],[.17,.63,.6,.19],
    [.21,.46,.45,.14],[.25,.64,.68,.12],[.38,.39,.39,.04],[.46,.54,.52],
    [.5,.51,.47],[.5,.34,.32],[.38,.18,.18],[.34,0,0]
  ]:[
    [-.5,0,0],[-.49,.7,.71],[-.42,1,1],[-.18,1,1],[-.15,.66,.64],[-.09,.65,.64],
    [-.07,.86,.83],[.08,.86,.83],[.12,.54,.53],[.34,.54,.53],[.35,.73,.7],
    [.45,.73,.7],[.5,.54,.53],[.5,.36,.33],[.38,.3,.28],[.38,0,0]
  ]);
  const seat=loft([[-.5,0,0],[-.49,.77,.77],[-.29,1,1],[-.1,1,1],[-.04,.85,.85],
    [.08,.85,.85],[.13,.99,.99],[.26,.95,.95],[.42,.67,.67],[.5,0,0]]).rotateZ(Math.PI/2).scale(1,.72,1);
  const spar=loft([[-.5,0,0],[-.5,.38,.38],[-.45,.49,.49],[-.3,.49,.49],[-.27,.36,.36],
    [.22,.36,.36],[.26,.5,.5],[.43,.5,.5],[.5,.32,.32],[.5,0,0]]);
  const fang=loft([[-.5,0,0],[-.39,.55,.48],[-.24,.5,.42,.08],[0,.34,.32,.2],[.25,.21,.19,.42],[.5,0,0,.78]]).rotateZ(Math.PI/2);
  function paint(color,glow=0){
    const material=new THREE.MeshStandardMaterial({color,emissive:glow,emissiveIntensity:.72});
    finishSurface({geometry:shell,material},false,bio,sail);
    return material;
  }
  const kit={shell,barrel,seat,spar,fang,
    core:paint(bio?0x451829:sail?0x315569:0x536478),
    alloy:paint(bio?0xc3967a:sail?0xc2c7bd:0xb0beca),
    tissue:paint(bio?0x823449:0x7692aa),
    signal:paint(bio?0xe88538:sail?0x40dfcf:0xf3ac5d,bio?0xcb4021:sail?0x18bbb5:0xef772a)};
  moduleKits.set(faction,kit);return kit;
}
let kitParts;
function stationParts(){
  if(!kitParts){
    kitParts={
      arc:new THREE.TorusGeometry(1,.042,8,32,.84),
      rim:new THREE.TorusGeometry(1,.033,8,72),
      planetMesh:new THREE.SphereGeometry(1,32,24),
      planet:new THREE.MeshStandardMaterial({map:library.planet_3||null,roughness:.93})
    };
  }
  return kitParts;
}

function stationKit(o,e){
  const tier=e.kind==='building'?e.tier:0;
  const turret=e.kind==='unit'&&e.def.dmg&&e.r>=14&&!e.def.braceOnly&&e.def.weapon!=='fuse'&&cam.zoom*e.r>9;
  if(!tier&&!turret&&!e.carrier&&!e.refit&&!e.fit&&!e.mega&&!e.job&&!e.titan&&!e.archive&&!o.userData.kit)return;
  stationParts();
  const old=o.userData.kit,mega=e.mega||(e.job?.key.startsWith('tier')?null:e.job?.key),fit=e.kind==='building'?e.fit:null;
  if(!tier&&!turret&&!e.carrier&&!e.refit&&!fit&&!mega&&!e.titan&&!e.archive){if(old){o.remove(old);delete o.userData.kit;}return;}
  const key=[fit,mega,e.titan,tier,!!turret,e.carrier,e.refit].join('/');
  const t=reducedMotion.matches?0:G.time,r=e.r;
  let group=old;
  if(old?.name!==key){
    if(old)o.remove(old);
    group=new THREE.Group();group.name=key;o.add(group);o.userData.kit=group;
    const tint=e.def.faction||'caravan';
    const kit=moduleKit(tint);
    function part(parent,geo,mat,x,y,z,w,h=w,d=w){
      const shape=geo==='orb'&&mat==='planet'?kitParts.planetMesh:
        geo==='orb'?kit.shell:geo==='hub'?kit.seat:geo==='claw'?kit.fang:kit[geo]||kitParts[geo];
      const m=new THREE.Mesh(shape,mat===tint?kit.signal:kit[mat]||kitParts[mat]);
      m.receiveShadow=true;
      m.position.set(x,y,z);m.scale.set(w,h,d);parent.add(m);return m;
    }
    function mount(parent,type,x,y,z,size,angle){
      if(!loadedModels[type])return;
      const detail=loadedModels[type].clone(true);
      detail.scale.setScalar(size);detail.position.set(x,y,z);detail.rotation.y=angle;
      detail.traverse(n=>{if(n.name.toLowerCase()==='flame')n.visible=false;});
      parent.add(detail);
    }
    if(tier){
      const frame=new THREE.Group();group.add(frame);group.userData.frame=frame;
      const count=tier===3?6:3;
      for(let i=0;i<count;i++){
        const pod=new THREE.Group();frame.add(pod);pod.rotation.y=i*2*Math.PI/count;
        if(tint==='marrow'){
          part(pod,'orb','tissue',.77*r,.1*r,0,.64*r,.29*r,.23*r).rotation.z=.23;
          part(pod,'orb',tint,1.05*r,.32*r,0,.22*r,.1*r,.12*r);
          part(pod,'claw','tissue',1.31*r,.14*r,0,.32*r,.6*r,.32*r).rotation.z=-2.02;
        }else if(tint==='caravan'){
          part(pod,'arc','alloy',0,0,0,1.26*r).rotation.set(Math.PI/2,0,-.42);
          part(pod,'arc',tint,0,0,0,1.18*r).rotation.set(Math.PI/2,0,-.42);
          part(pod,'orb','core',1.14*r,0,0,.24*r,.1*r,.4*r);
          part(pod,'orb',tint,1.31*r,.05*r,0,.064*r,.08*r,.23*r);
        }else{
          part(pod,'spar','core',.94*r,.04*r,0,.94*r,.22*r,.21*r);
          part(pod,'hub','alloy',1.24*r,.12*r,0,.29*r,.48*r,.29*r);
          part(pod,'hub',tint,1.24*r,.22*r,0,.3*r,.05*r,.3*r);
          part(pod,'hub','core',1.24*r,.33*r,0,.2*r,.16*r,.2*r);
        }
      }
      if(tier===3){
        part(frame,'rim',tint,0,.06*r,0,1.11*r).rotation.x=Math.PI/2;
        part(frame,'rim','core',0,0,0,1.08*r).rotation.x=Math.PI/2;
      }
    }
    function weapon(parent,size){
      const bio=tint==='marrow',sail=tint==='caravan';
      part(parent,'seat','core',0,-.062*size,0,.23*size,.31*size,.23*size);
      part(parent,'shell',bio?'tissue':'alloy',-.08*size,.024*size,0,.29*size,.135*size,.21*size);
      for(const side of [-1,1]){
        const z=side*(sail?.158:.123)*size;
        const barrel=part(parent,'barrel',bio?'tissue':'core',size*.2,.083*size,z,.64*size,.096*size,.08*size);
        barrel.rotation.y=-side*(sail?.14:.045);
        if(tint==='charter')(parent.userData.barrels??=[]).push(barrel);
        const lip=part(parent,'barrel',tint,.506*size,.083*size,z+side*size*(sail?.042:.013),.025*size,.027*size,.024*size);
        (parent.userData.tips??=[]).push(lip);
        for(let j=0;j<3;j++){
          const x=(j*.112-.1)*size;
          const scale=size*(1-j*.16);
          const rib=part(parent,bio?'fang':sail?'shell':'spar','alloy',x,.136*size,z+side*.04*size,
            scale*(bio?.068:.158),scale*(bio?.19:.064),scale*.082);
          rib.rotation.z=bio?-.87:.24;rib.rotation.y=-side*(sail?.58:.28);
        }
      }
    }
    if(turret){
      const pivot=new THREE.Group();group.add(pivot);group.userData.deck=pivot;
      pivot.position.set(.06*r,.39*r,0);weapon(pivot,r);
      group.userData.plates=[];
      for(const side of [-1,1]){
        const plate=new THREE.Group();group.add(plate);group.userData.plates.push(plate);
        plate.position.set(-.18*r,.22*r,side*.39*r);plate.rotation.y=side*.19;
        for(let j=0;j<3;j++){
          const leaf=part(plate,'shell',tint==='marrow'?(j===1?'alloy':'tissue'):'alloy',
            (j-1)*.18*r,(j===1?.046:0)*r,0,r*.218,r*.072,r*.126);
          leaf.rotation.z=.21;leaf.rotation.y=-side*.29;
        }
      }
    }
    if(e.carrier||e.refit||mega)buildBattleKit(group,e,mega,part,tint,r);
    if(e.titan){
      const flank={charter:'lancer',caravan:'cutter',marrow:'maw'}[tint];
      for(const side of [-1,1]){
        const z=side*r*.88;
        mount(group,flank,.11*r,.08*r,z,r*.81,side*.12);
        part(group,'spar','alloy',-.2*r,0,z*.62,r*.24,r*.12,r*.59);
      }
    }
    function gun(name,z){
      const pivot=new THREE.Group();group.add(pivot);pivot.position.set(0,r*.57,z);
      group.userData[name]=pivot;
      weapon(pivot,r*.94);
    }
    if(e.titan||['rail','flak','salvo'].includes(fit))gun('gun',-.42*r);
    if(e.titan||mega==='fort')gun('heavyGun',.42*r);
    if(fit&&!group.userData.gun){
      const pod=new THREE.Group();group.add(pod);
      part(pod,'spar','alloy',0,0,r*.76,r*.27,r*.23,r*.78);
      part(pod,'hub','core',0,0,r*1.13,r*.33);
      part(pod,'hub',tint,0,.1*r,r*1.13,r*.24);
      if(fit==='radar'||fit==='jam')part(pod,'rim','alloy',0,.37*r,r*1.13,r*.34).rotation.y=.78;
    }
    if((mega&&!['hive','carrier','titan'].includes(mega))||e.titan||e.archive){
      const ring=new THREE.Group();group.add(ring);group.userData.ring=ring;
      const radius=r*(e.titan?1.04:e.archive?1.45:1.92);
      ring.scale.setScalar(radius);
      if(mega==='fort')part(ring,'orb','planet',0,-.48,0,.78);
      const n=mega==='swarm'?16:mega==='forge'?6:e.titan?4:8;
      part(ring,'rim','alloy',0,0,0,1).rotation.x=Math.PI/2;
      part(ring,'rim',tint,0,.015,0,.952,.952,.21).rotation.x=Math.PI/2;
      if(mega==='converter'||mega==='gate')part(ring,'rim',tint,0,0,0,.82).rotation.x=.72;
      for(let i=0;i<n;i++){
        const pivot=new THREE.Group();ring.add(pivot);pivot.rotation.y=i*2*Math.PI/n;
        part(pivot,'spar','alloy',.68,0,0,.68,.045,.055);
        if(mega==='forge'||mega==='fort'||e.archive){
          part(pivot,'hub','alloy',1,0,0,.145,.31,.145);
          part(pivot,'hub',tint,1,.087,0,.15,.028,.15);
          mount(pivot,FACTIONS[tint].roles.turret,1,.107,0,.185,0);
        }else{
          part(pivot,tint==='marrow'?'orb':'spar','core',1,0,0,.21,.12,mega==='swarm'?.29:.17);
          part(pivot,'spar',tint,1.01,.065,0,.145,.024,.038);
        }
      }
    }
  }
  const {deck,frame}=group.userData;
  if(group.userData.bays)for(const door of group.userData.bays){
    const open=!reducedMotion.matches&&e.launchedAt!=null?Math.max(0,1-(t-(e.lastLaunch??e.launchedAt))/1.6):0;
    door.position.x=door.userData.x+door.userData.side*r*.32*open;
  }
  if(deck){
    deck.visible=!(e.gunOut>G.time);
    if(deck.userData.barrels){
      const heat=Math.max(0,(e.heat||0)-(G.time-(e.hotAt??0))*.34);
      const metal=moduleKit('charter');
      for(const barrel of deck.userData.barrels)barrel.material=heat>.56?metal.signal:heat>.17?metal.tissue:metal.core;
    }
    const [port,starboard]=group.userData.plates;
    port.visible=e.hp>e.maxHp*.62;starboard.visible=e.hp>e.maxHp*.31;
    const target=getEnt(e.aim);
    const yaw=target&&G.time-e.firedAt<3?e.angle-Math.atan2(target.y-e.y,target.x-e.x):0;
    const delta=yaw-deck.rotation.y;
    const dt=clamp(t-(deck.userData.last??t-.1),0,.12);deck.userData.last=t;
    deck.rotation.y+=reducedMotion.matches?delta:Math.atan2(Math.sin(delta),Math.cos(delta))*(1-Math.exp(-18*dt));
    deck.position.x=r*(.06-(reducedMotion.matches?0:.16*Math.exp(-14*(t-(e.firedAt??-99)))));
  }
  if(frame){
    if(e.def.faction==='caravan'){frame.rotation.y=t*.14;frame.rotation.x=.21*Math.cos(t*.7);}
    if(e.def.faction==='marrow')frame.scale.setScalar(1+.052*marrowPulse(t));
  }
  for(const slot of ['gun','heavyGun']){
    const gun=group.userData[slot];if(!gun)continue;
    const target=getEnt(e[slot+'Aim']);
    gun.rotation.y=target?(e.kind==='unit'?e.angle:0)-Math.atan2(target.y-e.y,target.x-e.x):.35*Math.sin(t+gun.position.z);
  }
  const ring=group.userData.ring;
  if(ring){
    ring.rotation.y=t*(mega==='swarm'?.23:.065);
    ring.rotation.z=mega==='gate'?1.2:e.titan?.32:.09;
    if(e.job&&!e.mega)ring.scale.setScalar(r*1.92*(.32+.68*(1-e.job.left/e.job.duration)));
    else if(mega)ring.scale.setScalar(r*1.92);
  }
}
function drawOperations(vis){
  ctx.save();
  const t=reducedMotion.matches?0:G.time,h=G.front.hazard;
  drawBattleEffects(vis,t);
  if(h&&!h.kind){
    ctx.strokeStyle=h.nova?'#ffad61':'#79bbff';ctx.lineWidth=2;
    ctx.setLineDash([12,6]);gCircle(h.x,h.y,h.r);ctx.stroke();ctx.setLineDash([]);
    if(G.time>=h.at){ctx.fillStyle='#418aff22';ctx.fill();}
  }
  for(const star of G.suns){
    const collectors=G.front.swarms?.get(star);
    if(!collectors?.length||!onScreen(star.x,star.y,300))continue;
    for(const source of collectors){
      if(!isVisible(source)||!stationOnline(source))continue;
      ctx.strokeStyle='#ffcc7577';gCircle(star.x,star.y,225);ctx.stroke();
      for(let j=0;j<24;j++){
        const a=j*Math.PI/12+t*.1;
        const pad=worldToScreen(star.x+225*Math.cos(a),star.y+225*Math.sin(a),36+52*Math.sin(a));
        if(!pad.s)continue;
        ctx.save();ctx.translate(pad.x,pad.y);ctx.rotate(a);ctx.scale(pad.s,pad.s);
        ctx.fillStyle='#233751';ctx.strokeStyle='#ffdf8c';ctx.fillRect(-7,-14,14,28);ctx.strokeRect(-7,-14,14,28);
        ctx.fillStyle='#ffd589';ctx.fillRect(-9,-1,18,2);ctx.restore();
      }
    }
  }
  for(const v of G.front.gravity){
    ctx.strokeStyle='#ba91ff';for(let i=0;i<9;i++){gCircle(v.x,v.y,25+i*37,t*2+i,t*2+i+3);ctx.stroke();}
  }
  if(UI.mode?.type==='operation'){
    const mode=UI.mode.action;
    const u=['focus','strike'].includes(mode)?selBuildings()[0]:mode==='fire'?selUnits().find(e=>e.titan):selUnits()[0];ctx.strokeStyle='#62e8ff';ctx.setLineDash([6,6]);
    if(u) {
      gLine(u.x,u.y,UI.mouse.wx,UI.mouse.wy);ctx.stroke();
      const limit={fire:1250,jump:G.players[u.owner].tech.has('signature')?1250:900,strike:u.mega==='massdriver'?1800:1400,board:160}[mode];
      if(limit){gCircle(u.x,u.y,limit);ctx.stroke();}
      if(mode==='focus'){const a=Math.atan2(UI.mouse.wy-u.y,UI.mouse.wx-u.x);gCircle(u.x,u.y,u.def.shield.radius,a-Math.PI/3,a+Math.PI/3);ctx.stroke();}
    }
    gCircle(UI.mouse.wx,UI.mouse.wy,mode==='fire'?(u?.def.faction==='charter'?210:310):mode==='strike'?(u?.mega==='massdriver'?135:270):mode==='board'?24:70);ctx.stroke();ctx.setLineDash([]);
  }
  ctx.font='bold 11px system-ui';ctx.textAlign='center';
  for(const {a,b} of G.front.screens||[]){
    if(!screenReady(a,b)||!isVisible(a)||!isVisible(b)||!onScreen(a.x,a.y,400))continue;
    const x=worldToScreen(a.x,a.y,10),y=worldToScreen(b.x,b.y,10);
    if(x.s&&y.s){
      beam(x,y,'#72eaff',3,.19);
      ctx.save();ctx.strokeStyle='#9cf6ff99';ctx.setLineDash([7,9]);ctx.lineDashOffset=-t*16;
      gLine(a.x,a.y,b.x,b.y);ctx.stroke();ctx.restore();
    }
  }
  for(const e of vis){
    const p=worldToScreen(e.x,e.y,flyH(e)),r=p.s*e.r;
    if(!p.s)continue;
    if(cam.zoom<.42&&e.owner>=0){
      ctx.save();ctx.translate(p.x,p.y);ctx.fillStyle=G.players[e.owner].color;
      ctx.strokeStyle='#020914';ctx.lineWidth=2;
      if(e.kind==='building'){ctx.fillRect(-5,-5,10,10);ctx.strokeRect(-5,-5,10,10);}
      else{ctx.rotate(e.angle);ctx.beginPath();ctx.moveTo(6,0);ctx.lineTo(-4,4);ctx.lineTo(-4,-4);ctx.closePath();ctx.fill();ctx.stroke();}
      ctx.restore();continue;
    }
    if(e.route&&UI.sel.includes(e)){
      const {from,to}=e.route;
      ctx.strokeStyle='#78d9ff99';gLine(from.x,from.y,to.x,to.y);ctx.stroke();gCircle(to.x,to.y,28);ctx.stroke();
    }
    if(e.restore||e.archive||e.job||e.titan||e.rank){
      ctx.fillStyle='#96edff';
      ctx.fillText(e.restore?'Salvage':e.archive?(e.claimed?'Decoded':e.expired?'Salvage':e.contested?'Contested':'Archive · '+Math.floor(e.study||0)+'/15'):e.job?projects[e.job.key][0]+' · '+buildClock(e.job.left):e.titan?e.def.name:'◆'.repeat(e.rank),p.x,p.y-r-15);
    }
    if(e.kind==='asteroid'||r<5)continue;
    if(e.kind==='unit'&&e.launchedAt!=null&&G.time-e.launchedAt<2.8&&!reducedMotion.matches){
      const age=(G.time-e.launchedAt)/2.8;
      ctx.save();ctx.globalAlpha=1-age;ctx.strokeStyle=G.players[e.owner].color;ctx.lineWidth=2;
      for(let i=0;i<3;i++){
        const v=age*1.5-i*.22;
        if(v<=0||v>=1)continue;
        const radius=e.r*(.6+v*2.6);
        if(e.def.faction==='charter'){
          ctx.setLineDash([14,6]);gCircle(e.x,e.y,radius);ctx.stroke();
        }else if(e.def.faction==='caravan'){
          for(const side of [-1,1]){
            const a=e.angle+side*(.6+v);
            gCircle(e.x,e.y,radius,a-.78,a+.78);ctx.stroke();
          }
        }else{
          for(let k=0;k<12;k++){
            const a=k*.524+v*.35;
            const q=worldToScreen(e.x+radius*Math.cos(a),e.y+radius*Math.sin(a),v*25);
            if(q.s)halo(q,10*(1-v)+2,'#c4ff7f',.68);
          }
        }
      }
      halo(p,r*2.6,ctx.strokeStyle,.55*(1-age));ctx.restore();
    }
    if(e.echo||e.veiledUntil>G.time&&hidden(e))halo(p,r*1.65,'#68ffe8',.35);
    if(e.sporeUntil>G.time){
      for(let i=0;i<14;i++){
        const a=i*2.4+t*.37,d=(e.tier===3?245:190)*(.2+((i*.61+t*.5)%1)*.8);
        const q=worldToScreen(e.x+d*Math.cos(a),e.y+d*Math.sin(a),12);
        if(q.s)halo(q,q.s*66,'#b2ef55',.27);
      }
    }
    if(e.berth&&stationOnline(e)){
      const ship=getEnt(e.berth);
      if(ship){
        const q=worldToScreen(ship.x,ship.y,flyH(ship));
        if(q.s){beam(p,q,'#5decc5',1.4,.7);halo(q,ship.r*q.s*1.6,'#6fffd0',.33);}
      }
    }
    if(e.kind==='unit'&&e.hp<.62*e.maxHp&&e.wound!=null&&!reducedMotion.matches){
      const a=e.wound+e.angle,color=e.def.faction==='marrow'?'#b3f34c':e.def.faction==='caravan'?'#52fff1':'#ff9a45';
      const x=e.x+Math.cos(a)*e.r*.61,y=e.y+Math.sin(a)*e.r*.61;
      for(let i=0;i<6;i++){
        const v=(t*1.6+i/6)%1,d=e.r*v,theta=a+.5*Math.sin(i*4+e.id);
        const q=worldToScreen(x+d*(Math.cos(theta)-(e.moving?1.8*Math.cos(e.angle):0)),y+d*(Math.sin(theta)-(e.moving?1.8*Math.sin(e.angle):0)),flyH(e)+v*8);
        if(q.s)halo(q,(i%2?3:r*.43)*(1-v)+1,color,.84*(1-v));
      }
    }
    if(e.job||e.built===false){
      const progress=e.job?1-e.job.left/e.job.duration:e.progress;
      ctx.strokeStyle='#75edffaa';ctx.lineWidth=1.4;
      const rad=e.r*(e.job?2:1.17);
      for(let i=0;i<3;i++){
        const a=t*.9+2.094*i;gCircle(e.x,e.y,rad,a,a+1.5);ctx.stroke();
        const spot=worldToScreen(e.x+rad*Math.cos(a),e.y+rad*Math.sin(a),e.r*progress*.6);
        if(spot.s){beam(spot,p,'#7cdfff',1,.6);halo(spot,8,'#ffeeab',.8);}
      }
    }
    const repair=getEnt(e.drone);
    if(repair&&stationOnline(e)&&e.fit==='repair'){
      const u=.44+.37*Math.sin(2*t),q=worldToScreen(repair.x,repair.y,flyH(repair));
      const drone=worldToScreen(e.x+(repair.x-e.x)*u,e.y+(repair.y-e.y)*u,28);
      if(drone.s&&q.s){beam(drone,q,'#63ffd4',1.6,.7);halo(drone,9,'#78ffdc',.85);ctx.fillStyle='#f0ffff';ctx.fillRect(drone.x-3,drone.y-2,6,4);}
    }
    if(e.hp<e.maxHp*.68&&e.wound!==undefined&&r>9){
      const a=e.wound+e.angle,c=e.def.faction==='marrow'?'#afe452':e.def.faction==='caravan'?'#68ffe7':'#ff8935';
      const breach=worldToScreen(e.x+Math.cos(a)*e.r*.61,e.y+Math.sin(a)*e.r*.61,flyH(e));
      if(breach.s)halo(breach,Math.max(4,r*.19),c,.78+.14*Math.sin(t*13));
    }
    if(e.hotAt&&G.time-e.hotAt<3)halo(p,r*.7,'#ff6f22',.24*Math.max(0,e.heat-(G.time-e.hotAt)*.34));
  }
  if(!reducedMotion.matches)for(const f of G.fx){
    if(f.type!=='breakup'||!seen(f.x,f.y))continue;
    const age=f.t/f.life,organic=f.faction==='marrow';
    for(let burst=0;burst<(f.capital?5:2);burst++){
      const v=(age-burst*.092)*3.2;
      if(v<0||v>1)continue;
      const q=worldToScreen(f.x+Math.cos(burst*2.4)*burst*f.size*.26,f.y+Math.sin(burst*2.4)*burst*f.size*.26,18);
      if(q.s)halo(q,q.s*f.size*(.5+v*2),organic?'#cbf749':burst%2?'#ff893e':'#ffedb9',1-v);
    }
    for(let j=0;j<18;j++){
      const pod=j%4===0,a=j*2.4,d=f.size*(pod?6:3)*Math.sqrt(age)*(.52+j%5*.12);
      const p=worldToScreen(f.x+d*Math.cos(a),f.y+d*Math.sin(a),20+j%3*9);if(!p.s)continue;
      ctx.save();ctx.translate(p.x,p.y);ctx.rotate(a+(pod?0:age*11));ctx.globalAlpha=1-age;
      if(organic){
        ctx.fillStyle=j%2?'#952244':'#cb984a';ctx.beginPath();
        ctx.ellipse(0,0,2+4*(1-age),2,0,0,Math.PI*2);ctx.fill();
        ctx.strokeStyle='#dc385b';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(0,0);
        ctx.quadraticCurveTo(-9,Math.sin(j+age*8)*8,-16*(1-age),0);ctx.stroke();
        ctx.restore();continue;
      }
      ctx.fillStyle=pod?'#b1eaff':'#786c62';ctx.fillRect(-4,-1.5,8,3);
      ctx.fillStyle=pod?'#36bcff':'#ff994a';ctx.fillRect(-5,-1,3,2);ctx.restore();
    }
  }
  ctx.restore();
}
