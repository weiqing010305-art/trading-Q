'use strict';
// Every observation is a broker quote. The two columns are bid down/up ticks.
function periodLabel(n){
 return !n?'自动':n<60?n+'秒':n<3600?n/60+'m':n/3600+'h'
}
function flowControls(){
 const select=(id,label,options,format)=>'<label class="muted">'+label+' <select id="'+id+'" aria-label="'+label+'">'+
  options.map(n=>'<option value="'+n+'" '+(S[id]===n?'selected':'')+'>'+format(n)+'</option>').join('')+'</select></label>';
 return select('depthSeconds','每列',[1,3,5,10,30,60,180,300,900,1800,3600],periodLabel)+
  btn('followFoot','跟随最新',false,'回到实时末列')+'<small id="footStatus"></small>'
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
 clearTimeout(S.footTimer);
 loadFootHistory();
 S.footTimer=setTimeout(checkFootFill,180)
}
async function checkFootFill(){
 if(S.page!=='flow'||!S.last||S.fillBusy)return;
 const {start,until,period}=historyRange();
 const key=start+':'+period+':'+Math.ceil(until/period);
 S.fillBusy=true;
 try{
  const info=await get('tick-history?start='+start+'&end='+until);
  if(S.page!=='flow'||S.depthSeconds!==period||historyRange().start!==start)return;
  const old=S.fill;
  S.fill={...info,key};
  if(info.ready&&old?.key===key&&old.revision!==info.revision)S.fillChanged=true;
  if(!info.pending&&S.fillChanged){
   S.fillChanged=false;if(S.footHistory)S.footHistory.invalidate=true;
   await refreshDepth(true)
  }else draw()
 }catch{S.fill={key,failed:1}}
 finally{S.fillBusy=false}
}
// Keep completed bars on screen while filling adjacent ranges. Each request
// belongs to one period and replay session, even if it finishes out of order.
async function loadFootHistory(){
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
  time:first+i*seconds,rows:new Map(),count:0,delta:0
 }));
 const profile=new Map();
 for(const candle of history){
  if(candle.time<start||candle.time>=end)continue;
  const b=bars[(candle.time-first)/seconds];
  b.open=candle.open;b.high=candle.high;b.low=candle.low;b.close=candle.close;
  for(const [price,down,flat,up] of candle.rows){
   const k=Math.floor(Math.round(price*100)/increment),n=down+flat+up;
   if(!b.rows.has(k))b.rows.set(k,{down:0,up:0,flat:0,n:0});
   const row=b.rows.get(k);
   row.down+=down;row.up+=up;row.flat+=flat;row.n+=n;
   b.count+=n;b.delta+=up-down;
   profile.set(k,(profile.get(k)||0)+n)
  }
 }
 for(const [t,p,dir] of moves){
  if(t<start||t>=end)continue;
  const b=bars[Math.floor((t-first)/seconds)],k=Math.floor(Math.round(p*100)/increment);
  if(!b.count){b.open=b.high=b.low=p}
  b.high=Math.max(b.high,p);b.low=Math.min(b.low,p);b.close=p;
  b.count++;b.delta+=dir;
  if(!b.rows.has(k))b.rows.set(k,{down:0,up:0,flat:0,n:0});
  const row=b.rows.get(k);
  row[dir>0?'up':dir<0?'down':'flat']++;row.n++;
  profile.set(k,(profile.get(k)||0)+1)
 }
 return {bars,profile}
}
// A zoom selects whole columns from the existing time grid. Keep seconds fixed
// across the rendering switch so each footprint describes the original candle.
const footprintWidth=56,numberWidth=46;
function flowLayout(W){
 const [from,until]=flowRange(),axis=W-72;
 const profileWidth=S.profile?clamp(axis*.115,36,155):0;
 const right=axis-profileWidth-6,left=8,width=right-left;
 const zoom=S.flowZoom,seconds=S.depthSeconds,total=200;
 const base=from+(S.footCount-total)*seconds;
 const earliest=Math.min(base,Math.ceil(((S.now||until)-30*86400)/seconds)*seconds);
 const count=zoom?.count??S.footCount,latest=base+(total-count)*seconds;
 const first=clamp(zoom?.first??latest,earliest,latest);
 const start=first,end=Math.min(until,first+count*seconds);
 const dx=width/count,foot=dx>=footprintWidth;
 return {start,end,seconds,left,right,axis,profileWidth,dx,first,count,total,earliest,latest,foot}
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
  factor==='toggle'?(g.foot?S.footCount:Math.floor(width/72)):Math.round(g.count/factor);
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
 find('bands').disabled=g.foot;
 find('zoomReset').disabled=!S.flowZoom;
 find('zoomOut').disabled=g.count>=maxFlowCount(g);
 find('followFoot').classList.toggle('on',!S.cursor&&g.first===g.latest);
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
    const k=Math.floor(Math.round(p*100)/increment),map=group[side];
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
 const peak=snaps.reduce((v,r)=>Math.max(v,...r[1].flat().map(a=>a[1])),1);
 // One sample only covers one second. Never carry a quote across missing frames.
 const levels=new Map(),thickness=clamp((bottom-top)/85,3,8);
 for(const [t,sides] of snaps){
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
  const alpha=.025+.24*(q/peak)**1.8;
  box(start,row*thickness-thickness/2,Math.max(.65,end-start),thickness,(i?'rgba(13,190,53,':'rgba(228,44,25,')+alpha+')')
 }
 if(S.bands){
  for(const z of depthClusters(snaps,Math.max(30,(g.end-g.start)/6),g.increment*2)){
   const x0=x((z.first-bars[0].time)/seconds-.5);
   const x1=x((z.last+1-bars[0].time)/seconds-.5);
   const yy=y(z.center);
   box(x0,yy-4,x1-x0,8,z.side?'#14ad2c94':'#e0362299')
  }
 }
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
  const xx=x(i),high=Math.floor(Math.round(b.high*100)/increment),low=Math.floor(Math.round(b.low*100)/increment);
  const yy=y((high+1)*increment/100),height=(high-low+1)*dy;
  const up=b.close>=b.open,col=up?'#54ca64':'#ff6049';
  const max=Math.max(...Array.from(b.rows.values(),r=>r.n));
  if(!numbers)box(xx-w/2,yy,w,height,up?'#164121d9':'#531e1bd9');
  for(const [k,r] of b.rows){
   const top=y((k+1)*increment/100),mid=top+dy/2,poc=r.n===max;
   const closed=k===Math.floor(Math.round(b.close*100)/increment);
   const emphasis=Math.max(r.up,r.down)>=3*Math.max(1,Math.min(r.up,r.down));
   if(!numbers){
    if(poc||closed)box(xx-w/2,top,w,dy,poc?'#a5a5a9':'#b79012');
    else if(emphasis)box(xx+(r.up>r.down?0:-w/2),top,w/2,dy,r.up>r.down?'#098628':'#a62527');
    continue
   }
   const size=Math.max(8,Math.min(13,dy-2,Math.floor((w/2-2)/(.61*String(Math.max(r.down,r.up)).length))));
   const color=poc?'#131417':'#f7f8fb';
   text(String(r.down),xx-w/4,mid,color,'center',size);
   text(String(r.up),xx+w/4,mid,color,'center',size)
  }
  if(!numbers)return;
  line(xx,yy,xx,yy+height,'#ffffff55',1);
  c.strokeStyle=col;c.lineWidth=1.3;c.strokeRect(xx-w/2,yy,w,height);
  text(String(b.count),xx,yy-10,'#e4e6ec','center',12);
  text((b.delta>0?'+':'')+b.delta,xx,yy+height+10,b.delta>0?'#65e17b':b.delta<0?'#ff7363':INK,'center',12)
 })
}
function drawProfile(ctx,g,last){
 const {box,line,text}=ctx,{axis,profileWidth,profile,y,increment}=g;
 if(!profileWidth||!profile.size)return;
 const peak=Math.max(...profile.values()),h=Math.max(1.5,y(0)-y(increment/100)-.7);
 for(const [k,n] of profile){
  const p=(k+.5)*increment/100,yy=y(p),len=n/peak*profileWidth;
  box(axis-len,yy-h/2,len,h,n===peak?'#f5d062':p>last?'#c689b3':'#22a7bb');
  if(n===peak)line(axis-len,yy,axis,yy,'#fff3ab',1)
 }
 if(axis>375)text('报价次数',axis-2,16,'#c6c7d1','right',11)
}
function heatView(ctx){
 const {W,H,c,text,line,box}=ctx;
 const g=flowLayout(W),{start,left,right,axis,seconds,foot,dx}=g;
 const offset=S.drag?.grid?S.drag.offset||0:0;
 const end=offset<0?Math.min(flowRange()[1],g.end+seconds):g.end;
 S.flowDisplay={foot,seconds};
 syncFlowTools(g);
 const top=39,bottom=H-31;
 const cache=S.footHistory;
 const boundary=Math.ceil((flowRange()[1]-3600)/seconds)*seconds;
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
  const note=loading?' · 回补中':S.fill?.failed?' · 回补失败':S.fill?.ready===false?' · MT5 离线':'';
  const status=$('footStatus');
  status.textContent='有报价 '+occupied.size+'/'+g.count+' 列'+(g.count>occupied.size?' · 空 '+(g.count-occupied.size):'')+note;
  status.title=dt(start).slice(0,16)+' 至 '+dt(end).slice(0,16)+'，有报价的列可能只覆盖部分时段'
 }
 if(!Number.isFinite(lo)){
  $('hint').textContent=S.fill?.pending&&S.fill.ready?'正在从 MT5 回补逐笔报价…':cache?.failed?'扩展历史读取失败':cache&&!cache.ready?'正在读取本地足迹…':'本时段暂无'+(foot?'逐笔报价':'记录')+'，可点「最近记录」查看回放';
  $('tip').hidden=true;return
 }
 const span=Math.max(.1,hi-lo),pad=span*(foot ? .14 : .08);
 const increment=Math.max(1,Math.ceil(100*(span+2*pad)*(foot?15:4)/(bottom-top)));
 const {bars,profile}=flowBuckets(moves,start,end,seconds,increment,history);
 const x=i=>left+offset+(i+.5)*dx;
 const {y,tag}=scale(ctx,lo-pad,hi+pad,top,bottom,axis);
 Object.assign(g,{bars,profile,increment,x,y,dx,top,bottom,bands:[]});
 S.flowModel=g;
 const last=bars.findLast(b=>b.count)?.close??snaps.at(-1)[1][1][0][0];
 const interval=Math.max(1,Math.ceil((end-start>=86400?100:85)/dx));
 bars.forEach((b,i)=>{
  if(i%interval)return;
  line(x(i),top,x(i),bottom,'#313135',.8);
  text(seconds>=60?(end-start>=86400?dt(b.time).slice(5,16):hh(b.time)):tm(b.time),Math.max(38,x(i)),H-13,'#b2b4bb','center',11)
 });
 c.save();c.beginPath();c.rect(left,top,right-left,bottom-top);c.clip();
 if(!foot)drawDepth(ctx,snaps,g);
 else drawFootprint(ctx,g,false);
 if(S.bubbles)drawBubbles(ctx,g);
 if(foot&&dx>=numberWidth)drawFootprint(ctx,g,true);
 c.restore();
 if(S.profile)drawProfile(ctx,g,last);
 tag(last,'#ecc949');
 text(foot?'报价足迹   ↓ 下调  |  上调 ↑':'市场深度   卖盘 / 买盘',10,16,'#f1f2f6','left',13);
 if(right>420)text((seconds>=60?periodLabel(seconds):seconds+' 秒')+' / 列  ·  '+(foot?px(increment/100)+' 美元 / 格':snaps.length+' 帧'),234,16,INK);
 if(right>690){
  if(foot)text(cache?.failed?'扩展历史读取失败':cache&&!cache.ready?'读取历史中…':dx<numberWidth?'放大查看数字':'灰底 最密价   '+'金底 收盘价',470,16,'#d3c3ac');
  else{
   text('EMA 20',470,16,'#ff7fba');
   if(S.bubbles){text('● 上调偏多',546,16,'#53dbe0');text('● 下调偏多',640,16,'#fa7d84')}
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
 }
 $('tip').hidden=true;
 if(!pos)return;
 cross(ctx,pos,g.hover==null?pos.x:x(g.hover));
 if(!S.profile||pos.x<=right||pos.x>=axis)return;
 const price=lo-pad+(bottom-pos.y)*(span+2*pad)/(bottom-top);
 const key=Math.floor(price*100/increment);
 const bin=px(key*increment/100)+' – '+px((key+1)*increment/100);
 tooltip('tip',pos,[bin,'报价次数 '+(profile.get(key)||0)])
}
function quoteCvd(bars){
 let total=0;
 return bars.map(b=>{
  if(!b.count){total=0;return null}
  return total+=b.delta
 })
}
function drawCvd(ctx,g){
 const {W,H,text,line,box}=ctx;
 text('报价 CVD · 窗口起点归零，空列后重算',12,14,'#dddfe7');
 if(!g){$('subtip').hidden=true;return}
 const values=quoteCvd(g.bars),i=g.hover;
 const peak=Math.max(1,...values.map(Math.abs)),zero=H/2+9;
 const y=v=>zero-v/peak*Math.max(1,H/2-23);
 line(g.left,zero,g.axis,zero,'#85858b');
 for(const v of [peak,-peak])text(String(v),W-9,y(v),INK,'right',11);
 values.forEach((v,k)=>{
  if(v==null)return;
  const xx=g.x(k),prev=values[k-1];
  if(prev!=null)line(g.x(k-1),y(prev),xx,y(v),GOLD,1.7);
  if(k===i||prev==null||values[k+1]==null)box(xx-2,y(v)-2,4,4,GOLD)
 });
 const latest=values.findLast(v=>v!=null);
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
 if(S.panel==='cvd')return drawCvd(ctx,g);
 const counts=S.panel==='ticks',zero=counts?H-6:H/2+7;
 text(counts?'报价次数':'买价净变动次数  ·  上调 − 下调',12,14,'#dddfe7');
 text(W>510?'MT5 报价统计，非成交量':'非成交量',W-12,14,'#e2bf69','right');
 if(!g){$('subtip').hidden=true;return}
 const metric=b=>counts?b.count:b.delta;
 const peak=Math.max(1,...g.bars.map(b=>Math.abs(metric(b)))),height=Math.max(1,counts?H-36:H/2-30);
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
