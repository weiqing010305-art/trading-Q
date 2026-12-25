'use strict';
// The chart frame owns one instrument for its lifetime. Never mix a market
// sample with the broker's quote archive or infer trade direction from OHLC.
function marketFlowZoom(){
 return {first:null,count:Math.max(2,Math.floor(($('price').clientWidth||innerWidth)/122)),seconds:S.depthSeconds}
}
function prepareMarketFlow(saved){
 const trades=['okx','swap'].includes(S.instrument.source);
 const state=S.marketFlow??={tape:new Map(),seenDepth:0,pages:0};
 S.flowKind=trades?'trades':'volume';
 if(!saved){
  S.depthSeconds=trades?5:900;
  S.priceStep=0;S.flowZoom=marketFlowZoom();
  S.deltaProfile=trades;S.summary=trades;S.dom=!trades&&S.instrument.source==='cn';
  S.bubbles=false
  if(trades&&!S.imbalance)S.imbalance=3
 }
 if(!trades){
  if(S.depthSeconds<60)S.depthSeconds=900;
  S.deltaProfile=S.cvdLines=S.bubbles=S.summary=false;
  S.imbalance=0;
  if(S.panels&&S.panels.depth!=='none')S.panels.depth='ticks'
 }
 if(state.started)queueMicrotask(()=>refreshFlowModel(state));
 if(!state.started){
  state.started=true;
  if(trades){pollTrades(state);extendTrades(state)}
  else pollVolume(state);
  if(trades||S.instrument.source==='cn')pollLevels(state)
 }
}
function marketVisible(){
 return S.page==='flow'&&!S.review&&!S.barReplay&&!S.sheet&&!document.hidden&&
  !window.frameElement?.closest('[hidden],.blockedFrame')
}
function flowQuery(api,extra={}){
 const {source,symbol}=S.instrument;
 return get(api+'?'+new URLSearchParams({feed:source,symbol,...extra}))
}
function refreshFlowModel(state){
 if(!marketVisible()||S.drag)return;
 const last=S.moves.at(-1)?.[0];
 if(last!=null)S.last=state.forming===last?Math.min(Math.floor(Date.now()/1000),last+59):Math.floor(last)+(S.flowKind==='volume'?59:0);
 if(S.flowKind==='trades'&&S.depth.length)S.last=Math.max(S.last||0,S.depth.at(-1)[0]);
 draw()
}
function mergeTrades(state,data){
 if(data.feed!==S.instrument.source||data.symbol!==S.instrument.symbol)throw Error('成交标的不匹配');
 if(!data.rows.length)return false;
 const prior=state.oldest;
 for(const row of data.rows)state.tape.set(row[4],row);
 const sorted=Array.from(state.tape.values()).sort((a,b)=>a[0]-b[0]||a[4].length-b[4].length||a[4].localeCompare(b[4]));
 for(const row of sorted.splice(0,Math.max(0,sorted.length-30000)))state.tape.delete(row[4]);
 state.oldest=sorted[0][4];
 S.moves=sorted.map(([ms,p,d,v])=>[ms/1000,p,d,v]);
 refreshFlowModel(state);
 return prior!==state.oldest
}
async function pollTrades(state){
 let delay=950;
 try{
  if(marketVisible()){
   const data=await flowQuery('trades');
   state.error=false;
   if(!data.rows.length)throw Error('暂无逐笔');
   mergeTrades(state,data);if(data.stream)delay=400
  }
 }catch{state.error=true;refreshFlowModel(state);delay=4000}
 setTimeout(()=>pollTrades(state),delay)
}
async function extendTrades(state){
 let delay=900;
 try{
  const g=marketVisible()&&flowLayout($('price').clientWidth);
  if(g&&state.oldest&&state.pages<90&&state.tape.size<30000&&S.moves[0][0]>g.start){
   const data=await flowQuery('trades',{after:state.oldest});
   state.pages++;
   if(!mergeTrades(state,data))delay=12000
  }
 }catch{delay=7000}
 setTimeout(()=>extendTrades(state),delay)
}
async function pollLevels(state){
 let delay=S.flowKind==='trades'?1300:3000;
 if(marketVisible()){
  try{
   const book=await flowQuery('book',{include_tape:'false'});
   if(book.stream)delay=400;
   const t=book.time||Date.parse(book.stamp.replace(/^(....)(..)(..)(..)(..)(..)$/, '$1-$2-$3T$4:$5:$6+08:00'))/1000;
   const sides=[book.asks,book.bids].map(rows=>rows.map(([p,q])=>[+p,+q]).filter(([p,q])=>p>0&&q>0&&Number.isFinite(p+q)));
   if(t>state.seenDepth&&sides.every(s=>s.length)){
    state.seenDepth=t;S.depth=[...S.depth.slice(-1799),[t,sides]];
    refreshFlowModel(state)
   }
  }catch{ /* Keep only timestamped snapshots. Never extend an unobserved book. */ }
 }
 setTimeout(()=>pollLevels(state),delay)
}
async function pollVolume(state){
 let delay=1500;
 if(marketVisible()){
  try{
   const data=await instrumentBars('M1');
   const info=await flowQuery('live',{tf:'M1',exchange:S.instrument.exchange||''}).catch(()=>null);
   const forming=info?.forming?.[0]>data.rows.at(-1)[0]?info.forming:null;
   const rows=forming?[...data.rows,forming]:data.rows;
   state.forming=forming?.[0];
   S.moves=rows.filter(r=>r[5]>0).map(r=>[r[0],r[4],0,r[5]]);
   state.error=!!data.stale||!info;delay=forming?3000:12000
  }catch{state.error=true;delay=10000}
  refreshFlowModel(state)
 }
 setTimeout(()=>pollVolume(state),delay)
}
function exportMarketFlow(){
 if(!S.moves.length){notify('暂无可导出数据');return}
 const trades=S.flowKind==='trades';
 const csv=[trades?'time_utc8,price,side,size':'minute_utc8,close,volume',
  ...S.moves.filter(([t])=>trades||t!==S.marketFlow?.forming).map(([t,p,d,v])=>[dt(t).slice(0,23),p,...(trades?[d>0?'buy':'sell']:[]),v].join(','))];
 const link=document.createElement('a');
 link.href=URL.createObjectURL(new Blob([csv.join('\r\n')],{type:'text/csv'}));
 link.download=S.instrument.symbol+'_'+S.flowKind+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
function marketFlowCaption(g){
 const volume=S.flowKind==='volume',trades=S.flowKind==='trades';
 if(volume&&S.marketFlow?.forming)return 'M1 量价 · 含未收盘数据 · 非逐笔';
 if(volume)return g.foot?'M1 收盘价分布 · 非逐笔':'M1 收盘轨迹 · 非逐笔';
 if(trades)return g.foot?'成交足迹   主动卖 | 主动买':'成交走势与盘口';
 return g.foot?'报价足迹   ↓ 下调  |  上调 ↑':'市场深度   卖盘 / 买盘'
}
function marketFlowSub(ctx,g){
 const {text,box,line,H,W}=ctx;
 const volume=S.flowKind==='volume',cvd=S.panel==='cvd',qty=volume||S.panel==='ticks';
 const unit=volume?'源报告量':S.instrument.source==='swap'?'张':'基础币';
 const label=volume?'分钟量 · 按分钟末价归档':cvd?'成交 CVD · 本窗口起算':qty?'成交量':'成交 Δ · 主动买 − 主动卖';
 text(label,12,14,'#d2deec');
 if(W>420)text(unit+' · 仅已获取样本',W-12,14,'#ddbd79','right');
 $('subtip').hidden=true;
 if(!g)return;
 let sum=0;
 const values=g.bars.map(b=>!b.count?null:cvd?(sum+=b.delta):qty?b.count:b.delta);
 const peak=Math.max(1e-12,...values.map(Math.abs));
 const zero=qty?H-6:(H+18)/2,span=Math.max(1,qty?H-31:H/2-16);
 const y=v=>zero-span*v/peak;
 line(g.left,zero,g.axis,zero,'#59616d');
 text(flowNumber(peak),W-8,y(peak),INK,'right',11);
 values.forEach((v,i)=>{
  if(v==null)return;
  const x=g.x(i),w=Math.max(1,g.dx*.66);
  if(cvd){
   if(values[i-1]!=null)line(g.x(i-1),y(values[i-1]),x,y(v),GOLD,1.6);
   box(x-1.5,y(v)-1.5,3,3,GOLD)
  }else box(x-w/2,zero,w,y(v)-zero,qty?'#7991ac':v>=0?UP:DN)
 });
 const i=g.hover;
 if(i!=null){
  if(S.submouse){
   cross(ctx,S.submouse,g.x(i));tooltip('subtip',S.submouse,[tm(g.bars[i].time),label,values[i]==null?'无样本':flowNumber(values[i],true)+' '+unit])
  }else timeGuide(ctx,g.x(i))
 }
}
