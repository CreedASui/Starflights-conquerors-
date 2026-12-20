'use strict';

// Times are simulation seconds. Round up so an unfinished order never reads 0:00.
function buildClock(seconds){
  const t=Math.max(0,Math.ceil(seconds-1e-8));
  return Math.floor(t/60)+':'+String(t%60).padStart(2,'0');
}
function orderName(key){
  const unit=UNITS[key];
  return unit.deploysTo?BUILDINGS[unit.deploysTo].name:unit.name;
}
function productionTarget(bs){
  // Keep existing group orders routed to the shortest available queue.
  let best;
  for(const b of bs)if(b.built&&b.powered&&!(b.switchT>0)&&(!best||b.queue.length<best.queue.length))best=b;
  return best||bs[0];
}
function queueTimes(b){
  const rate=productionRate(b);
  let total=-b.prodT;
  return b.queue.map(key=>(total+=UNITS[key].buildTime)/rate);
}
function recipe(d,p,sup,seconds,reason,available,yard){
  const items=[];
  for(const k of RESOURCE_KEYS)if(d.cost[k])items.push([k,d.cost[k],p.res[k]||0]);
  if(sup)items.push(['sup',sup,available.cap-available.used]);
  const sub=items.map(([k,c,n])=>'<span class="c'+(n<c?' short':'')+'">'+c+'<i class="ico '+k+'"></i></span>').join('');
  const duration=seconds<60?Math.ceil(seconds-1e-8)+'s':buildClock(seconds);
  return {duration,seconds,items,yard,disabled:!!reason,reason,desc:d.desc,sub:sub||'Free',
    tip:[d.desc,costText(d.cost,sup),reason].filter(Boolean).join('\n')};
}

const workshop={building:null,index:-1,signature:'',details:false,groupIndex:0,group:''};
function initProductionUI(){
  const host=$('info').parentElement;
  const panel=document.createElement('section');
  panel.id='workshop';panel.hidden=true;panel.setAttribute('aria-label','Production');
  host.append(panel);
  panel.innerHTML=`
    <div class="workHead">
      <img id="workIcon" alt=""><strong id="workName"></strong>
      <button id="workCycle" title="View next selected station"></button>
      <span id="workRate"></span>
      <button id="workInfo" aria-label="Show station details" title="Station details">i</button>
    </div>
    <div id="workBody">
      <div class="workActive">
        <img id="orderIcon" alt="">
        <div><small id="orderStatus"></small><strong id="orderName"></strong></div>
        <b id="orderRemaining"></b>
      </div>
      <div id="workTrack" role="progressbar" aria-label="Build progress" aria-valuemin="0" aria-valuemax="100"><i></i></div>
      <div class="workSummary"><span id="queueCount"></span><span id="queueFinish"></span></div>
      <div id="workSlots" aria-label="Build orders"></div>
      <div id="orderActions" hidden>
        <button id="makeNext">Build next</button>
        <button id="refundOrder"></button>
        <button id="closeOrder" aria-label="Back to active build">×</button>
      </div>
    </div>`;
  const stage=$('workSlots');
  for(let i=0;i<MAX_QUEUE;i++){
    const btn=document.createElement('button');
    btn.innerHTML='<img alt=""><span></span>';
    btn.onclick=()=>{if(validOrder(i)){workshop.index=workshop.index===i?-1:i;updateProductionUI();}};
    stage.append(btn);
  }
  $('workInfo').onclick=()=>{workshop.details=!workshop.details;updateProductionUI();};
  $('workCycle').onclick=()=>{workshop.groupIndex++;updateProductionUI();};
  $('closeOrder').onclick=()=>{workshop.index=-1;updateProductionUI();};
  function validOrder(i){
    const b=workshop.building;
    return G&&b&&mine(b)&&UI.sel.includes(b)&&!b.dead&&b.kind==='building'&&
      b.queue[i]&&workshop.signature===b.queue.join('/');
  }
  function edit(cancel){
    const b=workshop.building,i=workshop.index;
    if(!validOrder(i))return;
    if(cancel){
      const key=b.queue[i];
      cmdCancelAt(b,i);
      say(orderName(key)+' refunded');
    }else cmdMakeNext(b,i);
    workshop.index=-1;updateHUD();
  }
  $('refundOrder').onclick=()=>edit(true);
  $('makeNext').onclick=()=>edit(false);
  const preview=document.createElement('aside');
  preview.id='recipePreview';preview.hidden=true;
  $('card').parentElement.append(preview);
  const card=$('card');
  for(const event of ['pointerover','focusin'])card.addEventListener(event,ev=>{
    const button=ev.target.closest('.cmd');
    if(button){workshop.preview=button;updateRecipePreview();}
  });
  for(const event of ['pointerleave','focusout'])card.addEventListener(event,()=>{
    workshop.preview=null;preview.hidden=true;
  });
}
function setWorkText(id,value){
  const el=$(id);
  if(el.textContent!==value)el.textContent=value;
}
function workPicture(img,key){
  if(img.dataset.key===key)return;
  img.dataset.key=key;img.src='assets/icons/'+key+'.png';
}
function updateProductionUI(){
  const panel=$('workshop'),host=panel.parentElement,w=workshop;
  const group=UI.sel.filter(b=>mine(b)&&!b.dead&&b.kind==='building'&&(b.def.produces||!b.built));
  const show=group.length>0&&group.length===UI.sel.length;
  if(!show){
    if(!panel.hidden){panel.hidden=true;host.classList.remove('producing','stationDetails');}
    w.building=null;w.group='';return;
  }
  const groupKey=group.map(b=>b.id).join(',');
  if(groupKey!==w.group){w.group=groupKey;w.groupIndex=0;}
  w.groupIndex%=group.length;
  const b=group[w.groupIndex],pending=!b.built;
  const signature=b.queue.join('/');
  if(b!==w.building){w.details=false;w.index=-1;w.building=b;w.paint=null;}
  if(w.signature!==signature){w.index=-1;w.signature=signature;}
  const selected=w.index>=0,idx=Math.max(0,w.index),key=b.queue[idx];
  const rate=productionRate(b),times=queueTimes(b),total=times.at(-1)||0;
  const halted=b.switchT>0?'Switching':!b.powered?'No power':b.sling?'Offline':'';
  const progress=pending?b.progress:key&&idx===0?b.prodT/UNITS[key].buildTime:0;
  const pct=Math.min(100,Math.floor(progress*100));
  const waiting=idx>0,building=!!key||pending;
  const time=pending?(1-b.progress)*b.def.buildTime:times[idx];
  // Animate the bar continuously. Only repaint controls when displayed values change.
  const track=$('workTrack');
  track.firstChild.style.transform='scaleX('+Math.min(1,Math.max(0,progress))+')';
  const paint=[groupKey,w.groupIndex,signature,w.index,w.details,pending,halted,rate,UI.paused,
    pct,pending?Math.ceil(b.hp):0,pending?buildClock(time):times.map(buildClock).join(',')].join('|');
  if(w.paint===paint)return;
  w.paint=paint;
  panel.hidden=false;host.classList.add('producing');
  host.classList.toggle('stationDetails',w.details);
  if(panel.dataset.faction!==b.def.faction)panel.dataset.faction=b.def.faction;
  $('workBody').hidden=w.details;
  $('workInfo').textContent=w.details?'×':'i';
  $('workInfo').setAttribute('aria-label',w.details?'Show production':'Show station details');
  $('workCycle').hidden=group.length<2;
  if(group.length>1)setWorkText('workCycle',(w.groupIndex+1)+'/'+group.length+' ›');
  workPicture($('workIcon'),b.type);
  setWorkText('workName',b.def.name);
  setWorkText('workRate',pending?'':halted||('×'+Number(rate.toFixed(3))+' speed'));
  $('workRate').classList.toggle('blocked',!!halted&&!pending);
  if(w.details)return;
  workPicture($('orderIcon'),key||b.type);
  setWorkText('orderStatus',pending?'Construction · '+pct+'%':!key?'Production':
    waiting?'Order '+(idx+1)+' · ready in':(halted||UI.paused?'Paused':'Building')+' · '+pct+'%');
  setWorkText('orderName',key?orderName(key):pending?b.def.name:'Queue empty');
  setWorkText('orderRemaining',!building?'':!pending&&halted?'—':buildClock(time));
  track.hidden=!building||waiting;
  track.setAttribute('aria-valuenow',pct);
  setWorkText('queueCount',pending?'Hull '+Math.ceil(b.hp)+' / '+b.maxHp:
    (b.queue.length===MAX_QUEUE?'Full':'Queue')+'  '+b.queue.length+' / '+MAX_QUEUE);
  setWorkText('queueFinish',pending?'Until operational':!key?'Choose a build':halted?'Production paused':'All ready in '+buildClock(total));
  $('workSlots').hidden=pending;
  for(let i=0;i<MAX_QUEUE&&!pending;i++){
    const btn=$('workSlots').children[i],k=b.queue[i];
    btn.disabled=!k;
    btn.classList.toggle('running',!!k&&i===0);
    btn.setAttribute('aria-pressed',String(i===w.index));
    btn.firstChild.hidden=!k;
    if(k)workPicture(btn.firstChild,k);
    const caption=k?!halted?buildClock(times[i]):'—':String(i+1);
    if(btn.lastChild.textContent!==caption)btn.lastChild.textContent=caption;
    const text=k?orderName(k)+(halted?' · paused':' · ready in '+caption)+' · manage order':'Empty slot '+(i+1);
    if(btn.title!==text){btn.title=text;btn.setAttribute('aria-label',text);}
  }
  $('orderActions').hidden=!selected;
  if(selected){
    $('makeNext').hidden=idx<2;
    const refund=$('refundOrder'),cost=UNITS[key].cost;
    if(refund.dataset.key!==key){
      refund.dataset.key=key;refund.innerHTML='Cancel · refund '+costHTML(cost);
      refund.setAttribute('aria-label','Cancel '+orderName(key)+' and refund '+costText(cost));
    }
  }
}
function updateRecipePreview(){
  const el=$('recipePreview'),btn=workshop.preview;
  const b=btn?.isConnected&&UI.card?.[btn.dataset.i];
  if(!b?.duration){if(!el.hidden)el.hidden=true;return;}
  const yard=b.yard;
  const wait=yard?queueTimes(yard).at(-1)||0:0;
  const shortage=b.items.filter(([,cost,have])=>have<cost)
    .map(([k,c,n])=>Math.ceil(c-n)+' '+(k==='sup'?'supply':k)).join(' · ');
  const message=shortage?'Missing '+shortage:b.reason||'';
  const eta=wait&&!b.reason?' · Ready in '+buildClock(wait+b.seconds):'';
  const markup='<strong>'+b.label+'</strong><span>'+b.duration+' build'+eta+'</span>'+
    '<div>'+b.desc+'</div><div class="sub">'+b.sub+'</div>'+(message?'<em>'+message+'</em>':'');
  if(el._html!==markup){el.innerHTML=markup;el._html=markup;}
  if(el.hidden)el.hidden=false;
}
