'use strict';
// Simulation only. Prices and units are USD per ounce and ounces.
function quoteTime(q){return (q[0]*1000+q[3]+1)/1e6}
function entryPrice(o,q){
 const d=o.dir,entry=q[d===1?2:1];
 if(o.kind==='limit'&&d*(entry-o.trigger)>0||o.kind==='stop'&&d*(entry-o.trigger)<0)return null;
 const fill=entry+d*o.slip;
 return o.kind==='limit'?(d===1?Math.min(fill,o.trigger):Math.max(fill,o.trigger)):fill
}
function markOrder(o,q){
 const live=o.entry!=null;
 const price=q?q[(live?o.dir:-o.dir)===1?1:2]:null;
 return {price,profit:live&&price!=null?(price-o.entry)*o.dir*o.qty:null}
}
function portfolio(orders,balance,leverage,q){
 let margin=0,pnl=0;
 for(const o of orders){
  if(o.entry==null)continue;
  margin+=o.entry*o.qty/leverage;
  if(q)pnl+=markOrder(o,q).profit;
  else pnl=null
 }
 const equity=pnl==null?null:balance+pnl;
 return {margin,pnl,equity,free:equity==null?null:equity-margin}
}
// Funds consumed per ounce include the immediate floating loss at the opposite quote.
function fundsPerOunce(dir,entry,leverage,q){
 return entry/leverage+Math.max(0,dir*(entry-q[dir===1?1:2]))
}
function maxLots(dir,free,contract,leverage,q,slip){
 const entry=entryPrice({dir,kind:'market',slip},q);
 if(entry<=0||free<=0)return 0;
 const cost=fundsPerOunce(dir,entry,leverage,q)*contract;
 return Math.floor((free+1e-8)*100/cost)/100
}
function simulate(o,q,manual=0){
 const d=o.dir,exit=q[d===1?1:2];
 if(o.entry==null){
  const entry=entryPrice(o,q);
  if(entry==null)return;
  o.entry=entry;o.opened=quoteTime(q)
 }
 const move=d*(exit-o.entry);
 o.best=Math.max(o.best??0,move);o.worst=Math.min(o.worst??0,move);
 const hitSL=o.sl&&d*(exit-o.sl)<=0,hitTP=o.tp&&d*(exit-o.tp)>=0;
 if(!hitSL&&!hitTP&&!manual)return;
 const qty=manual||o.qty,price=exit-d*o.slip;
 const result={...o,qty,price,closed:quoteTime(q),profit:d*(price-o.entry)*qty,
  reason:manual?'手动':hitSL?'止损':'止盈'};
 o.qty=Math.max(0,+(o.qty-qty).toFixed(4));
 if(manual&&o.targets?.length){
  let remaining=o.qty;
  for(const target of o.targets){
   target.qty=Math.min(target.qty,remaining);
   remaining=+(remaining-target.qty).toFixed(4)
  }
  o.targets=o.targets.filter(t=>t.qty>0)
 }
 return result
}
// Work on the replay step's private copy. Exits release funds before pending orders compete in submission order.
function matchTick(book,q){
 const {orders,leverage}=book;
 function recordFill(fill,reason){
  if(!fill)return;
  if(reason)fill.reason=reason;
  book.closed.push(fill);book.realized+=fill.profit
 }
 function settle(o){
  const tp=o.tp;
  if(o.targets?.length)o.tp=0;
  const fill=simulate(o,q);
  o.tp=tp;
  if(fill)fill.tp=tp;
  if(fill){recordFill(fill);return}
  const exit=q[o.dir===1?1:2];
  while(o.qty&&o.targets?.length&&o.dir*(exit-o.targets[0].price)>=0){
   const target=o.targets.shift();
   recordFill(simulate(o,q,Math.min(target.qty,o.qty)),'分批止盈 '+target.price)
  }
  if(o.qty&&o.tp&&o.dir*(exit-o.tp)>=0){recordFill(simulate(o,q));return}
  if(o.qty&&o.trail){
   const sl=+(exit-o.trail*o.dir).toFixed(2);
   if(sl>0&&(!o.sl||o.dir*(sl-o.sl)>0))o.sl=sl
  }
 }
 for(const o of orders)if(o.entry!=null)settle(o);
 for(const o of orders){
  if(o.entry!=null)continue;
  const entry=entryPrice(o,q);
  if(entry==null)continue;
  const time=quoteTime(q);
  const {free}=portfolio(orders,book.balanceAt(time)+book.realized,leverage,q);
  if(entry<=0||fundsPerOunce(o.dir,entry,leverage,q)*o.qty>free+1e-8){
   book.rejected.push({closed:time,note:'挂单 #'+o.id+(entry<=0?' 成交价无效':' 可用预付款不足')+'，未成交并撤销'});
   o.qty=0;
   continue
  }
  book.opened.add(o.id);
  settle(o)
 }
 if(book.drawdown||book.stopOut){
  const balance=book.balanceAt(quoteTime(q));
  for(;;){
   const {equity,margin}=portfolio(orders,balance+book.realized,leverage,q);
   if(book.drawdown)observeEquity(book.drawdown,equity);
   if(!book.stopOut||!margin||equity*100>margin*book.stopOut)break;
   const live=orders.filter(o=>o.qty&&o.entry!=null);
   const worst=live.reduce((a,b)=>markOrder(a,q).profit<=markOrder(b,q).profit?a:b);
   recordFill(simulate(worst,q,worst.qty),'模拟强平')
  }
 }
 if(orders.some(o=>!o.qty))book.orders=orders.filter(o=>o.qty)
}
function observeEquity(drawdown,equity){
 drawdown.peak=Math.max(drawdown.peak,equity);
 drawdown.max=Math.max(drawdown.max,drawdown.peak-equity)
}
function stageTargets(o,rows,exit){
 const targets=[],contract=o.contract||100;
 let used=0,last=exit,percent=0;
 for(const [price,pct] of rows){
  if(!price&&!pct)continue;
  percent+=pct;
  if(!(price>0&&pct>0&&percent<=100&&o.dir*(price-last)>0&&(!o.tp||o.dir*(o.tp-price)>0)))return null;
  const total=Math.floor(o.qty*percent/contract+1e-8)*contract/100;
  const qty=+(total-used).toFixed(4);
  if(qty<=0)return null;
  targets.push({price,qty});used=total;last=price
 }
 return targets
}
function riskLots(budget,price,sl,slip,contract){
 const perLot=(Math.abs(price-sl)+2*slip)*contract;
 return budget>0&&price>0&&sl>0&&perLot>0?Math.floor((budget+1e-8)*100/perLot)/100:0
}
function sideTotals(orders,dir){
 let qty=0,value=0;
 for(const o of orders)if(o.dir===dir&&o.entry!=null){qty+=o.qty;value+=o.qty*o.entry}
 return {qty,average:qty?value/qty:null}
}
function report(rows){
 let net=0,peak=0,dd=0,wins=0,loss=0,n=0,streak=0,worst=0;
 for(const r of rows){
  net+=r.profit;peak=Math.max(peak,net);dd=Math.max(dd,peak-net);
  if(r.profit>0){wins+=r.profit;n++}
  if(r.profit<0){loss-=r.profit;worst=Math.max(worst,++streak)}else streak=0
 }
 return {net,dd,n,avg:net/(rows.length||1),worst,ratio:n&&loss?wins/n/(loss/rows.filter(r=>r.profit<0).length):null}
}
function closedTrades(rows,open){
 const groups=new Map(),active=new Set(open.map(o=>o.id));
 for(const r of rows){
  if(active.has(r.id))continue;
  const trade=groups.get(r.id)??{...r,qty:0,profit:0};
  trade.qty+=r.qty;trade.profit+=r.profit;trade.closed=r.closed;
  groups.set(r.id,trade)
 }
 return [...groups.values()].sort((a,b)=>a.closed-b.closed)
}
function equityPlot(account,rows,time){
 const points=[[account.capital,account.capital]];
 let balance=account.capital;
 const trace=(account.trace||[]).filter(p=>p[0]<=time);
 if(trace.length){
  for(const [,cash,equity] of trace)points.push([cash,equity])
 }else for(const r of rows){balance+=r.profit;points.push([balance,balance])}
 if(points.length===1)points.push(points[0]);
 let low=Infinity,high=-Infinity,peak=account.capital,dd=0;
 for(const [cash,equity] of points){
  low=Math.min(low,cash,equity);high=Math.max(high,cash,equity);
  peak=Math.max(peak,equity);dd=Math.max(dd,peak-equity)
 }
 const plot=document.createElement('div');plot.id='pCurve';
 const y=v=>high===low?50:90-80*(v-low)/(high-low);
 const path=k=>points.map((p,i)=>(800*i/(points.length-1)).toFixed(2)+','+y(p[k]).toFixed(2)).join(' ');
 plot.innerHTML='<div><b>账户走势</b>　<span style="color:#508ee6">━ 结余</span>　'+
  (trace.length?'<span style="color:#16aa87">━ 净值</span>　'+(account.drawdowns?.some(p=>p.time<=time)?'逐笔回撤 $'+fmt(account.drawdowns.filter(p=>p.time<=time).reduce((n,p)=>Math.max(n,p.max),dd)):'采样回撤 $'+fmt(dd)):'仅有已实现记录')+
  '　·　按操作和回放步采样</div><div class="plot"><svg viewBox="0 0 800 100" preserveAspectRatio="none">'+
  '<path d="M0 10H800 M0 50H800 M0 90H800" stroke="var(--edge)"/>'+
  (trace.length?'<polyline points="'+path(1)+'" stroke="#16aa87"/>':'')+
  '<polyline points="'+path(0)+'" stroke="#508ee6" stroke-dasharray="6 3"/></svg>'+
  '<div>'+fmt(high)+'<br>'+fmt((high+low)/2)+'<br>'+fmt(low)+'</div></div>';
 return plot
}
function validProtection(d,ref,sl,tp){
 return (!sl||sl>0&&d*(ref-sl)>0)&&(!tp||tp>0&&d*(tp-ref)>0)
}
// Only the labels move apart. The dashed lines always stay at the quoted prices.
function orderLayout(o,edit,y,top,bottom,right,width){
 const tags=[];
 const fields=[['sl','止损','#d44159'],['tp','止盈','#098969'],[o.entry?'entry':'trigger',o.entry?'持仓':'挂单','#3972cf']];
 for(const [field,label,color] of fields){
  const price=edit?.field===field&&edit.price!=null?edit.price:field==='entry'?o.entry??o.trigger:o[field];
  if(!price)continue;
  const level=y(price);
  if(level<top||level>bottom)continue;
  tags.push({field,label,color,price,level,draggable:field==='entry'&&!!o.id})
 }
 if(!tags.length)return tags;
 tags.sort((a,b)=>a.level-b.level);
 const step=Math.min(21,(bottom-top)/tags.length);
 let next=top+step/2;
 for(const [i,t] of tags.entries()){
  t.y=Math.min(Math.max(t.level,next),bottom-(tags.length-i-.5)*step);
  t.left=right-width+10;t.right=right-3;
  t.height=Math.max(0,step-2);
  next=t.y+step
 }
 return tags
}
function paintOrders(ctx,tags){
 for(const t of tags){
  const {left,right,level,y,color,height,price,label}=t;
  if(height<11)continue;
  ctx.line(left-10,level,left,y,color,1.1);
  ctx.box(left,y-height/2,right-left,height,ctx.light?'#fff':'#101722');
  ctx.box(left,y-height/2,right-left,height,color+(ctx.light?'19':'35'));
  ctx.box(left,y-height/2,3,height,color);
  const value=right-left<60?label:label+' '+px(price);
  const ink=ctx.light?color:({sl:'#ff93a0',tp:'#56e1be',entry:'#97bfff'})[t.field];
  ctx.text(value,(left+right+3)/2,y,ink,'center',Math.min(height-2,right-left<90?11:12))
 }
}
function orderHandle(p){
 return S.orderHits?.find(t=>(t.field!=='entry'||t.draggable)&&t.height>=11&&p.x>=t.left&&p.x<=t.right&&Math.abs(p.y-t.y)<=t.height/2)
}
function practiceImage(key,canvas){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open('goldwatch.practice',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('shots');
  req.onerror=()=>reject(req.error);
  req.onsuccess=()=>{
   const db=req.result;
   function run(blob){
    const tx=db.transaction('shots',canvas?'readwrite':'readonly'),store=tx.objectStore('shots');
    const action=canvas?store.put(blob,key):store.get(key);
    tx.oncomplete=()=>{resolve(action.result);db.close()};
    tx.onabort=()=>{db.close();reject(tx.error)}
   }
   if(canvas)canvas.toBlob(run,'image/webp',.8);else run()
  }
 })
}
function setupPractice(ctrl,list){
 const key='goldwatch.practice.v1';
 let state={records:[],notes:[],orders:[]},quote=null,loading=false,rev=0,at=0;
 try{const old=JSON.parse(localStorage.getItem(key));if(Array.isArray(old?.records)&&Array.isArray(old?.notes))state=old}catch{}
 const dock=document.createElement('aside');
 dock.id='paperDock';dock.hidden=true;
 document.body.append(dock);
 dock.innerHTML=`
 <div id="paperGrip" role="separator" tabindex="0" aria-label="拖动调整模拟交易区高度" title="拖动调整高度，双击收起"></div>
 <div class="pRail"><button id="paperClose" title="关闭工具箱">×</button><span>模拟交易</span></div>
 <div class="pView">
  <div class="pAction">
   <button id="setupFromNote" hidden>设置模拟账户并开始</button>
   <form id="pForm">
    <button type="button" id="pBack" hidden>返回持仓</button>
    <select id="pKind" aria-label="订单类型"><option value="market">市价</option><option value="limit">限价</option><option value="stop">突破</option></select>
    <label>触发价 <input type="number" id="pTrigger" step=".01" min=".01" disabled></label>
    <label>手数 <input type="number" min=".01" step=".01" value="0.01" id="pQty" required></label>
    <label>止损 <input type="number" min=".01" step=".01" id="pSL"></label>
    <label>止盈 <input type="number" min=".01" step=".01" id="pTP"></label>
    <label title="每盎司单边模拟滑点，美元">滑点 <input type="number" min="0" step=".01" value="0" id="pSlip" required></label>
    <input id="pTag" placeholder="交易标签" maxlength="50">
    <button id="pShort" value="-1">模拟卖出</button><button id="pLong" value="1">模拟买入</button>
    <select id="riskMode" aria-label="手数计算"><option value="manual">固定手数</option><option value="usd">风险 USD</option><option value="pct">净值 %</option></select>
    <input id="budget" aria-label="风险预算" type="number" min=".01" step=".01" value="1" hidden>
    <span id="pRisk"></span>
   </form>
   <div id="pOpen"></div>
   <div id="pBatch" hidden>
    <button id="closeBuy">平多</button><button id="closeSell">平空</button>
    <button id="closeAll">全部平仓</button><button id="cancelAll">全部撤单</button>
   </div>
   <label id="shadeControl" hidden>盈亏区 <input id="pShade" aria-label="盈亏区透明度，调至零关闭" type="range" min="0" max="40" step="2"></label>
  </div>
  <div class="pScroll">
   <table id="pTable"><thead></thead><tbody></tbody><tfoot></tfoot></table>
   <div id="pNotes" hidden><div class="pCompose"><input id="pNote" maxlength="300" placeholder="记下当时的判断"><button id="pSave">记笔记</button></div><div id="pRecords"></div></div>
   <div id="pReport" hidden></div>
  </div>
 </div>
 <div class="pTabs">
  <button data-tab="trade" class="current">交易</button><button data-tab="history">历史</button><button data-tab="notes">复盘笔记</button><button data-tab="stats">统计</button>
  <select hidden id="pRound" aria-label="模拟轮次"></select>
  <span id="pMsg"></span><span id="pQuote"></span>
  <button id="pConfig">模拟账户</button><button id="pExport">导出记录</button><button id="pTheme">深色</button>
  <button id="pFold" title="收起或展开">﹀</button>
 </div>`;
 let tab='trade',sortBy='closed',asc=true;
 state.capital??=1000;state.leverage??=20;state.contract??=100;
 state.serial??=state.records.length;
 state.records.forEach((r,i)=>{r.id??=i+1});
 // Keep the existing local account, including a ticket saved by the single-order version.
 state.orders??=state.order?[state.order]:[];
 delete state.order;
 for(const o of state.orders){
  o.id??=++state.serial;
  state.serial=Math.max(state.serial,o.id)
 }
 let adding=false;
 state.shade??=12;
 state.stopOut??=0;state.drawdowns??=[];
 function currentDD(time){
  const point=state.drawdowns.findLast(p=>p.time<=time);
  return point?{...point}:{peak:state.capital,max:0}
 }
 function storeDD(time,dd){
  const last=state.drawdowns.at(-1);
  if(last?.peak===dd.peak&&last.max===dd.max)return;
  if(last?.time===time)state.drawdowns.pop();
  state.drawdowns.push({...dd,time})
 }
 if(!state.trace){
  let cash=state.capital;
  state.trace=state.records.map(r=>[r.asof||r.closed,cash+=r.profit,cash])
 }
 $('pShade').value=state.shade;
 $('pShade').oninput=()=>{state.shade=+$('pShade').value;redraw()};
 $('pShade').onchange=()=>save();
 const selected=()=>state.orders.find(o=>o.id===state.selectedId)??state.orders.at(-1)??null;
 const ticket=o=>String(o.id).padStart(6,'0');
 const balanceAt=t=>state.records.reduce((sum,r)=>(r.asof||r.closed)<=t?sum+r.profit:sum,state.capital);
 const funds=()=>portfolio(state.orders,balanceAt(ctrl.time),state.leverage,quote).free;
 function selectOrder(o){
  if(loading)return;
  ctrl.pause();state.selectedId=o.id;adding=false;say('');save();render();redraw()
 }
 $('pBack').onclick=()=>{adding=false;say('');render()};
 function addOrder(){
  ctrl.pause();adding=true;say('');
  for(const id of ['pSL','pTP','pTrigger'])$(id).value='';
  $('pKind').value='market';$('pQty').value='0.01';
  render();$('pQty').focus();$('pQty').select()
 }
 const size=h=>{
  state.height=clamp(h,134,Math.max(134,innerHeight-410));
  document.body.style.setProperty('--paperHeight',state.height+'px')
 };
 size(state.height||Math.round(innerHeight*.245));
 const grip=$('paperGrip');
 grip.onpointerdown=e=>{
  if(e.button!==0)return;
  dock.classList.remove('folded');
  const h=state.height,y=e.clientY;
  grip.setPointerCapture(e.pointerId);
  grip.onpointermove=ev=>size(h+y-ev.clientY);
  grip.onlostpointercapture=()=>{grip.onpointermove=null;save()}
 };
 grip.onkeydown=e=>{if(['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();size(state.height+(e.key==='ArrowUp'?15:-15));save()}};
 addEventListener('resize',()=>size(state.height));
 grip.ondblclick=$('pFold').onclick=()=>{dock.classList.toggle('folded')};
 function theme(){
  dock.classList.toggle('night',!!state.dark);
  $('pTheme').textContent=state.dark?'浅色':'深色'
 }
 theme();$('pTheme').onclick=()=>{state.dark=!state.dark;theme();save()};
 function switchTab(name){
  tab=name;dock.classList.remove('folded');
  for(const b of dock.querySelectorAll('[data-tab]'))b.classList.toggle('current',b.dataset.tab===tab);
  dock.querySelector('.pAction').hidden=tab!=='trade';
  $('pTable').hidden=!['trade','history'].includes(tab);
  $('pNotes').hidden=tab!=='notes';$('pReport').hidden=tab!=='stats';
  render()
 }
 dock.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>switchTab(b.dataset.tab));
 let configured=false;
 state.previous??=[];
 function archiveRound(){
  const {capital,leverage,contract,records,trace,drawdowns,stopOut}=state;
  if(records.length)state.previous.push({capital,leverage,contract,records,trace,drawdowns,stopOut});
  state.records=[];state.trace=[];state.drawdowns=[];$('pRound').replaceChildren()
 }
 function chooseAccount(startAt=0){
  ctrl.pause();
  const starting=!!startAt,locked=!!state.orders.length,canResume=starting&&state.records.length>0;
  dialog(starting?'开始模拟交易':'模拟账户 · XAUUSD',`
   <form id="accountForm">
    <div class="accountCaption">XAUUSD　·　${dt(startAt||ctrl.time).slice(0,19)} 北京时间</div>
    <fieldset ${locked?'disabled':''}>
     <label for="initialCash">初始金额</label>
     <div class="accountNumber"><input id="initialCash" type="number" min="0.01" max="100000000" step=".01" required><span>USD</span></div>
     <label for="leverage">杠杆倍数</label>
     <div class="accountNumber"><span>1 :</span><input id="leverage" type="number" min="1" max="5000" step="1" required></div>
     <div class="accountPresets">${[10,20,50,100,200,500].map(n=>'<button type="button" data-ratio="'+n+'">'+n+'×</button>').join('')}</div>
     <label for="stopOut">强平维持率（%，0 关闭）</label>
     <div class="accountNumber"><input id="stopOut" type="number" min="0" max="99" step="1" required><span>%</span></div>
     <label for="contract">每手合约规格</label>
     <div class="accountNumber"><input id="contract" type="number" min="1" max="10000" required><span>盎司</span></div>
    </fieldset>
    <p>${canResume?'开始新模拟会单独保存上轮历史和统计。沿用上次账户会保留原参数及盈亏。':'预付款按开仓金额和杠杆估算。强平时先平浮亏最大的订单。不计手续费和隔夜费。'}</p>
    <div class="accountActions">
     <button type="button" id="cancelAccount">取消</button>
     ${canResume?'<button type="button" id="reuseAccount">沿用上次账户</button>':''}
     <button type="submit" class="on" id="applyAccount" ${locked?'disabled':''}>${locked?'请先平仓或撤单':canResume?'开始新模拟':starting?'开始模拟':'应用到模拟账户'}</button>
    </div>
   </form>`);
  const cash=$('initialCash'),leverage=$('leverage'),contract=$('contract');
  $('stopOut').value=state.stopOut;cash.value=state.capital;leverage.value=state.leverage;contract.value=state.contract;
  const presets=$('accountForm').querySelectorAll('[data-ratio]');
  leverage.oninput=()=>presets.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.ratio===leverage.value)));
  for(const b of presets)b.onclick=()=>{leverage.value=b.dataset.ratio;leverage.oninput()};
  leverage.oninput();
  if(!locked){cash.focus();cash.select()}
  $('cancelAccount').onclick=()=>$('modal').close();
  async function enter(){
   $('modal').close();
   if(!ctrl.time)await ctrl.go(startAt);
   if(!ctrl.time)return;
   configured=true;show(true);switchTab('trade')
  }
  if(canResume)$('reuseAccount').onclick=enter;
  $('accountForm').onsubmit=e=>{
   e.preventDefault();if(state.orders.length)return;
   if(canResume){
    archiveRound();
    $('pForm').reset()
   }
   state.stopOut=+$('stopOut').value;
   state.capital=cash.valueAsNumber;state.leverage=leverage.valueAsNumber;state.contract=contract.valueAsNumber;
   $('pRound').replaceChildren();
   save();
   if(starting)enter();
   else{$('modal').close();render()}
  }
 }
 $('pConfig').onclick=()=>chooseAccount();
 $('setupFromNote').onclick=()=>chooseAccount(ctrl.time);
 $('pRound').onchange=render;
 async function toggle(startAt){
  if(!dock.hidden){show(false);return}
  if(!configured&&!state.orders.length){chooseAccount(startAt);return}
  if(!ctrl.time)await ctrl.go(last());
  if(ctrl.time){configured=true;show(true);switchTab('trade')}
 }
 function selectedAccount(){
  const pick=$('pRound');
  pick.hidden=ctrl.blind||!state.previous.length||!['history','stats'].includes(tab);
  if(pick.hidden)return state;
  if(!pick.options.length){
   pick.add(new Option('本轮','current'));
   state.previous.forEach((r,i)=>pick.add(new Option('第 '+(i+1)+' 轮 · '+fmt(r.capital)+' USD · 1:'+r.leverage,i)))
  }
  return state.previous[pick.value]||state
 }
 function quantity(r){return fmt(r.qty/(r.contract||100))}
 function pnlClass(v){return v>0?'pGain':v<0?'pLoss':''}
 function table(rows,stats,account){
  const hist=tab==='history',balance=account.capital+stats.net;
  const q=fresh()?quote:null,active=selected();
  const {margin,pnl,equity,free}=portfolio(state.orders,balance,state.leverage,q);
  const columns=hist?
   ['开仓时间','交易品种','订单号','类型','交易量','开仓价','止损','止盈','平仓时间','平仓价','盈利','变更','复盘']:
   ['交易品种','订单号','时间','类型','交易量','价位','止损','止盈','当前价','盈利','变更'];
  const keys=hist?['opened','','id','dir','qty','entry','sl','tp','closed','price','profit','percent','']:[];
  const t=$('pTable'),head=t.tHead,body=t.tBodies[0],foot=t.tFoot;
  if(head.dataset.view!==[tab,sortBy,asc].join()){
   head.dataset.view=[tab,sortBy,asc].join();head.replaceChildren();
   const hr=head.insertRow();
   columns.forEach((name,i)=>{
    const th=document.createElement('th'),field=keys[i];hr.append(th);
    th.textContent=name+(field===sortBy?(asc?' ▲':' ▼'):'');
    if(field){th.className='sortable';th.onclick=()=>{asc=sortBy!==field||!asc;sortBy=field;render()}}
   })
  }
  body.replaceChildren();foot.replaceChildren();
  function cell(tr,txt,cls='',n=1){
   const el=tr.insertCell();el.textContent=txt;el.className=cls;el.colSpan=n;return el
  }
  function stamp(t){return dt(t).slice(0,t%1?23:19).replaceAll('-','.')}
  function line(r,price,profit){
   const tr=body.insertRow(),type=r.dir===1?'buy':'sell',time=stamp(r.opened||r.created);
   if(hist)cell(tr,time);
   else{
    tr.dataset.ticket=r.id;tr.tabIndex=0;tr.classList.toggle('pSelected',active===r);
    tr.title='选中此单，查看图表或修改保护价';
    tr.onclick=()=>selectOrder(r);
    tr.onkeydown=e=>{
     if(e.key!=='Enter'&&e.key!==' ')return;
     e.preventDefault();e.stopPropagation();selectOrder(r);
     body.querySelector('.pSelected')?.focus()
    }
   }
   cell(tr,'XAUUSD','pSymbol '+type);cell(tr,ticket(r));
   if(!hist)cell(tr,time);
   cell(tr,type+(r.entry?'':' '+r.kind));cell(tr,quantity(r));
   cell(tr,fmt(r.entry||r.trigger));cell(tr,r.sl?fmt(r.sl):'',r.reason==='止损'?'slHit':'');cell(tr,r.tp?fmt(r.tp):'',r.reason==='止盈'?'tpHit':'');
   if(hist)cell(tr,stamp(r.closed));
   cell(tr,fmt(price));cell(tr,fmt(profit),pnlClass(profit));
   cell(tr,profit==null?'—':fmt(profit/(r.entry*r.qty)*100)+'%',pnlClass(profit));
   if(hist){
    const links=cell(tr,'');
    if(!ctrl.blind){
     const locate=document.createElement('button');locate.textContent='定位';
     locate.onclick=()=>ctrl.locate(r);links.append(locate);
     tr.ondblclick=e=>{if(!e.target.closest('button'))ctrl.locate(r)}
    }
    links.title=(r.tag||'')+' '+r.reason;
    if(r.best!=null)links.title+=' · 该部分最大浮盈 $'+fmt(r.best*r.qty)+' / 最大浮亏 $'+fmt(r.worst*r.qty);
    for(const [id,name] of [[r.openShot,'开仓图'],[r.shot,'平仓图']])if(id){
     const b=document.createElement('button');b.textContent=name;b.onclick=()=>shot(id,name);links.append(b)
    }
   }
  }
  if(hist){
   const tr=body.insertRow();cell(tr,'初始入金');cell(tr,'');cell(tr,'');cell(tr,'balance');cell(tr,'Deposit','pDeposit',6);cell(tr,fmt(account.capital));cell(tr,'','',2);
   const value=r=>sortBy==='percent'?r.profit/(r.entry*r.qty):r[sortBy];
   for(const r of [...rows].sort((a,b)=>(value(a)-value(b))*(asc?1:-1)))line(r,r.price,r.profit)
  }else for(const o of state.orders){
   const {price,profit}=markOrder(o,q);
   line(o,price,profit)
  }
  const sum=foot.insertRow();
  const info=hist?'盈利 '+fmt(stats.net)+'　入金 '+fmt(account.capital)+'　结余 '+fmt(balance)+' USD　已平 '+rows.length+' 笔':
   '结余 '+fmt(balance)+' USD　杠杆 1:'+state.leverage+'　净值 '+fmt(equity)+'　预付款 '+fmt(margin)+'　可用预付款 '+fmt(free)+'　预付款维持率 '+(margin&&equity!=null?fmt(equity/margin*100)+'%':'—');
  cell(sum,info,'pBalance',columns.indexOf('盈利'));
  if(!hist&&state.orders.length>1){
   const parts=[];
   for(const d of [1,-1]){
    const {qty,average}=sideTotals(state.orders,d);
    if(qty)parts.push((d===1?'多 ':'空 ')+fmt(qty/state.contract)+' 手 · 均价 '+fmt(average))
   }
   if(parts.length){
    const totals=foot.insertRow();
    cell(totals,parts.join('　　 '),'pTotals',columns.length)
   }
  }
  cell(sum,fmt(hist?stats.net:pnl));cell(sum,'','',hist?2:1)
 }
 async function shot(id,name){
  ctrl.pause();
  const blob=await practiceImage(id).catch(()=>null);
  if(!blob){say('没有可读截图');return}
  dialog(name,'<img id="shotPreview">');$('modal').classList.add('wideShot');
  const url=URL.createObjectURL(blob);$('shotPreview').src=url;
  $('modal').addEventListener('close',()=>{URL.revokeObjectURL(url);$('modal').classList.remove('wideShot')},{once:true})
 }
 const say=s=>$('pMsg').textContent=s;
 const redraw=()=>{if(window.refreshPanes)window.refreshPanes();else draw()};
 const last=()=>state.time||0;
 function save(){
  if(ctrl.preparing)return;
  if(ctrl.time)state.time=ctrl.time;
  if(ctrl.time&&fresh()&&(state.orders.length||state.records.length)){
   const cash=balanceAt(ctrl.time),{equity}=portfolio(state.orders,cash,state.leverage,quote);
   const dd=currentDD(ctrl.time);observeEquity(dd,equity);storeDD(ctrl.time,dd);
   const last=state.trace.at(-1);
   if(!last||last[1]!==cash||last[2]!==equity)state.trace.push([ctrl.time,cash,equity]);
   if(state.trace.length>12000)state.trace=state.trace.filter((p,i,a)=>i%2===0||p[1]!==a[i-1][1])
  }
  try{localStorage.setItem(key,JSON.stringify(state))}
  catch{say('本机存储空间不足，请导出记录');ctrl.pause()}
 }
 function capture(id){
  const frame=list().find(w=>w.box?.classList.contains('focused'))||list()[0];
  const canvas=(frame?.frame?.contentDocument||document).getElementById('price');
  if(canvas?.width)practiceImage(id,canvas).catch(()=>say('交易已记录，截图保存失败'))
 }
 const fresh=()=>quote&&at===ctrl.time&&ctrl.time-quote[0]/1000<=10&&!loading;
 async function refresh(){
  const t=ctrl.time,id=++rev;
  if(!t)return;
  loading=true;render();
  try{
   const r=await get('replay-tape?start='+t+'&end='+t);
   if(id===rev){quote=r.prev;at=t}
  }catch{if(id===rev)quote=null}
  finally{if(id===rev){loading=false;render()}}
 }
 function show(on=dock.hidden){
  dock.hidden=!on;document.body.classList.toggle('paperOpen',on);
  $('practice').classList.toggle('on',on);
  if(on){dock.classList.remove('folded');ctrl.pause();refresh()}
 }
 function removeOrder(o){
  state.orders=state.orders.filter(r=>r.id!==o.id);
  state.selectedId=selected()?.id??null
 }
 function record(r){
  r.shot=crypto.randomUUID();
  state.records.push(r)
 }
 async function advance(t,valid){
  const old=ctrl.time,active=state.orders.length>0;
  if(!t){
   if(active){notify('请先平仓或撤单');return false}
   configured=false;adding=false;if(old)save();rev++;loading=false;stamped=0;return true
  }
  if(active&&(!old&&t!==state.time||old&&(t<old||t-old>86400))){
   notify(old?'持仓或挂单时不能倒退或跨越一天以上':'有未结束的模拟单，请点「继续上次」');return false
  }
  if(active)configured=true;
  if(t===old)return true;
  if(!active&&dock.hidden){rev++;at=0;loading=false;return true}
  const id=++rev;
  loading=true;
  try{
   let from=active&&old?old:t;
   const cash=balanceAt(old),future=state.records.some(r=>(r.asof||r.closed)>old);
   const book={orders:structuredClone(state.orders),leverage:state.leverage,balanceAt:future?balanceAt:()=>cash,
    drawdown:currentDD(old),stopOut:state.stopOut,
    opened:new Set(),closed:[],rejected:[],realized:0};
   let q=null,gap=false;
   tape:for(;;){
    const r=await get('replay-tape?start='+from+'&end='+t);
    if(!valid()||id!==rev)return false;
    q=r.prev;
    for(const row of r.rows){
     if(!q||row[0]-q[0]>60000)gap=true;
     q=row;
     if(book.orders.length)matchTick(book,row);
     if(book.opened.size||book.closed.length||book.rejected.length){
      t=quoteTime(row);break tape
     }
    }
    if(!r.more)break;
    from=quoteTime(q)
   }
   quote=q;at=t;say('');
   if(active){
    state.orders=book.orders;
    storeDD(t,book.drawdown);
    state.selectedId=selected()?.id??null;
    for(const o of [...state.orders,...book.closed])if(book.opened.has(o.id))o.openShot=crypto.randomUUID();
    for(const fill of book.closed){fill.asof=t;record(fill)}
    if(book.opened.size||book.closed.length||book.rejected.length){
     ctrl.pause();
     const events=[...Array.from(book.opened,id=>'挂单 #'+id+' 成交'),...book.closed.map(o=>'#'+o.id+' '+o.reason)];
     if(events.length)notify(events.join(' · '))
    }
    if(gap||!q||t-q[0]/1000>60)say('区间有报价空档，仅按已记录报价撮合');
    if(book.rejected.length){
     state.notes.push(...book.rejected);
     const msg=book.rejected.at(-1).note;
     say(msg);notify(msg)
    }
   }
   return t
  }catch{notify('读取历史报价失败，已暂停');return false}
  finally{if(id===rev)loading=false}
 }
 function batch(dir){
  if(loading)return;
  ctrl.pause();
  const cancel=dir===null;
  if(!cancel&&!fresh()){say('没有可用报价');return}
  const targets=state.orders.filter(o=>cancel?o.entry==null:o.entry!=null&&(!dir||dir===o.dir));
  if(!targets.length)return;
  const shot=cancel?null:crypto.randomUUID();
  for(const o of targets){
   if(!cancel){
    const r=simulate(o,quote,o.qty);
    r.closed=r.asof=ctrl.time;r.shot=shot;r.saved=true;
    state.records.push(r)
   }
   removeOrder(o)
  }
  if(shot)capture(shot);
  say('');save();redraw();render()
 }
 $('closeBuy').onclick=()=>batch(1);
 $('closeSell').onclick=()=>batch(-1);
 $('closeAll').onclick=()=>batch(0);
 $('cancelAll').onclick=()=>batch(null);
 let stamped=0;
 function render(){
  if(ctrl.time&&ctrl.time!==stamped&&!loading){
   stamped=ctrl.time;
   for(const item of [...state.orders,...state.records.filter(r=>r.asof===ctrl.time&&!r.saved)]){
    if(!item)continue;
    if(item.openShot&&!item.openSaved){capture(item.openShot);item.openSaved=true}
    if(item.shot&&!item.saved){capture(item.shot);item.saved=true}
   }
   save();if(state.orders.length)redraw()
  }
  if(dock.hidden)return;
  const o=selected();
  $('pQuote').textContent=loading?'读取逐笔…':fresh()?'Bid '+px(quote[1])+'   Ask '+px(quote[2]):'10 秒内无报价 · 暂停手动成交';
  if(!o)adding=false;
  $('pForm').hidden=!!o&&!adding||!configured;
  $('pBack').hidden=!adding;
  $('pBatch').hidden=adding||state.orders.length<2;
  $('shadeControl').hidden=adding||!o;
  const liveOrders=state.orders.filter(r=>r.entry!=null);
  $('closeBuy').disabled=!fresh()||!liveOrders.some(r=>r.dir===1);
  $('closeSell').disabled=!fresh()||!liveOrders.some(r=>r.dir===-1);
  $('closeAll').disabled=!fresh()||!liveOrders.length;
  $('cancelAll').disabled=loading||liveOrders.length===state.orders.length;
  $('setupFromNote').hidden=configured;
  $('pLong').disabled=$('pShort').disabled=!fresh();
  $('pOpen').replaceChildren();
  if(o&&!adding){
   const live=o.entry!=null;
   $('pOpen').innerHTML='<button id="pAdd">＋ 加仓</button><b>XAUUSD · '+(live?'持仓':'挂单')+' #'+ticket(o)+'</b>'+
   '<label>止损 <input type="number" step=".01" id="changeSL"></label> <label>止盈 <input type="number" step=".01" id="changeTP"></label> <button id="modify">更新保护价</button>'+
   (live?'<label>平仓手数 <input type="number" id="exitQty" step=".01" min=".01"></label><button id="exitTrade">按量平仓</button>':'<button id="cancelTrade">撤销挂单</button>');
   $('pAdd').onclick=addOrder;
   if(live){
    const be=document.createElement('button'),manage=document.createElement('button');
    be.id='pBE';be.textContent='保本';be.disabled=!fresh();
    be.title='止损移到开仓价，计入平仓滑点';
    be.onclick=()=>{
     const sl=+(o.entry+o.dir*o.slip).toFixed(2);
     if(o.sl&&o.dir*(o.sl-sl)>=0){say('当前止损已达到保本或更好');return}
     protect('sl',sl,o.id)
    };
    manage.id='pManage';manage.textContent='跟踪 / 分批'+(o.trail||o.targets?.length?' ●':'');
    manage.disabled=!fresh();manage.onclick=()=>manageTrade(o);
    $('pOpen').append(be,manage)
   }
   if(fresh()){
    const capacity=document.createElement('span');
    capacity.textContent=capacityText();capacity.className='pCapacity';
    $('pOpen').append(capacity)
   }
   if(o.sl||o.tp){
    const outcomes=document.createElement('span'),base=o.entry??o.trigger+o.dir*o.slip;
    const pnl=p=>o.dir*(p-base-o.dir*o.slip)*o.qty;
    const info=[];
    if(o.sl)info.push('止损 $'+fmt(pnl(o.sl)));
    if(o.tp)info.push('止盈 $'+fmt(pnl(o.tp)));
    if(o.tp&&o.sl&&pnl(o.sl)<0)info.push(fmt(pnl(o.tp)/-pnl(o.sl))+'R');
    outcomes.textContent=info.join('　');outcomes.className='pCapacity';
    outcomes.title='按保护价和当前手数估算，含滑点，不含跳空';
    $('pOpen').append(outcomes)
   }
   if(live&&!fresh()&&!loading){
    const abandon=document.createElement('button');abandon.textContent='作废未平仓练习';
    abandon.onclick=()=>{
     if(loading||selected()!==o||!confirm('作废模拟持仓 #'+ticket(o)+'？本次不计算盈亏。'))return;
     state.notes.push({closed:ctrl.time,note:'报价缺失，作废持仓 #'+ticket(o)});removeOrder(o);save();redraw();render()
    };
    $('pOpen').append(abandon)
   }
   $('changeSL').value=o.sl||'';$('changeTP').value=o.tp||'';
   $('modify').onclick=()=>protect(null,0,o.id);
   if(live){
    $('exitQty').value=+(o.qty/(o.contract||100)).toFixed(4);
    $('exitTrade').disabled=!fresh();
    $('exitTrade').onclick=()=>{
     const n=+($('exitQty').value*(o.contract||100)).toFixed(4);
     if(selected()!==o||!fresh()||n<=0||n>o.qty||!$('exitQty').checkValidity()){say('请核对平仓数量与报价');return}
     ctrl.pause();const result=simulate(o,quote,n);result.closed=result.asof=ctrl.time;record(result);capture(result.shot);result.saved=true;
     if(!o.qty)removeOrder(o);
     save();redraw();render()
    }
   }else $('cancelTrade').onclick=()=>{if(!loading&&selected()===o){removeOrder(o);save();redraw();render()}}
  }
  const account=selectedAccount();
  const rows=account.records.filter(r=>(r.asof||r.closed)<=ctrl.time),s=report(rows);
  if(tab==='trade'||tab==='history')table(rows,s,account);
  if(tab==='stats'){
   const out=$('pReport'),trades=closedTrades(rows,account.orders||[]),stat=report(trades);
   const metric=v=>v==null?'—':fmt(v);
   const win=items=>items.length?fmt(report(items).n/items.length*100,1)+'%':'—';
   out.replaceChildren(equityPlot(account,rows,ctrl.time));
   const detail=document.createElement('div');
   detail.className='pStats';out.append(detail);
   const add=value=>{const el=document.createElement('div');el.textContent=value;detail.append(el)};
   add('已实现 $'+fmt(s.net)+'　结余回撤 $'+fmt(s.dd)+'　平仓明细 '+rows.length+' 笔');
   add('已结清 '+trades.length+' 单　胜率 '+win(trades)+'　最长连亏 '+stat.worst);
   const rs=trades.filter(r=>r.initialSL).map(r=>r.profit/(r.qty*(Math.abs(r.entry-r.initialSL)+r.slip))).filter(Number.isFinite);
   add('均盈 / 均亏 '+metric(stat.ratio)+'　期望 $'+metric(stat.avg)+'　平均 R '+(rs.length?fmt(rs.reduce((a,b)=>a+b,0)/rs.length):'—'));
   const group=(name,items)=>{
    if(items.length)add(name+'　'+items.length+' 单　胜率 '+win(items)+'　净额 $'+fmt(report(items).net))
   };
   for(const d of [1,-1])group(d===1?'多单':'空单',trades.filter(r=>r.dir===d));
   const tags=new Map();
   for(const r of trades){const tag=r.tag||'未分类';if(!tags.has(tag))tags.set(tag,[]);tags.get(tag).push(r)}
   for(const [name,items] of tags)group(name,items);
   for(const start of [0,8,16])group('北京 '+start+'–'+(start+8)+' 时',trades.filter(r=>Math.floor(((r.opened+28800)%86400)/28800)===start/8));
   add('胜率按结清订单统计，R 仅计带初始止损的订单。')
  }
  if(tab==='notes'){
   $('pRecords').replaceChildren();
   for(const r of state.notes.slice(ctrl.blind?state.noteStart:0).filter(n=>n.closed<=ctrl.time).sort((a,b)=>b.closed-a.closed)){
    const el=document.createElement('article');
    el.textContent=dt(r.closed).slice(0,19)+'　'+r.note;
    $('pRecords').append(el)
   }
  }
  risk()
 }
 function manageTrade(o){
  ctrl.pause();
  const qty=o.qty/(o.contract||100);
  dialog('保护设置 · #'+ticket(o),'<form id="tradePlan"><label>移动止损距离（美元 / 盎司，0 关闭） <input id="trail" type="number" min="0" step=".01" required></label>'+
   '<p>分批止盈 · 当前 '+fmt(qty)+' 手，按由近到远填写。比例按剩余仓位计算，累计向下取整到 0.01 手。</p>'+
   [0,1,2].map(i=>'<div class="line">TP'+(i+1)+' <input type="number" min=".01" step=".01" placeholder="价格" id="stage'+i+'"><input type="number" min=".01" max="100" step=".01" placeholder="比例 %" id="pct'+i+'"> %</div>').join('')+
   '<p>未分配仓位沿用原止盈。清空对应行即可取消。</p><div id="planError"></div><button class="on" id="applyPlan">应用</button></form>');
  $('trail').value=o.trail||0;
  let cumulative=0,previous=0;
  for(const [i,t] of (o.targets||[]).entries()){
   cumulative+=t.qty;
   const pct=Math.ceil(cumulative/o.qty*10000-1e-7)/100;
   $('stage'+i).value=t.price;$('pct'+i).value=+(pct-previous).toFixed(2);previous=pct
  }
  $('tradePlan').onsubmit=e=>{
   e.preventDefault();
   if(o!==selected()||!fresh()){$('modal').close();return}
   const exit=quote[o.dir===1?1:2];
   const targets=stageTargets(o,[0,1,2].map(i=>[+$('stage'+i).value,+$('pct'+i).value]),exit);
   if(!targets){$('planError').textContent='请核对顺序、止盈方向和比例。每档至少 0.01 手，须在最终止盈之前。';return}
   o.targets=targets;o.trail=+$('trail').value;
   const sl=+(exit-o.trail*o.dir).toFixed(2);
   if(o.trail&&sl>0&&(!o.sl||o.dir*(sl-o.sl)>0))o.sl=sl;
   $('modal').close();save();render();redraw()
  }
 }
 function protect(field,price,id){
  const o=selected();
  if(!o||loading||id!=null&&o.id!==id)return;
  if(field==='trigger'){
   if(o.entry!=null||!fresh()||price<=0||!validProtection(o.dir,price,o.sl,o.tp)||
    (o.kind==='limit'?1:-1)*o.dir*(price-quote[o.dir===1?2:1])>=0){
    notify('挂单价越过现价或与保护价冲突');return
   }
   o.trigger=price;save();render();redraw();return
  }
  const sl=field?(field==='sl'?price:o.sl):+$('changeSL').value,tp=field?(field==='tp'?price:o.tp):+$('changeTP').value;
  if(o.entry&&!fresh()||!validProtection(o.dir,o.entry?(o.dir===1?quote[1]:quote[2]):o.trigger,sl,tp)){
   notify('报价不可用或保护价方向不符');return
  }
  if(tp&&o.targets?.some(t=>o.dir*(tp-t.price)<=0)){notify('最终止盈须在分批止盈之后');return}
  if(o.entry==null)o.initialSL=sl;
  Object.assign(o,{sl,tp});save();render();redraw()
 }
 function capacityText(){
  const free=funds(),slip=+$('pSlip').value;
  const lots=d=>maxLots(d,free,state.contract,state.leverage,quote,slip);
  const buy=lots(1),sell=lots(-1);
  return buy===sell?'市价可开 '+fmt(buy)+' 手':'可买 '+fmt(buy)+' / 可卖 '+fmt(sell)+' 手'
 }
 function risk(){
  const market=$('pKind').value==='market';
  $('pTrigger').disabled=market;$('pTrigger').required=!market;
  const sl=+$('pSL').value,tp=+$('pTP').value;
  const dir=sl?(sl<(market?quote?.[1]:+$('pTrigger').value)?1:-1):1;
  const p=market?quote?.[dir===1?2:1]:+$('pTrigger').value;
  const cost=+$('pSlip').value*2;
  if($('pForm').hidden)return;
  const mode=$('riskMode').value,auto=mode!=='manual',input=$('budget');
  input.hidden=!auto;input.required=auto;input.max=mode==='pct'?100:'';
  $('pQty').readOnly=auto;
  $('pQty').title=auto?'按止损和风险预算计算，跳空可能超过预算':'1 手 = '+state.contract+' 盎司';
  if(auto){
   const equity=portfolio(state.orders,balanceAt(ctrl.time),state.leverage,quote).equity;
   const budget=+input.value*(mode==='pct'?equity/100:1);
   let lots=riskLots(budget,p,sl,cost/2,state.contract);
   if(market&&fresh())lots=Math.min(lots,maxLots(dir,funds(),state.contract,state.leverage,quote,cost/2));
   $('pQty').value=lots>0&&Number.isFinite(lots)?lots.toFixed(2):'';
   if(!$('pQty').value){$('pRisk').textContent=!sl?'请先输入止损价':'请检查预算、价格及可用预付款';return}
  }
  const capacity=market?(fresh()?capacityText():''):'挂单触发时校验预付款';
  $('pRisk').textContent=capacity+(sl&&p?'　计划风险 $'+fmt((Math.abs(p-sl)+cost)*+$('pQty').value*state.contract)+(tp?'　收益 / 风险 '+fmt((dir*(tp-p)-cost)/(Math.abs(p-sl)+cost)):''):'');

 }
 $('pForm').oninput=()=>{say('');risk()};
 $('riskMode').onchange=()=>{
  if($('riskMode').value==='manual'&&!$('pQty').value)$('pQty').value='0.01';
  risk()
 };
 $('pForm').onsubmit=e=>{
  e.preventDefault();ctrl.pause();
  if(!configured){chooseAccount(ctrl.time);return}
  if(!fresh()||state.orders.length&&!adding||!e.submitter)return;
  risk();
  if(+$('pQty').value<.01){say('请检查止损和风险预算，至少需要 0.01 手');return}
  const dir=+e.submitter.value,kind=$('pKind').value,trigger=+$('pTrigger').value;
  const ref=quote[dir===1?2:1];
  if(kind==='limit'&&dir*(trigger-ref)>=0||kind==='stop'&&dir*(trigger-ref)<=0){say('限价单须优于现价，突破单须越过现价');return}
  const o={dir,kind,trigger,contract:state.contract,qty:+($('pQty').value*state.contract).toFixed(4),slip:+$('pSlip').value,sl:+$('pSL').value,tp:+$('pTP').value,tag:$('pTag').value,created:ctrl.time};
  if(!validProtection(dir,kind==='market'?quote[dir===1?1:2]:trigger,o.sl,o.tp)){say('请检查止损、止盈方向');return}
  if(o.slip>=ref){say('滑点需小于报价');return}
  if(kind==='market'){
   const free=funds(),required=fundsPerOunce(dir,entryPrice(o,quote),state.leverage,quote)*o.qty;
   if(required>free+1e-8){
    say('可用预付款不足，需 $'+fmt(required)+'，可用 $'+fmt(free));return
   }
   simulate(o,quote);o.opened=ctrl.time;o.openShot=crypto.randomUUID();capture(o.openShot);o.openSaved=true
  }
  o.initialSL=o.sl;
  o.id=++state.serial;state.orders.push(o);selectOrder(o);
  const scroll=dock.querySelector('.pScroll');scroll.scrollTop=scroll.scrollHeight
 };
 $('pSave').onclick=()=>{
  const note=$('pNote').value.trim();
  if(note){state.notes.push({note,closed:ctrl.time});$('pNote').value='';save();render()}
 };
 $('pExport').onclick=()=>{
  const link=document.createElement('a');
  link.download='XAUUSD-复盘.json';link.href=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}));link.click();setTimeout(()=>URL.revokeObjectURL(link.href),500)
 };
 $('paperClose').onclick=()=>show(false);
 dock.addEventListener('focusin',()=>ctrl.pause());
 function draft(price,dir){
  ctrl.pause();
  if(!configured||!fresh()){notify('请先打开模拟账户并等待有效报价');return}
  const ref=quote[dir===1?2:1];
  if(price===ref||price<=0){notify('请选择不同于现价的挂单价');return}
  if(dock.hidden){dock.hidden=false;document.body.classList.add('paperOpen');$('practice').classList.add('on')}
  switchTab('trade');addOrder();
  $('pKind').value=dir*(price-ref)<0?'limit':'stop';
  $('pTrigger').value=price;risk();
  const side=dir===1?'买入':'卖出';
  say('待确认 · '+side+'挂单');
  $(dir===1?'pLong':'pShort').focus()
 }
 function restart(){
  archiveRound();adding=false;configured=true;
  state.challenge=ctrl.challenge;state.noteStart=state.notes.length;
  stamped=0;say('');
  $('pForm').reset();$('pRound').replaceChildren()
 }
 function training(){
  show(true);switchTab('trade');save()
 }
 function reviewTrades(){
  if(!ctrl.time)return [];
  const records=state.records.filter(r=>(r.asof||r.closed)<=ctrl.time);
  return closedTrades(records,state.orders).filter(r=>!state.records.some(q=>q.id===r.id&&(q.asof||q.closed)>ctrl.time))
 }
 return {reviewTrades,restart,training,advance,save,last,show,toggle,render,protect,draft,get ready(){return configured&&fresh()},get shade(){return state.shade},get order(){return selected()},get orders(){return state.orders},
  note(t,p){show(true);switchTab('notes');$('pNote').value=dt(t).slice(5,16)+' '+px(p)+'　';$('pNote').focus()}}
}
