'use strict';
// MT5 counts bid moves. Market frames carry taker size or neutral M1 volume.
function flowNumber(n,detail=false){
 if(n==null)return '—';
 if(!S.flowKind)return String(n);
 if(!n)return '0';
 if(detail)return String(+n.toPrecision(10));
 for(const [limit,suffix] of [[1e9,'B'],[1e6,'M'],[1e3,'k']]){
  if(Math.abs(n)>=limit)return +((n/limit).toPrecision(3))+suffix
 }
 return Math.abs(n)<.0001?n.toExponential(1):String(+n.toPrecision(3))
}
function flowBin(p,step){
 return S.flowKind?Math.floor(p*100/step+1e-7):Math.floor(Math.round(p*100)/step)
}
function periodLabel(n){
 return !n?'自动':n<60?n+'秒':n<3600?n/60+'m':n/3600+'h'
}
function flowControls(){
 const select=(id,label,options,format)=>'<label class="muted">'+label+' <select id="'+id+'" aria-label="'+label+'">'+
  options.map(n=>'<option value="'+n+'" '+(S[id]===n?'selected':'')+'>'+format(n)+'</option>').join('')+'</select></label>';
 const volume=S.flowKind==='volume';
 return btn('toggleFoot','查看足迹',false,'切换分价数字和走势图')+select('depthSeconds','每列',volume?[60,180,300,900,1800,3600]:[1,3,5,10,30,60,180,300,900,1800,3600],periodLabel)+
  (S.instrument&&['cn','okx','swap'].includes(S.instrument.source)?btn('marketBook','盘口明细'):'')+
  btn('followFoot','跟随最新',false,'跟随当前时间末列')+btn('dom','DOM',S.dom,'按最右侧实际快照查看报价阶梯')+
  btn('heat','热图',S.heat)+btn('changes','档位变化',S.changes,'对比相邻秒快照，仅代表显示量变化')+
  select('priceStep','每格',S.flowKind?[0,.0001,.01,.1,1,10,50,100,500,1000,5000]:[0,10,20,50,100],n=>n?S.flowKind?String(n/100):(n/100).toFixed(2):'自动')+
  select('imbalance','对角失衡',[0,2,3,5],n=>n?n*100+'%':'关闭')+btn('ranges','失衡延伸',S.ranges!==false,'连续三档失衡延伸至首次回测或断档')+btn('summary','柱底 Δ',S.summary,'按逐笔顺序显示柱内累计 Δ，只有汇总时显示极值线和色柱')+
  btn('pocLine','POC 延伸',S.pocLine)+btn('selectRange',S.fixedProfile?'清除选区':'区间分布',S.selectRange||S.fixedProfile,'点击后拖动框选统计时间')+'<small id="footStatus"></small>'
}
function flowRange(){
 const end=S.cursor||(S.last?S.last+1:Math.floor(S.now));
 return [(Math.ceil(end/S.depthSeconds)-S.footCount)*S.depthSeconds,end];
}
// Split on the first full candle in the rolling hour of raw quotes.
function historyRange(){
 const [from,end]=flowRange(),period=S.depthSeconds;
 const count=S.flowZoom?.count??S.footCount;
 const latest=from+(S.footCount-count)*period;
 const start=Math.min(S.flowZoom?.first??latest,latest);
 const stop=Math.min(start+count*period,Math.ceil((end-3600)/period)*period);
 return {start,stop,period,until:Math.min(end,start+count*period)}
}
function scheduleFootHistory(){
 if(S.instrument)return;
 clearTimeout(S.footTimer);
 loadFootHistory();
 S.footTimer=setTimeout(checkFootFill,180)
}
async function checkFootFill(){
 if(S.page!=='flow'||!S.last||S.fillBusy)return;
 const {start,until,period}=historyRange();
 const from=S.panel==='cvd'?cvdDay(start):start;
 const key=Math.floor(from/3600)+':'+Math.ceil(until/3600);
 S.fillBusy=true;
 try{
  const info=await get('tick-history?start='+from+'&end='+Math.ceil(until));
  if(S.page!=='flow'||S.depthSeconds!==period||historyRange().start!==start)return;
  const old=S.fill;
  S.fill={...info,key};
  if(info.ready&&(old?.pending||old?.key===key&&old.revision!==info.revision||!old&&info.revision&&!S.moves.length))S.fillChanged=true;
  if(!info.pending&&S.fillChanged){
   S.fillChanged=false;S.cvdCache=null;if(S.footHistory)S.footHistory.invalidate=true;
   await refreshDepth(true);
   if(S.review)reviewHost().refreshPartial?.()
  }else draw()
 }catch{S.fill={key,failed:1}}
 finally{S.fillBusy=false}
}
// Keep completed bars on screen while filling adjacent ranges. Each request
// belongs to one period and replay session, even if it finishes out of order.
async function loadFootHistory(){
 if(S.instrument)return;
 if(S.page!=='flow'||!S.last)return;
 const {start,period,until}=historyRange();
 const limit=Math.ceil((flowRange()[1]-3600)/period)*period;
 const stop=Math.min(limit,Math.ceil(until/period)*period);
 let cache=S.footHistory;
 if(cache?.period!==period){
  cache=S.footHistory={period,rows:new Map(),depth:new Map(),pending:new Set(),ready:false}
 }
 if(cache.invalidate){
  cache=S.footHistory={period,rows:new Map(),pending:new Set(),ready:false,prior:cache.rows,depth:cache.depth}
 }
 const n=S.flowZoom?.count??S.footCount;
 const pad=Math.min(n,Math.max(8,Math.floor(43200/period)));
 const left=Math.max(start-pad*period,Math.ceil(((S.now||until)-30*86400)/period)*period);
 const right=Math.min(limit,Math.ceil(until/period)*period+pad*period);
 cache.ready=true;
 let first=null,last=null;
 for(let t=left;t<right;t+=period){
  if(cache.rows.has(t))continue;
  if(t>=start&&t<stop)cache.ready=false;
  if(cache.pending.has(t))continue;
  if(first===null)first=t;
  if((t!==first&&t!==last)||t-first>=200*period)break;
  last=t+period
 }
 if(first===null||cache.pending.size||cache.retry>Date.now())return;
 for(let t=first;t<last;t+=period)cache.pending.add(t);
 try{
  const {bars,depth}=await get('footprint?depth=true&period='+period+'&stop='+last+'&count='+(last-first)/period);
  if(cache!==S.footHistory)return;
  for(let t=first;t<last;t+=period)cache.rows.set(t,null);
  for(const b of bars)cache.rows.set(b.time,b);
  for(let t=first;t<last;t+=period)cache.depth.delete(t);
  for(const frame of depth){
   const t=Math.floor(frame[0]/period)*period;
   if(!cache.depth.has(t))cache.depth.set(t,[]);
   cache.depth.get(t).push(frame)
  }
  cache.failed=false;
  if(cache.rows.size>600){
   for(const t of cache.rows.keys())if(t<left-50*period||t>right+50*period){cache.rows.delete(t);cache.depth.delete(t)}
  }
 }catch{
  cache.failed=true;cache.retry=Date.now()+10000
 }finally{
  cache.pending.clear();
  if(cache===S.footHistory&&S.page==='flow'){
   loadFootHistory();
   if(cache.ready)cache.prior=null;
   draw()
  }
 }
}
function flowBuckets(moves,start,end,seconds,increment,history=[]){
 const first=Math.floor(start/seconds)*seconds;
 const bars=Array.from({length:Math.ceil((end-first)/seconds)},(_,i)=>({
  time:first+i*seconds,rows:new Map(),count:0,delta:0,minDelta:0,maxDelta:0,path:[0]
 }));
 for(const candle of history){
  if(candle.time<start||candle.time>=end)continue;
  const b=bars[(candle.time-first)/seconds];
  b.path=null;
  b.minDelta=candle.minDelta??null;b.maxDelta=candle.maxDelta??null;
  b.open=candle.open;b.high=candle.high;b.low=candle.low;b.close=candle.close;
  for(const [price,down,flat,up] of candle.rows){
   const k=Math.floor(Math.round(price*100)/increment),n=down+flat+up;
   if(!b.rows.has(k))b.rows.set(k,{down:0,up:0,flat:0,n:0});
   const row=b.rows.get(k);
   row.down+=down;row.up+=up;row.flat+=flat;row.n+=n;
   b.count+=n;b.delta+=up-down;
  }
 }
 for(const [t,p,dir,weight=1] of moves){
  if(t<start||t>=end)continue;
  const b=bars[Math.floor((t-first)/seconds)],k=flowBin(p,increment);
  if(!b.count){b.open=b.high=b.low=p}
  b.high=Math.max(b.high,p);b.low=Math.min(b.low,p);b.close=p;
  b.count+=weight;b.delta+=dir*weight;b.path?.push(b.delta);b.minDelta=Math.min(b.minDelta,b.delta);b.maxDelta=Math.max(b.maxDelta,b.delta);
  if(!b.rows.has(k))b.rows.set(k,{down:0,up:0,flat:0,n:0});
  const row=b.rows.get(k);
  row[dir>0?'up':dir<0?'down':'flat']+=weight;row.n+=weight;
 }
 // Aggregate the same rows for both profiles, including historical backfill.
 const profile=new Map(),deltas=new Map();
 for(const bar of bars)for(const [k,row] of bar.rows){
  profile.set(k,(profile.get(k)||0)+row.n);
  deltas.set(k,(deltas.get(k)||0)+row.up-row.down)
 }
 return {bars,profile,deltas}
}
// A zoom selects whole columns from the existing time grid. Keep seconds fixed
// across the rendering switch so each footprint describes the original candle.
const footprintWidth=56,numberWidth=46;
function flowLayout(W){
 const [from,until]=flowRange();
 const cols=S.flowZoom?.count??S.footCount;
 const profileSize=w=>(S.profile+S.deltaProfile)*clamp(w*.115,36,155)+(S.profile&&S.deltaProfile?10:0);
 const levelWidth=W-72-profileSize(W-72)-14;
 const domWidth=S.dom&&W>=590&&levelWidth/cols<footprintWidth?190:0,axis=W-72-domWidth;
 const profileWidth=S.profile?clamp(axis*.115,36,155):0;
 const deltaWidth=S.deltaProfile?clamp(axis*.115,36,155):0;
 const deltaRight=axis-profileWidth-(profileWidth&&deltaWidth?10:0);
 const right=deltaRight-deltaWidth-6,left=8,width=right-left;
 const zoom=S.flowZoom,seconds=S.depthSeconds,total=200;
 const base=from+(S.footCount-total)*seconds;
 const earliest=Math.min(base,Math.ceil(((S.now||until)-30*86400)/seconds)*seconds);
 const count=zoom?.count??S.footCount,latest=base+(total-count)*seconds;
 const first=clamp(zoom?.first??latest,earliest,latest);
 const start=first,end=Math.min(until,first+count*seconds);
 const dx=width/count,foot=dx>=footprintWidth;
 return {start,end,seconds,left,right,axis,domWidth,profileWidth,deltaWidth,deltaRight,dx,first,count,total,earliest,latest,foot}
}
function flowWindow(g,count,first){
 const max=g.latest+(g.count-count)*g.seconds;
 if(count===S.footCount&&first>=max)return null;
 // At the right edge continue following the newest data. Else keep absolute time.
 return {seconds:g.seconds,count,first:first>=max?null:Math.max(g.earliest,first)}
}
function maxFlowCount(g){
 return Math.min(g.total,g.count+Math.floor((g.first-g.earliest)/g.seconds))
}
function zoomFlowRight(g,factor){
 const width=g.right-g.left;
 const limit=maxFlowCount(g);
 const minimum=Math.min(limit,Math.max(2,Math.ceil(width/134)));
 const target=factor==='reset'?S.footCount:
  factor==='toggle'?(g.foot?Math.max(S.footCount,Math.ceil(width/48)):Math.floor(width/72)):Math.round(g.count/factor);
 const count=clamp(target,minimum,limit);
 // Keep the last column, including a partially formed live candle.
 return flowWindow(g,count,g.first+(g.count-count)*g.seconds)
}
function zoomFlow(factor){
 const g=flowLayout($('price').clientWidth);
 S.flowZoom=zoomFlowRight(g,factor);
 scheduleFootHistory();
 draw()
}
function syncFlowTools(g){
 const tools=$('tools'),find=key=>tools.querySelector('[data-c="'+key+'"]');
 const toggle=find('toggleFoot'),label=S.flowKind==='volume'?(g.foot?'查看走势':'量价分布'):g.foot?'查看深度':'查看足迹';
 if(toggle.textContent!==label)toggle.textContent=label;
 toggle.setAttribute('aria-label',label);
 for(const key of ['bands','heat','changes'])find(key).disabled=g.foot;
 find('dom').disabled=$('price').clientWidth<590;
 for(const key of ['priceStep','imbalance'])$(key).parentElement.hidden=!g.foot;
 for(const key of ['pocLine','summary','ranges'])find(key).hidden=!g.foot;
 for(const key of ['heat','changes','bands','dom'])find(key).hidden=g.foot;
 if(S.flowKind==='volume'){
  $('imbalance').parentElement.hidden=true;
  for(const key of ['ranges','summary','cvdLines','bubbles','deltaProfile'])find(key).hidden=true;
  if(S.instrument.source!=='cn')for(const key of ['dom','heat','changes','bands'])find(key).hidden=true
 }
 find('zoomReset').disabled=!S.flowZoom;
 find('zoomOut').disabled=g.count>=maxFlowCount(g);
 find('followFoot').classList.toggle('on',(!S.cursor||S.review)&&g.first===g.latest);
 find('zoomIn').disabled=g.count<=Math.max(2,Math.ceil((g.right-g.left)/134))
}
// Most frequently weighted price on each side of a time block. The strip
// connects first and last sightings, never across a gap in snapshot coverage.
function depthClusters(snaps,block,increment){
 const zones=[];
 let group,previous;
 function finish(){
  if(!group)return;
  for(const levels of group){
   const best=Array.from(levels.values()).filter(z=>z.hits>=3).sort((a,b)=>b.total-a.total)[0];
   if(best)zones.push(best)
  }
 }
 for(const [t,sides] of snaps){
  if(!group||t-previous>1||Math.floor(previous/block)!==Math.floor(t/block)){
   finish();group=[new Map(),new Map()]
  }
  previous=t;
  sides.forEach((levels,side)=>{
   for(const [p,q] of levels){
    const k=flowBin(p,increment),map=group[side];
    if(!map.has(k))map.set(k,{side,center:(k+.5)*increment/100,first:t,hits:0,total:0});
    const z=map.get(k);
    if(z.last!==t)z.hits++;
    z.last=t;z.total+=q
   }
  })
 }
 finish();
 return zones
}
function drawDepth(ctx,snaps,g){
 const {x,y,seconds,dx,bars,top,bottom}=g,{box,line}=ctx;
 const key=[g.start,g.end,g.increment,g.top,g.bottom,y(0),y(1),dx,x(0),snaps.length,S.heat,S.bands,S.changes].join('/');
 let cached=S.heatCache;
 if(!cached||cached.key!==key||cached.depth!==S.depth||cached.history!==S.footHistory){
  const base=ctx.c.canvas,layer=document.createElement('canvas');
  layer.width=base.width;layer.height=base.height;
  const c=layer.getContext('2d');c.setTransform(ctx.c.getTransform());
  const box=(x,y,w,h,color)=>{c.fillStyle=color;c.fillRect(x,y,w,h)};
  const text=(s,x,y,col)=>{c.font='12px Consolas';c.textBaseline='middle';c.textAlign='center';c.fillStyle=col;c.fillText(s,x,y)};
  paintHeat({box,text},snaps,g);
  cached=S.heatCache={key,layer,bands:g.bands,depth:S.depth,history:S.footHistory}
 }
 g.bands=cached.bands;
 ctx.c.drawImage(cached.layer,0,0,ctx.W,ctx.H);
 renderDepthBars(ctx,snaps,g)
}
function paintHeat(ctx,snaps,g){
 const {x,y,seconds,dx,bars,top,bottom}=g,{box}=ctx;
 const peak=snaps.reduce((v,r)=>Math.max(v,...r[1].flat().map(a=>a[1])),1);
 // One sample only covers one second. Never carry a quote across missing frames.
 const levels=new Map(),thickness=clamp((bottom-top)/85,3,8);
 if(S.heat)for(const [t,sides] of snaps){
  const u=x((t-bars[0].time)/seconds-.5),w=dx/seconds;
  for(let i=0;i<2;i++)for(const [p,q] of sides[i]){
   const row=Math.round(y(p)/thickness),k=i+':'+row;
   const prev=levels.get(k);
   if(prev&&prev.end>=u-.01&&prev.q===q)prev.end=u+w;
   else{
    const span={i,row,q,start:u,end:u+w};
    levels.set(k,span);g.bands.push(span)
   }
  }
 }
 for(const {i,row,q,start,end} of g.bands){
  const alpha=.04+.64*Math.sqrt(q/peak);
  box(start,row*thickness-thickness/2,Math.max(.65,end-start),thickness,(i?'rgba(13,190,53,':'rgba(228,44,25,')+alpha+')')
 }
 if(S.changes)paintChanges(ctx,snaps,g,peak);
 if(S.bands){
  for(const z of depthClusters(snaps,Math.max(30,(g.end-g.start)/6),g.increment*2)){
   const x0=x((z.first-bars[0].time)/seconds-.5);
   const x1=x((z.last+1-bars[0].time)/seconds-.5);
   const yy=y(z.center);
   box(x0,yy-4,x1-x0,8,z.side?'#14ad2c94':'#e0362299')
  }
 }
}
function renderDepthBars(ctx,snaps,g){
 const {x,y,seconds,dx,bars}=g,{box,line}=ctx;
 let ema,prev;
 bars.forEach((b,i)=>{
  if(!b.count){prev=null;ema=null;return}
  const xx=x(i),color=b.close>=b.open?'#3cbe60':'#ed3730';
  line(xx,y(b.high),xx,y(b.low),'#e7eaee',1);
  const w=Math.max(1,dx*.58);
  box(xx-w/2,Math.min(y(b.open),y(b.close)),w,Math.max(1.4,Math.abs(y(b.close)-y(b.open))),color);
  ema=ema==null?b.close:ema+(b.close-ema)*2/21;
  if(prev)line(prev[0],prev[1],xx,y(ema),'#f75f9c',1.2,[3,2]);
  prev=[xx,y(ema)]
 });
 if(!bars.some(b=>b.count)){
  let last;
  for(const [t,sides] of snaps){
   const point=[x((t-bars[0].time)/seconds-.5),y(sides[1][0][0])];
   if(last&&t-last[2]<=2)line(last[0],last[1],...point,'#fff',1.4);
   last=[...point,t]
  }
 }
}
// Same-day CVD differences cancel the unknown prefix before the first visible bar.
function cvdDivergences(bars,seconds,end){
 const values=quoteCvd(bars,0),segments=[];
 const previous={high:null,low:null};
 let run=0;
 for(let k=0;k<bars.length;k++){
  const b=bars[k];
  if(b.time+seconds>end)break;
  const prev=bars[k-1];
  if(!b.count||prev&&(b.time!==prev.time+seconds||cvdDay(b.time)!==cvdDay(prev.time))){
   run=0;previous.high=previous.low=null
  }
  if(!b.count)continue;
  run++;
  if(run<5)continue;
  // Confirm the center wick only after two more closes. Last equal wick wins.
  const i=k-2;
  for(const field of ['high','low']){
   const sign=field==='high'?1:-1;
   const price=bars[i][field]*sign;
   if(price<bars[i-2][field]*sign||price<bars[i-1][field]*sign||
      price<=bars[i+1][field]*sign||price<=bars[i+2][field]*sign)continue;
   const from=previous[field];
   if(from!=null&&price>bars[from][field]*sign&&(values[i]-values[from])*sign<0){
    segments.push({from,to:i,field})
   }
   previous[field]=i
  }
 }
 return segments
}
function drawCvdDivergences(ctx,g){
 const {bars,seconds,end,x,y}=g;
 for(const {from,to,field} of cvdDivergences(bars,seconds,end)){
  ctx.line(x(from),y(bars[from][field]),x(to),y(bars[to][field]),'#ffe600',2)
 }
}
function drawBubbles(ctx,g){
 const {c}=ctx,{bars,x,y,increment}=g,points=[];
 for(const [i,b] of bars.entries()){
  let best;
  for(const [k,row] of b.rows){
   const delta=row.up-row.down,score=Math.abs(delta);
   if(score>=2&&(!best||score>best.score))best={i,k,score,delta}
  }
  if(best)points.push(best)
 }
 points.sort((a,b)=>b.score-a.score);
 const drawn=[];
 for(const p of points){
  if(drawn.length>=Math.ceil(bars.length*(g.foot ? .24 : .13)))break;
  const r=(g.foot?24:33)*Math.pow(p.score/points[0].score,2.2)+4;
  const cx=x(p.i),cy=y((p.k+.5)*increment/100);
  if(drawn.some(d=>Math.hypot(cx-d.cx,cy-d.cy)<(d.r+r)*.78))continue;
  drawn.push({cx,cy,r});
  c.beginPath();c.arc(cx,cy,r,0,Math.PI*2);
  c.fillStyle=p.delta>0?'#00bdd758':'#f52e4c60';c.fill();
  c.strokeStyle=p.delta>0?'#8beef4a6':'#ffa1b2a6';c.lineWidth=1;c.stroke()
 }
}
function drawFootprint(ctx,g,numbers){
 const {c,line,box,text}=ctx,{bars,x,y,dx,increment}=g;
 const dy=y(0)-y(increment/100),w=Math.min(82,dx*.92);
 bars.forEach((b,i)=>{
  if(!b.count)return;
  const xx=x(i),high=flowBin(b.high,increment),low=flowBin(b.low,increment);
  const yy=y((high+1)*increment/100),height=(high-low+1)*dy;
  const up=b.close>=b.open,col=up?'#54ca64':'#ff6049';
  const max=Math.max(...Array.from(b.rows.values(),r=>r.n));
  if(!numbers)box(xx-w/2,yy,w,height,up?'#164121d9':'#531e1bd9');
  for(const [k,r] of b.rows){
   const top=y((k+1)*increment/100),mid=top+dy/2,poc=r.n===max;
   const closed=k===flowBin(b.close,increment);
   const emphasis=b.imb?.get(k);
   if(numbers&&dy<9)continue;
   if(!numbers){
    if(poc||closed)box(xx-w/2,top,w,dy,poc?'#a5a5a9':'#b79012');
    if(emphasis){
     for(const side of emphasis){
      const left=xx+(side>0?0:-w/2);
      box(left,top,w/2,dy,side>0?'#05855f':'#b62c48');
      if(b.stack.has(k+':'+side))box(left+(side>0?w/2-3:0),top,3,dy,side>0?'#65ffd2':'#ff9eab')
     }
    }
    continue
   }
   const size=Math.max(8,Math.min(13,dy-2,Math.floor((w/2-2)/(.61*Math.max(flowNumber(r.down).length,flowNumber(r.up).length)))));
   const color=poc?'#131417':'#f7f8fb';
   if(S.flowKind==='volume'){text(flowNumber(r.n),xx,mid,color,'center',size);continue}
   text(flowNumber(r.down),xx-w/4,mid,emphasis?.includes(-1)?'#fff':color,'center',size);
   text(flowNumber(r.up),xx+w/4,mid,emphasis?.includes(1)?'#fff':color,'center',size)
  }
  if(!numbers)return;
  if(S.flowKind!=='volume')line(xx,yy,xx,yy+height,'#ffffff55',1);
  c.strokeStyle=col;c.lineWidth=1.3;c.strokeRect(xx-w/2,yy,w,height);
  if(!S.summary)text(flowNumber(b.count),xx,yy-10,'#e4e6ec','center',12);
  if(S.flowKind!=='volume'&&(!S.summary||ctx.H<120))text((b.delta>0?'+':'')+flowNumber(b.delta),xx,yy+height+10,b.delta>0?'#65e17b':b.delta<0?'#ff7363':INK,'center',12)
 })
}
function drawProfile(ctx,g,last){
 const {box,line,text}=ctx,{axis,profileWidth,deltaWidth,deltaRight,profile,deltas,y,increment,top,bottom}=g;
 if(!profile.size||(!deltaWidth&&!profileWidth))return;
 const peak=Math.max(...profile.values()),h=Math.max(1.5,y(0)-y(increment/100)-.7);
 const zero=deltaRight-deltaWidth/2;
 const maxDelta=deltaWidth?Math.max(1,...Array.from(deltas.values(),Math.abs)):1;
 for(const [k,n] of profile){
  const p=(k+.5)*increment/100,yy=y(p);
  if(profileWidth){
   const len=n/peak*profileWidth;
   box(axis-len,yy-h/2,len,h,n===peak?'#f5d062':p>last?'#c689b3':'#22a7bb');
   if(n===peak)line(axis-len,yy,axis,yy,'#fff3ab',1)
  }
  const delta=deltas.get(k);
  if(deltaWidth&&delta){
   const len=Math.max(1,Math.abs(delta)/maxDelta*deltaWidth/2);
   box(delta>0?zero:zero-len,yy-h/2,len,h,delta>0?'#20bb91':'#f15965')
  }
 }
 if(deltaWidth){
  line(zero,top,zero,bottom,'#a5b4c4aa',1);
  if(g.right>165)text(deltaWidth<46?'Δ':'Delta',zero,16,'#c6c7d1','center',11)
 }
 if(profileWidth&&axis>375)text(S.flowKind?'成交量':'报价次数',axis-2,16,'#c6c7d1','right',11)
}
function heatView(ctx){
 const {W,H,c,text,line,box}=ctx;
 const g=flowLayout(W),{start,left,right,axis,seconds,foot,dx}=g;
 const offset=S.drag?.grid?S.drag.offset||0:0;
 const end=offset<0?Math.min(flowRange()[1],g.end+seconds):g.end;
 S.flowDisplay={foot,seconds};
 syncFlowTools(g);
 const stats=foot&&S.summary&&H>=120?clamp(Math.round(H*.22),44,68):0;
 const top=H<225?29:39,bottom=Math.max(top+10,H-29-stats);
 const cache=S.footHistory;
 const boundary=S.flowKind?start:Math.ceil((flowRange()[1]-3600)/seconds)*seconds;
 const history=[],snaps=[];
 if(cache?.period===seconds)for(let t=start;t<Math.min(boundary,end);t+=seconds){
  const b=cache.rows.has(t)?cache.rows.get(t):cache.prior?.get(t);
  if(b)history.push(b);
  if(!foot)snaps.push(...(cache.depth.get(t)||[]))
 }
 const moves=S.moves.filter(r=>r[0]>=boundary);
 for(const r of S.depth)if(r[0]>=Math.max(start,boundary)&&r[0]<end)snaps.push(r);
 let lo=Infinity,hi=-Infinity;
 for(const b of history){lo=Math.min(lo,b.low);hi=Math.max(hi,b.high)}
 for(const [t,p] of moves)if(t>=start&&t<end){lo=Math.min(lo,p);hi=Math.max(hi,p)}
 if(!foot)for(const [,sides] of snaps){
  lo=Math.min(lo,sides[1].at(-1)[0]);hi=Math.max(hi,sides[0].at(-1)[0])
 }
 S.flowModel=null;
 {
  const occupied=new Set(history.filter(b=>b.time<g.end).map(b=>b.time));
  for(const [t] of moves)if(t>=start&&t<g.end)occupied.add(Math.floor(t/seconds)*seconds);
  const loading=S.fill?.pending&&S.fill.ready;
  const note=loading?' · 回补中':S.fill?.failed?' · 回补失败':S.fill?.ready===false&&!occupied.size?' · 未连接历史源':'';
  const status=$('footStatus');
  const bookNote=foot?'':snaps.length?' · 盘口 '+snaps.length+' 帧':' · 无盘口快照';
  status.textContent=(S.flowKind?'样本 ':'报价 ')+occupied.size+'/'+g.count+' 列'+bookNote+note;
  status.title=dt(start).slice(0,16)+' 至 '+dt(end).slice(0,16)+'，可能只覆盖部分时段'
 }
 if(!Number.isFinite(lo)){
  if(S.flowKind){
   $('hint').textContent=S.marketFlow.error?'数据源暂不可用，自动重试中':S.moves.length?'此时段暂无样本，点击「跟随最新」返回':'正在读取 '+S.instrument.symbol+' 行情…';
   $('tip').hidden=true;return
  }
  const range=(name,a,b)=>a&&b?name+' '+dt(a).slice(5,16)+' 至 '+dt(b).slice(5,16)+'（有间断）':name+' 暂无记录';
  const empty=['此时段没有逐笔报价'+(foot?'':'或盘口快照'),
   range('本机报价',S.firstTick,S.latestTick),range('本机盘口',S.firstBook,S.latest),
   S.latest?'回放栏可选「最近盘口」后跳转。盘口只显示本机实录。':'盘口仅在采集时保存，无法从 K 线还原。'];
  if(S.fill?.ready===false)empty.push('MT5 历史源尚未就绪，暂时无法回补报价。');
  $('hint').textContent=S.fill?.pending&&S.fill.ready?'正在从 MT5 回补逐笔报价…':cache?.failed?'扩展历史读取失败':cache&&!cache.ready?'正在读取本地足迹…':empty.join('\n');
  $('tip').hidden=true;return
 }
 const span=Math.max(S.flowKind?10**-(S.precision??2)*4:.1,hi-lo);
 if(S.flowKind&&span>hi-lo){const mid=(lo+hi)/2;lo=mid-span/2;hi=mid+span/2}
 const pad=span*(foot?Math.max(.1,17/Math.max(80,bottom-top-34)):.08);
 const autoStep=S.flowKind?100*Math.max(10**-(S.precision??2),stepFor(span+2*pad,(bottom-top)/(foot?17:4))):Math.max(1,Math.ceil(100*(span+2*pad)*(foot?15:4)/(bottom-top)));
 const increment=foot&&S.priceStep||autoStep;
 const modelKey=[start,end,seconds,increment,cache?.rows.size,S.imbalance].join('/');
 if(!S.bucketCache||S.bucketCache.key!==modelKey||S.bucketCache.moves!==S.moves||S.bucketCache.history!==cache){
  const model=flowBuckets(moves,start,end,seconds,increment,history);
  for(const b of model.bars)markImbalances(b,S.imbalance);
  S.bucketCache={key:modelKey,moves:S.moves,history:cache,model}
 }
 const {bars,profile,deltas}=S.bucketCache.model;
 const x=i=>left+offset+(i+.5)*dx;
 const {y,tag}=scale({...ctx,W:axis+72},lo-pad,hi+pad,top,bottom,axis);
 Object.assign(g,{bars,profile,deltas,increment,x,y,dx,top,bottom,bands:[]});
 S.flowModel=g;
 S.valueAt=py=>lo-pad+(bottom-py)*(span+2*pad)/(bottom-top);
 if(S.fixedProfile){
  const {from,to}=S.fixedProfile;
  g.profile=new Map();g.deltas=new Map();
  for(const [i,b] of bars.entries())if(b.time>=from&&b.time<to){
   box(x(i)-dx/2,top,dx,bottom-top,'#679ee91d');
   for(const [k,r] of b.rows){
    g.profile.set(k,(g.profile.get(k)||0)+r.n);g.deltas.set(k,(g.deltas.get(k)||0)+r.up-r.down)
   }
  }
 }
 const last=bars.findLast(b=>b.count)?.close??snaps.at(-1)[1][1][0][0];
 const interval=Math.max(1,Math.ceil((end-start>=86400?100:85)/dx));
 bars.forEach((b,i)=>{
  if(i%interval)return;
  line(x(i),top,x(i),bottom,'#313135',.8);
  text(seconds>=60?(end-start>=86400?dt(b.time).slice(5,16):hh(b.time)):tm(b.time),Math.max(38,x(i)),H-13,'#b2b4bb','center',11)
 });
 c.save();c.beginPath();c.rect(left,top,right-left,bottom-top);c.clip();
 if(!foot)drawDepth(ctx,snaps,g);
 else{
  if(S.ranges!==false)paintRanges(ctx,g);
  drawFootprint(ctx,g,false)
 }
 if(S.bubbles)drawBubbles(ctx,g);
 if(S.cvdLines)drawCvdDivergences(ctx,g);
 if(foot&&S.pocLine)paintPoc(ctx,g);
 if(foot&&dx>=numberWidth)drawFootprint(ctx,g,true);
 c.restore();
 drawProfile(ctx,g,last);
 if(stats)paintSummary(ctx,g,stats);
 if(g.domWidth)paintDom(ctx,g,snaps);
 tag(last,'#ecc949');
 text(marketFlowCaption(g),10,16,'#f1f2f6','left',13);
 if(right>420)text((seconds>=60?periodLabel(seconds):seconds+' 秒')+' / 列  ·  '+(foot?S.flowKind?flowNumber(increment/100)+' / 格':px(increment/100)+' 美元 / 格':snaps.length+' 帧'),234,16,INK);
 if(right>690){
  if(foot)text(cache?.failed?'扩展历史读取失败':cache&&!cache.ready?'读取历史中…':dx<numberWidth?'放大查看数字':y(0)-y(increment/100)<9?'档位密集 · 悬停读数':'灰底 POC · 亮边 连续失衡',470,16,'#d3c3ac');
  else{
   text('EMA 20',470,16,'#ff7fba');
   if(S.bubbles){text(S.flowKind?'● 主买偏多':'● 上调偏多',546,16,'#53dbe0');text(S.flowKind?'● 主卖偏多':'● 下调偏多',640,16,'#fa7d84')}
  }
 }
 if(right>940||foot&&right>830){
  const hint=S.flowZoom?(g.first===g.latest?'跟随末端':dt(start).slice(5,16)+' – '+hh(end))+' · '+g.count+' 列':foot?'':'滚轮放大看足迹';
  text(hint,right-5,16,INK,'right',11)
 }
 if(S.drag?.grid){$('tip').hidden=$('subtip').hidden=true;return}
 const pos=S.mouse,pointer=pos||(!S.full&&S.submouse);
 if(pointer&&pointer.x>=left&&pointer.x<right){
  g.hover=clamp(Math.floor((pointer.x-left)/dx),0,bars.length-1);
  if(!pos)timeGuide(ctx,x(g.hover))
 }else if(!pointer&&S.linkTime!=null&&S.linkTime>=start&&S.linkTime<g.end){
  g.hover=Math.floor((S.linkTime-start)/seconds);
  timeGuide(ctx,x(g.hover));
  if(S.linkPrice!=null&&y(S.linkPrice)>=top&&y(S.linkPrice)<=bottom){
   const py=y(S.linkPrice);line(left,py,axis,py,'#4799b9',1,[4,4]);
   box(axis,py-10,72,20,'#225d74');text(px(S.linkPrice),axis+67,py,'white','right')
  }
  const tx=clamp(x(g.hover),40,Math.max(40,right-40));
  box(tx-39,H-23,78,22,'#225d74');text(tm(bars[g.hover].time),tx,H-12,'white','center')
 }
 $('tip').hidden=true;
 if(!pos)return;
 if(stats&&pos.y>=bottom+4&&pos.y<bottom+stats+2&&g.hover!=null){
  const b=bars[g.hover];
  line(x(g.hover),top,x(g.hover),bottom,'#82909e',.8,[4,4]);
  tooltip('tip',pos,[dt(b.time).slice(5,19),...(b.count?
   [(S.flowKind?'成交':'报价')+' Δ  '+flowNumber(b.delta,true),'最大 Δ  '+flowNumber(b.maxDelta,true),'最小 Δ  '+flowNumber(b.minDelta,true)]:['无数据'])]);
  const tip=$('tip');
  tip.style.top=Math.max(2,bottom-tip.offsetHeight-4)+'px';
  return
 }
 cross(ctx,pos,g.hover==null?pos.x:x(g.hover));
 if(pos.y<top||pos.y>bottom||pos.x>=axis)return;
 const price=lo-pad+(bottom-pos.y)*(span+2*pad)/(bottom-top);
 const key=Math.floor(price*100/increment);
 const bin=px(key*increment/100)+' – '+px((key+1)*increment/100);
 if(pos.x<right+6){
  const r=bars[g.hover]?.rows.get(key);
  if(S.flowKind&&r){
   tooltip('tip',pos,[bin,...(S.flowKind==='trades'?['主动卖 '+flowNumber(r.down,true),'主动买 '+flowNumber(r.up,true),'Δ '+flowNumber(r.up-r.down,true)]:['分钟量 '+flowNumber(r.n,true)])]);return
  }
  if(foot&&r&&y(0)-y(increment/100)<9){
   tooltip('tip',pos,[bin,'下调 '+r.down+' · 上调 '+r.up+' · 平 '+r.flat])
  }
  return
 }
 const delta=g.deltas.get(key);
 if(S.flowKind){tooltip('tip',pos,[bin,'量 '+flowNumber(g.profile.get(key),true),...(S.flowKind==='volume'?[]:['成交 Δ '+flowNumber(delta,true)])]);return}
 tooltip('tip',pos,delta==null?[bin,'暂无报价']:[bin,'报价 Delta '+(delta>0?'+':'')+delta,'报价次数 '+g.profile.get(key)])
}
function cvdDay(t){
 return Math.floor((t+28800)/86400)*86400-28800
}
function quoteCvd(bars,initial){
 let total=initial;
 return bars.map(b=>{
  if(b.time===cvdDay(b.time))total=0;
  if(!b.count||total==null)return null;
  return total+=b.delta
 })
}
// Cache totals immediately before each column. Never cache a forming column's close.
function cvdBase(g){
 const start=g.bars[0].time;
 if(start===cvdDay(start))return {total:0,first:start};
 const cache=S.cvdCache??={entries:new Map()};
 const saved=cache.entries.get(start);
 if(saved)return saved;
 if(!cache.pending&&!S.drag?.grid&&!(cache.retry>Date.now())){
  cache.pending=true;
  get('cvd-prefix?stop='+start).then(result=>{
   cache.entries.set(start,result);cache.retry=0
  }).catch(()=>{cache.retry=Date.now()+5000}).finally(()=>{
   cache.pending=false;
   if(S.cvdCache===cache&&S.page==='flow'&&S.panel==='cvd')draw()
  })
 }
 return null
}
function drawCvd(ctx,g){
 const {W,H,text,line,box}=ctx;
 const base=g&&cvdBase(g);
 const partial=base&&(base.first==null||base.first>cvdDay(g.start)+60||S.fill?.failed);
 const note=!g?'':!base?(S.cvdCache?.retry?' · 读取失败':' · 读取中'):S.fill?.pending&&S.fill.ready?' · 回补中':partial?' · 仅已有报价':'';
 text('报价 CVD · 北京时间 00:00 归零'+note,12,14,'#dddfe7');
 if(!g||!base){$('subtip').hidden=true;return}
 const values=quoteCvd(g.bars,base.total),i=g.hover;
 const cache=S.cvdCache?.entries;
 if(cache&&S.footHistory?.ready&&!S.fill?.pending&&!S.fill?.failed&&!S.footHistory.failed){
  if(cache.size>1200){cache.clear();cache.set(g.start,base)}
  let first=base.first;
  g.bars.forEach((b,k)=>{
   if(b.time===cvdDay(b.time))first=null;
   if(!b.count)return;
   first??=b.time;
   if(b.time+g.seconds<=g.end)cache.set(b.time+g.seconds,{total:values[k],first})
  })
 }
 const visible=values.filter(Number.isFinite);
 if(!visible.length){$('subtip').hidden=true;return}
 const min=Math.min(...visible),max=Math.max(...visible);
 const pad=max===min?1:(max-min)*.1;
 const low=min-pad,high=max+pad,top=29,bottom=Math.max(top+1,H-12);
 const y=v=>top+(high-v)/(high-low)*(bottom-top);
 // Keep zero only when it fits the visible range. Reserve its label first.
 const ticks=low<=0&&high>=0?[0]:[];
 for(const v of [max,min,Math.round((min+max)/2)]){
  if(ticks.every(t=>Math.abs(y(t)-y(v))>=22))ticks.push(v)
 }
 for(const v of ticks){
  const yy=y(v);
  if(v===0||min!==max)line(g.left,yy,g.axis,yy,v===0?'#85858b':'#323236');
  text(String(v),W-9,yy,INK,'right',11)
 }
 values.forEach((v,k)=>{
  if(v==null)return;
  const xx=g.x(k),prev=values[k-1];
  if(prev!=null&&cvdDay(g.bars[k-1].time)===cvdDay(g.bars[k].time))line(g.x(k-1),y(prev),xx,y(v),GOLD,1.7);
  if(k===i||prev==null||values[k+1]==null||g.bars[k].time===cvdDay(g.bars[k].time))box(xx-2,y(v)-2,4,4,GOLD)
 });
 const latest=values.findLast((v,k)=>v!=null&&cvdDay(g.bars[k].time)===cvdDay(g.bars.at(-1).time));
 if(W>400)text('累计净上调 '+(latest??'—'),W-75,14,GOLD,'right');
 if(i==null){$('subtip').hidden=true;return}
 const p=S.submouse,b=g.bars[i],value=values[i];
 if(p){
  cross(ctx,p,g.x(i));
  tooltip('subtip',p,[dt(b.time).slice(5,19),value==null?'无报价':'报价 CVD '+value+' · 本列 Δ '+b.delta])
 }else timeGuide(ctx,g.x(i))
}
function flowDelta(ctx){
 const {H,W,line,box,text}=ctx,g=S.flowModel;
 if(S.flowKind)return marketFlowSub(ctx,g);
 if(S.panel==='cvd')return drawCvd(ctx,g);
 const counts=S.panel==='ticks',zero=counts?H-6:(H+20)/2;
 text(counts?'报价次数':'买价净变动次数  ·  上调 − 下调',12,14,'#dddfe7');
 text(W>510?'MT5 报价统计，非成交量':'非成交量',W-12,14,'#e2bf69','right');
 if(!g){$('subtip').hidden=true;return}
 const metric=b=>counts?b.count:b.delta;
 const peak=Math.max(1,...g.bars.map(b=>Math.abs(metric(b)))),height=Math.max(1,counts?H-36:H/2-19);
 line(g.left,zero,g.axis,zero,'#85858b');
 for(const d of counts?[1]:[-1,1])text(String(d*peak),W-9,zero-d*height,INK,'right',11);
 g.bars.forEach((b,i)=>{
  const w=Math.max(1,g.dx*.72);
  if(b.count)box(g.x(i)-w/2,zero,w,-height*metric(b)/peak,counts?'#707888':b.delta>0?'#42ca52':'#ed443b')
 });
 const p=S.submouse,i=g.hover;
 if(i==null){$('subtip').hidden=true;return}
 const b=g.bars[i];
 if(p){
  cross(ctx,p,g.x(i));tooltip('subtip',p,[tm(b.time),'报价次数 '+b.count,'净上调 '+b.delta])
 }else timeGuide(ctx,g.x(i))
}

function markImbalances(b,ratio){
 b.imb=new Map();b.stack=new Set();
 if(!ratio)return;
 for(const side of [1,-1]){
  const hits=new Set();
  for(const [k,row] of b.rows){
   const other=b.rows.get(k-side);
   if(!other)continue;
   const n=side>0?row.up:row.down,opposite=side>0?other.down:other.up;
   if(n<3||n<ratio*Math.max(1,opposite))continue;
   hits.add(k);b.imb.set(k,[...(b.imb.get(k)||[]),side])
  }
  for(const k of hits)if(hits.has(k+1)&&hits.has(k+2))
   for(let d=0;d<3;d++)b.stack.add((k+d)+':'+side)
 }
}
function paintRanges(ctx,g){
 const {bars,increment,dx,x,y}=g;
 bars.forEach((b,i)=>{
  for(const key of b.stack){
   const [k,d]=key.split(':').map(Number);
   if(b.stack.has((k-1)+':'+d))continue;
   let high=k,j=i+1;
   while(b.stack.has((high+1)+':'+d))high++;
   while(j<bars.length&&bars[j].count){
    let hit=false;
    for(let p=k;p<=high;p++)if(bars[j].rows.has(p)){hit=true;break}
    if(hit)break;
    j++
   }
   const start=x(i)+dx*.36,end=Math.min(g.right,x(j)-dx/2);
   if(end<=start)continue;
   const top=y((high+1)*increment/100),bottom=y(k*increment/100);
   const color=d>0?'#28e5b6':'#fc6377';
   ctx.box(start,top,end-start,bottom-top,color+'20');
   for(const level of [top,bottom])ctx.line(start,level,end,level,color+'99',1,[3,2])
  }
 })
}
function paintPoc(ctx,g){
 const {bars,x,y,dx,increment}=g;
 bars.forEach((b,i)=>{
  let poc,n=0;
  for(const [k,r] of b.rows)if(r.n>n){poc=k;n=r.n}
  if(!n)return;
  let j=i+1;
  while(j<bars.length&&bars[j].count&&!bars[j].rows.has(poc))j++;
  const yy=y((poc+.5)*increment/100);
  ctx.line(x(i)+Math.min(41,dx*.46),yy,x(j)-dx*.46,yy,'#f3c876',1,[3,2])
 })
}
function paintSummary(ctx,g,height){
 const {box,line,text}=ctx,{bars,right,dx}=g;
 const top=g.bottom+4,h=height-2,mid=top+h/2,step=h/3;
 const up='#52dbc0',down='#ff808d',neutral='#b6c2d1';
 const peak=bars.reduce((p,b)=>b.count?Math.max(p,Math.abs(b.delta),b.maxDelta??0,-(b.minDelta??0)):p,1);
 const length=v=>Math.sign(v)*Math.max(1,Math.abs(v)*(h/2-4)/peak);
 const size=step<16||dx<65?11:12;
 box(0,top,right,h,'#131a24');
 bars.forEach((b,i)=>{
  const xx=g.x(i),left=xx-dx/2;
  if(left>=right)return;
  if(S.mouse?.x>=left&&S.mouse.x<left+dx)box(left,top,dx,h,'#7595bd22');
  line(left,top,left,top+h,'#2a3442');
  if(!b.count)return;
  // One scale across all columns. The body starts at zero, the wick spans the intrabar extremes.
  const v=b.delta,bar=xx-Math.min(24,dx*.28),w=clamp(dx*.2,8,18),label=xx+Math.min(13,dx*.16);
  const color=v>0?up:v<0?down:neutral;
  box(left+1,mid-step/2,dx-2,step,v>0?'#139e7c35':v<0?'#cb445537':'#64738926');
  if(!b.path||b.path.length<2){
  line(bar-w*.85,mid,bar+w*.85,mid,'#8090a5');
  for(const value of [b.maxDelta,b.minDelta]){
   if(!value)continue;
   const y=mid-length(value),ink=value>0?up:down;
   line(bar,mid,bar,y,ink,1.4);
   line(bar-w*.3,y,bar+w*.3,y,ink,1.4)
  }
  if(v)box(bar-w/2,mid,w,-length(v),v>0?'#26be9d':'#f06070');
  else box(bar-w/2,mid-1,w,2,neutral);
  }else{
   const width=Math.min(dx*.43,46),start=bar-width/2;
   const n=b.path.length-1,step=Math.max(1,Math.ceil(n/(width*2)));
   box(start,top,width,h,'#111c29');
   line(start,mid,start+width,mid,'#62778b');
   let lastX=start,lastY=mid;
   for(let j=1;j<=n;j+=step){
    const end=Math.min(n,j+step-1);
    let lo=j,hi=j;
    for(let p=j+1;p<=end;p++){
     if(b.path[p]<b.path[lo])lo=p;
     if(b.path[p]>b.path[hi])hi=p
    }
    for(const p of new Set([Math.min(lo,hi),Math.max(lo,hi),end])){
     const x=start+width*p/n,y=mid-length(b.path[p]);
     line(lastX,lastY,x,y,b.path[p]>0?up:b.path[p]<0?down:neutral,1.2);
     lastX=x;lastY=y
    }
   }
   box(lastX-1.5,lastY-1.5,3,3,color)
  }
  const number=(n,y,ink,font)=>text(flowNumber(n),label,y,n==null?INK:ink,'center',font);
  number(b.maxDelta,mid-step,'#94c9c2',size);
  number(v,mid,color,size+1);
  number(b.minDelta,mid+step,'#d8a8b2',size)
 });
 text('最大 Δ',right+7,mid-step,INK,'left',size);
 text('Δ',right+7,mid,'#e2ebf6','left',size+1);
 text('最小 Δ',right+7,mid+step,INK,'left',size)
}
function bookDiff(now,prev){
 if(!now||!prev||now[0]-prev[0]!==1)return [];
 const changes=[];
 now[1].forEach((levels,side)=>{
  const before=new Map(prev[1][side]),after=new Map(levels);
  for(const p of new Set([...before.keys(),...after.keys()])){
   const delta=(after.get(p)||0)-(before.get(p)||0);
   if(delta)changes.push({side,p,delta})
  }
 });
 return changes
}
function paintChanges(ctx,snaps,g,peak){
 // Keep the strongest visible change in each screen cell. Missing seconds break the comparison.
 const cells=new Map();
 for(let i=1;i<snaps.length;i++){
  const xx=g.x((snaps[i][0]-g.start)/g.seconds-.5);
  for(const change of bookDiff(snaps[i],snaps[i-1])){
   if(Math.abs(change.delta)<peak*.55)continue;
   const yy=g.y(change.p),key=Math.floor(xx/42)+':'+Math.floor(yy/32);
   if(!cells.has(key)||Math.abs(change.delta)>Math.abs(cells.get(key).delta))cells.set(key,{...change,xx,yy})
  }
 }
 for(const {xx,yy,delta,side} of cells.values()){
  ctx.box(xx-5,yy-5,10,10,'#13192375');
  ctx.text(delta>0?'+':'−',xx,yy,side?'#62fbc1':'#ff948b','center',12)
 }
}
function paintDom(ctx,g,snaps){
 const {W,H,text,box}=ctx,left=W-g.domWidth;
 box(left,0,g.domWidth,H,'#121b26');
 const row=snaps.at(-1),age=row?g.end-row[0]:Infinity;
 text('DOM · 盘口',left+9,16,'#e7edf7','left',13);
 if(!row||age>Math.max(3,g.seconds/60+1)){
  text('末端没有连续快照',left+10,51,INK);return
 }
 text(tm(row[0]),W-8,16,GOLD,'right');
 const changes=bookDiff(row,snaps.at(-2));
 const peak=Math.max(...row[1].flat().map(r=>r[1]));
 const mid=H/2+16,n=Math.floor((H-80)/40);
 text('价格',left+10,35,INK);text('挂量',left+114,35,INK,'right');text('变化',W-8,35,INK,'right');
 row[1].forEach((side,i)=>{
  const col=i?'#46deba':'#fd7582';
  side.slice(0,n).forEach(([p,q],j)=>{
   const y=mid+(i?1:-1)*(21+j*20);
   const delta=changes.find(c=>c.p===p&&c.side===i)?.delta;
   box(left+4,y-9,(g.domWidth-8)*q/peak,18,col+'24');
   text(px(p),left+10,y,col);
   text(String(q),left+116,y,'#e3e8f0','right');
   if(delta)text((delta>0?'+':'')+fmt(delta,Number.isInteger(delta)?0:1),W-8,y,col,'right',11)
  })
 });
 text('点差   '+px(row[1][0][0][0]-row[1][1][0][0]),left+g.domWidth/2,mid,GOLD,'center');
 if(H>280&&Math.max(...row[1].map(s=>s.length))*20<mid-89){
  let y=H-66;
  text('最大档 · 连续可见',left+10,y,INK);
  row[1].forEach((side,i)=>{
   const [price,q]=side.reduce((a,b)=>b[1]>a[1]?b:a);
   let first=snaps.length-1;
   while(first>0&&snaps[first][0]-snaps[first-1][0]===1&&snaps[first-1][1][i].some(r=>r[0]===price))first--;
   y+=21;text((i?'买 ':'卖 ')+px(price)+' × '+q,left+10,y,i?UP:DN,'left',11);
   text((snaps.length-first)+' 帧',W-8,y,INK,'right',11)
  })
 }
}
