'use strict';
// 所有阈值使用判定棒之前的波幅。主结构和内部结构独立计算方向。
const SMC_RULES={
 major:{radius:4,prominence:.65},
 internal:{radius:2,prominence:.35},
 margin:.10,body:.40,gap:.12,impulse:.60,displacement:.90,equal:.2
};
function swingPoint(bars,i,high,rule,atr){
 const k=i-rule.radius,field=high?2:3,p=bars[k][field];
 let left=0,right=0;
 for(let j=k-rule.radius;j<=i;j++){
  if(j===k)continue;
  const bar=bars[j];
  if(high?bar[field]>=p:bar[field]<=p)return null;
  const depth=high?p-bar[3]:bar[2]-p;
  if(j<k)left=Math.max(left,depth);
  else right=Math.max(right,depth)
 }
 if(Math.min(left,right)<rule.prominence*atr)return null;
 return {index:k,confirmed:i,high,p}
}
function detectGap(bars,i,atr){
 const first=bars[i-2],mid=bars[i-1],last=bars[i];
 const body=mid[4]-mid[1],up=body>0;
 const top=up?last[3]:first[3],bottom=up?first[2]:last[2];
 if(!body||Math.abs(body)<SMC_RULES.impulse*atr||top<=bottom||top-bottom<SMC_RULES.gap*atr)return null;
 return {index:i,top,bottom,name:'FVG',up}
}
// 检查从反向棒到突破棒的位移。若突破棒本身是缺口中棒，等待下一根确认。
function blockCandidate(bars,i,up,atr){
 const dir=up?1:-1;
 for(let j=i-1;j>=Math.max(0,i-10);j--){
  const [,open,top,bottom,close]=bars[j];
  if((close-open)*dir>=0)continue;
  if(dir*(bars[i][4]-(up?top:bottom))<SMC_RULES.displacement*atr)return null;
  if(bars.slice(j+1,i+1).some(b=>up?b[3]<=bottom:b[2]>=top))return null;
  return {anchor:j,breakIndex:i,top,bottom,name:'OB',up}
 }
 return null
}
function activeZones(zones,bars,limit,history=[]){
 const result=[];
 for(let i=zones.length-1;i>=0;i--){
  const z=zones[i],width=z.top-z.bottom;
  let firstTouch=null,filled=0,ended=null;
  for(let j=z.index+1;j<bars.length;j++){
   const depth=z.up?z.top-bars[j][3]:bars[j][2]-z.bottom;
   if(depth<0)continue;
   firstTouch??=j;
   filled=Math.min(1,Math.max(filled,depth/width));
   // FVG 首触即移除，OB 仍以影线触及远端为失效条件。
   if(z.name==='FVG'||filled>=1){ended=j;break}
  }
  const zone={...z,firstTouch,filled,ended};
  if(ended===null&&result.length<limit)result.push(zone);
  else history.push(zone)
 }
 return result.reverse()
}
function candleMetrics(bars,i,series){
  const [,,h,l,c]=bars[i],before=bars[i-1];
  const tr=before?Math.max(h-l,Math.abs(h-before[4]),Math.abs(l-before[4])):h-l;
  const w=bars.slice(Math.max(0,i-20),i+1),travel=w.slice(1).reduce((s,r,k)=>s+Math.abs(r[4]-w[k][4]),0);
  const roof=Math.max(...w.map(r=>r[2])),floor=Math.min(...w.map(r=>r[3]));
  return {tr,er:travel?Math.abs(c-w[0][4])/travel:0,
   atr:(series.slice(-13).reduce((s,e)=>s+e.tr,0)+tr)/Math.min(14,i+1),
   loc:roof===floor?0.5:(c-floor)/(roof-floor)}
}
function inspectStructure(bars,internal=false) {
 const events=[],gaps=[],blocks=[],pivots=[],series=[];
 const n=bars.length,rule=internal?SMC_RULES.internal:SMC_RULES.major;
 let peak=null,trough=null,bias=0,retest=null,pending=null;
 for(let i=0;i<n;i++){
  const [t,o,h,l,c]=bars[i];
  const priorATR=series.at(-1)?.atr||0;
  const add=(name,up,price,from)=>events.push({index:i,t,name,up,price,from});
  if(i>=2*rule.radius){
   for(const high of [true,false]){
    const point=swingPoint(bars,i,high,rule,series[i-rule.radius-1].atr);
    if(!point)continue;
    const prev=high?peak:trough;
    point.label=!prev?(high?'H':'L'):prev.p===point.p?(high?'EQH':'EQL'):
      (point.p>prev.p?'H':'L')+(high?'H':'L');
    pivots.push(point);
    if(high)peak=point;else trough=point
   }
  }
  const gap=i>=2?detectGap(bars,i,series[i-2].atr):null;
  if(gap)gaps.push(gap);
  if(pending&&gap?.up===pending.up&&(pending.up?l>pending.bottom:h<pending.top)){
   blocks.push({...pending,index:i})
  }
  pending=null;
  if(retest){
   const {level,dir,start}=retest;
   if(i-start>10||dir*(c-level)<=0)retest=null;
   else if(l<=level&&level<=h){
    add(dir>0?'回踩':'反抽',dir>0,level);
    retest=null
   }
  }
  for(const up of [true,false]){
   const anchor=up?peak:trough;
   if(!anchor||anchor.broken)continue;
   const level=anchor.p,dir=up?1:-1;
   const distance=dir*(c-level);
   const beyond=distance>0&&distance>=SMC_RULES.margin*priorATR;
   const strong=dir*(c-o)>=SMC_RULES.body*priorATR;
   if(beyond&&(strong||anchor.beyond)){
    anchor.broken=true;retest={level,dir,start:i};
    add(bias===-dir?'CHoCH':'BOS',up,level,anchor.confirmed);bias=dir;
    const candidate=blockCandidate(bars,i,up,priorATR);
    if(candidate&&!blocks.some(b=>b.anchor===candidate.anchor)){
     if(gaps.some(g=>g.index>=candidate.anchor+2&&g.up===up))blocks.push({...candidate,index:i});
     else pending=candidate
    }
   }else if(!anchor.swept&&(up?h>level:l<level)&&distance<0){
    anchor.swept=true;add(up?'扫前高':'扫前低',!up,level,anchor.confirmed)
   }
   anchor.beyond=beyond
  }
  series.push(candleMetrics(bars,i,series))
 }
 const history=[];
 const structure={events,pivots,series,bias,history,gaps:activeZones(gaps,bars,3,history),blocks:activeZones(blocks,bars,2,history),
  pools:liquidityPools(bars,pivots,series),retracement:swingRetracement(bars,pivots)};
 if(n<40)return structure;
 const w=bars.slice(-40),avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
 const close=w.map(r=>r[4]),mean=avg(close),slope=close.reduce((a,p,i)=>a+(p-mean)*(i-19.5),0)/5330;
 const base=i=>mean+slope*(i-19.5);
 const upper=Math.max(...w.map((r,i)=>r[2]-base(i))),lower=Math.min(...w.map((r,i)=>r[3]-base(i)));
 const {atr,er,loc}=series.at(-1);
 const overlap=avg(w.slice(-10).map((r,i)=>{
  const old=w[29+i];
  return Math.max(0,Math.min(r[2],old[2])-Math.max(r[3],old[3]))/Math.max(.00001,Math.max(r[2],old[2])-Math.min(r[3],old[3]))
 }));
 const up=slope>0,width=(upper-lower)/Math.max(.00001,atr);
 const run=w.slice(-3).every(r=>(r[4]-r[1])*(up?1:-1)>.6*atr);
 const micro=w.slice(-5).every((r,i)=>up?r[3]>=w[34+i][3]:r[2]<=w[34+i][2]);
 const trend=Math.abs(slope)*39>2*atr;
 const state=run?'尖峰':micro&&er>.52?'微型通道':er<.12&&overlap>.62?'极端震荡':
   trend&&er>.28?(width<3?'窄通道':width<5?'正常通道':'宽通道'):trend?'趋势型震荡':'交易区间';
 return {...structure,atr,er,loc,up,state,overlap,
  channel:[upper,lower].map(bound=>[base(0)+bound,base(39)+bound])}
}
// 仅在第二个极值确认时建立等高/等低。中间已经越过外沿的旧极值不复用。
function liquidityPools(bars,pivots,series){
 const pools=[];
 for(let i=0;i<pivots.length;i++){
  const b=pivots[i],sign=b.high?1:-1,field=b.high?2:3;
  const tolerance=SMC_RULES.equal*series[b.confirmed-1].atr;
  for(let j=i-1;j>=0;j--){
   const a=pivots[j];
   if(b.index-a.index>100)break;
   if(a.high!==b.high)continue;
   if(sign*(a.p-b.p)>tolerance)break;
   if(Math.abs(a.p-b.p)>tolerance)continue;
   const outer=Math.max(sign*a.p,sign*b.p);
   if(bars.slice(a.index+1,b.index).some(r=>sign*r[field]>outer))break;
   const last=pools.findLast(p=>p.high===b.high);
   if(last&&last.price===outer*sign&&(last.ended===null||last.ended>b.confirmed))break;
   let ended=null;
   for(let k=b.confirmed+1;k<bars.length;k++){
    if(sign*bars[k][field]>outer){ended=k;break}
   }
   pools.push({name:b.high?'EQH':'EQL',high:b.high,price:outer*sign,
    first:a.index,second:b.index,index:b.confirmed,ended,
    reclaimed:ended!==null&&sign*bars[ended][4]<outer});
   break
  }
 }
 return pools
}
function swingRetracement(bars,pivots){
 const end=pivots.at(-1);
 if(!end)return null;
 const begin=pivots.findLast(p=>p.index<end.index&&p.high!==end.high);
 if(!begin||pivots.at(-2)?.index===end.index)return null;
 const size=end.p-begin.p;
 if(end.high?size<=0:size>=0)return null;
 const depth=p=>Math.max(0,(end.p-p)/size);
 let deepest=0,ended=null;
 for(let i=end.index+1;i<bars.length;i++){
  deepest=Math.max(deepest,depth(bars[i][end.high?3:2]));
  if(deepest>=1){ended=i;break}
 }
 return {index:end.confirmed,beginIndex:begin.index,endIndex:end.index,up:end.high,begin:begin.p,end:end.p,
  ended,current:ended===null?depth(bars.at(-1)[4]):null,deepest,mid:end.p-size*.5,fib:end.p-size*.618}
}
function blockQuotes(rows,i){
 if(i==null||i<2)return '';
 const a=rows[i-2][5],b=rows[i-1][5]+rows[i][5];
 if(!Number.isFinite(a+b)||a+b===0)return '';
 return (typeof S!=='undefined'&&S.instrument?'突破三棒成交量 ':'突破三棒报价 ')+fmt(a+b,0)+' · 均衡度 '+fmt(100*Math.min(a,b)/Math.max(a,b),1)+'%'
}
// 只缓存已收盘的 OHLC。平移或回放改变截止点时，重新判定区域是否已回补。
let structureCache;
function chartStructure(bars,internal){
 const old=structureCache;
 if(old&&old.internal===internal&&old.bars.length===bars.length&&
    bars.every((r,i)=>old.bars[i].every((v,k)=>v===r[k])))return old.result;
 const result=inspectStructure(bars,internal);
 structureCache={internal,bars:bars.map(r=>r.slice(0,5)),result};
 return result
}
function structureLayers(m,mode,smc,fvg,ob){
 const recent=mode==='recent';
 return {
  events:smc?(recent?m.events.slice(-12):m.events):[],
  pivots:smc?(recent?m.pivots.slice(-16):m.pivots):[],
  active:[...(fvg?m.gaps:[]),...(ob?m.blocks:[])],
  past:recent?[]:m.history.filter(z=>z.ended===null&&(z.name==='OB'?ob:fvg))
 }
}
function drawFibBands(ctx,r,x,y,start,hover,tips){
 if(!r||r.ended!==null||r.endIndex<start)return [];
 const left=Math.max(0,x(r.beginIndex)),right=x(r.endIndex);
 const color=ctx.light?'#3477bd':'#83baff';
 const levels=[0,23.6,38.2,50,61.8,78.6,100].map(pct=>{
  const price=r.end+(r.begin-r.end)*pct/100;
  return {pct,price,yy:y(price)}
 });
 for(let i=0;i<levels.length;i++){
  const {yy,pct}=levels[i],next=levels[i+1];
  if(next)ctx.box(left,Math.min(yy,next.yy),right-left,Math.abs(next.yy-yy),color+(pct===50?'30':'0e'));
  if(pct===50||pct===61.8)ctx.line(left,yy,right,yy,color+'ba',1)
 }
 if(hover>=r.beginIndex&&hover<=r.endIndex){
  tips.push('已确认波段 · 回撤价位');
  for(const l of levels.slice(1,-1))tips.push(l.pct+'%  '+px(l.price))
 }
 return levels.slice(1,-1)
}
function displayedZones(m){
 const zones=[...(S.fvg?m.gaps:[]),...(S.ob?m.blocks:[])];
 if(S.ict)zones.push(...S.ict.selected.filter(ictEnabled));
 return zones
}
function paintStructure(ctx,data,x,y,right,top,bot,start,hover){
 const {line,box,c}=ctx;
 const zoneColor=z=>z.name==='MB'?(ctx.light?'#ac6200':'#efa126'):z.name==='Unicorn'?(ctx.light?'#a36700':'#ffd15c'):z.name==='IFVG'?(z.up?'#198ed4':'#ae59ca'):z.name==='BB'?(z.up?'#008d82':'#de7721'):
  ctx.light?(z.up?'#26c345':'#ff303a'):z.name==='OB'?GOLD:z.up?UP:DN;
 const known=data.length;
 if(!S.patterns||!known)return;
 const m=chartStructure(data,S.internal),detail=S.historyMode==='detail';
 const layers=structureLayers(m,S.historyMode,S.smc,S.fvg,S.ob);
 const events=layers.events.filter(e=>(e.name==='BOS'||e.name==='CHoCH')?S.layers.breaks!==false:S.layers.sweeps!==false);
 const pivots=S.layers.swings===false?[]:layers.pivots,past=layers.past;
 S.structure=m;S.analysisTime=data.at(-1)[0];
 const tips=[],pivotIndex=v=>S.layers.confirm?v.confirmed:v.index;
 const daily=S.page==='markets'?null:dailyContext(data);
 S.priorLevels=daily?.prior??null;
 S.ict=S.page==='markets'?null:ictView(data,m,S.internal,structureSeconds[S.tf],S.priorLevels);
 if(S.ict){
  S.ict.daily=daily.snapshot;
  S.ict.bars=data;
  // MB 仅保留最近一个，其余每类保留两个标签，优先显示当前视窗有交集的区域。
  const available=S.ict.extra.concat(S.ict.unicorns.filter(z=>z.ended===null));
  S.ict.selected=['IFVG','BB','Unicorn','MB'].flatMap(name=>{
   const overlaps=z=>Number(y(z.top)<=bot&&y(z.bottom)>=top);
   return available.filter(z=>z.name===name).sort((a,b)=>overlaps(a)-overlaps(b)).slice(-2)
  })
 }
 const active=displayedZones(m);
 S.sessions=S.layers.sessions?S.ict.sessions:[];
 const r=S.layers.premium?S.ict.range:m.retracement;
 c.save();c.beginPath();c.rect(0,top,right,bot-top);c.clip();
 drawSessions(ctx,S.sessions,x,top,bot,start,hover,tips);
 if(S.layers.premium)drawPremium(ctx,r,x,y,right,hover,tips);
 const fibLabels=S.layers.fib?drawFibBands(ctx,r,x,y,start,hover,tips):[];
 if(m.state&&S.channel)for(const [p,q] of m.channel)line(x(known-40),y(p),x(known-1),y(q),'#96bfea',1.2,[6,4]);
 const zones=[];
 let hoveredZone=null;
 for(const z of past){
  const xx=x(z.index),end=x(known-1),yy=y(z.top),h=y(z.bottom)-yy;
  if(yy>bot||yy+h<top)continue;
  const col=zoneColor(z);
  // 超出右侧标签数量的有效区域，悬停起点可展开。
  const span=clamp(4*S.dx,14,45);
  const hit=hover>=z.index&&S.mouse&&S.mouse.y>=yy-2&&S.mouse.y<=yy+h+2&&S.mouse.x>=xx-2&&S.mouse.x<=end+2&&
   (detail||S.mouse.x<=xx+span);
  if(hit&&!hoveredZone)hoveredZone=z;
  const focus=z.index===hover||z===hoveredZone;
  const alpha=focus?'cc':detail?'62':'54';
  if(ctx.light||detail||focus)box(xx,yy,end-xx,h,col+(focus?'55':ctx.light?(detail?'32':'20'):'0d'));
  if(ctx.light&&!focus)continue;
  const edgeEnd=detail||focus?end:Math.min(end,xx+span);
  for(const edge of [yy,yy+h])line(xx,edge,edgeEnd,edge,col+alpha,1,[3,4]);
  line(xx,yy,xx,yy+h,col+(focus?'ff':'90'),2);
 }
 for(const z of active){
  const xx=x(z.index),yy=y(z.top),h=y(z.bottom)-yy,col=zoneColor(z);
  if(yy>bot||yy+h<top)continue;
  if(hover>=z.index&&S.mouse&&S.mouse.y>=yy-2&&S.mouse.y<=yy+h+2)hoveredZone=z;
  box(xx,yy,right-xx,h,col+(z.name==='Unicorn'?'68':ctx.light?'40':'31'));
  if(z.firstTouch!==null){
   const touch=x(z.firstTouch),from=z.up?yy:yy+h*(1-z.filled);
   box(touch,from,right-touch,h*z.filled,ctx.light?'#ffffff88':'#0b101799');
   const boundary=z.up?from+h*z.filled:from;
   line(touch,boundary,right,boundary,col+'bd',1,[2,4])
  }
  for(const edge of [yy,yy+h])line(xx,edge,right,edge,col+(ctx.light?'55':'d0'),1.3,z.name==='OB'?[]:[6,4]);
  zones.push({target:clamp(yy+h/2,top,bot),col:ctx.light&&z.source==null&&z.name!=='Unicorn'?(z.up?'#148244':'#c72f42'):col,label:(z.name==='Unicorn'?'独角兽':z.name)+(z.up?' ↑':' ↓')})
 }
 paintLevels(ctx,m,data,x,y,top,bot,right,start,hover,zones,tips);
 for(const e of events){
  if(e.from==null||e.index<start)continue;
  line(x(e.from),y(e.price),x(e.index),y(e.price),(e.up?UP:DN)+(e.index===hover?'ff':'99'),1.2,[4,3])
 }
 for(const v of pivots){
  const i=pivotIndex(v);
  if(i<start)continue;
  const yy=y(v.p)+(S.layers.confirm?0:v.high?-7:7);
  const old=i!==hover&&v.confirmed<known-55;
  const w=old?3:5;
  box(x(i)-w/2,yy-w/2,w,w,(v.high?DN:UP)+(old?'85':'ff'))
 }
 c.restore();
 // 标签置于均线与水平线之上，图层本身仍保留在价格线下方。
 return (visible,extra,reserved)=>{
  c.save();c.beginPath();c.rect(0,top,right,bot-top);c.clip();
  const badge=(label,cx,cy,w,h,col,solid,size,quiet=false)=>{
   c.beginPath();c.roundRect(cx-w/2,cy-h/2,w,h,5);
   c.fillStyle=solid?col:ctx.light?'#ffffff':'#09131e';c.fill();
   if(!quiet){c.lineWidth=1.4;c.strokeStyle=solid?'#07111c':col;c.stroke()}
   c.font='bold '+size+'px "Segoe UI","Microsoft YaHei",sans-serif';
   c.fillStyle=solid?'#06101a':ctx.light&&col===UP?'#087653':ctx.light&&col===DN?'#bf1e34':col;c.textAlign='center';c.textBaseline='middle';
   c.fillText(label,cx,cy+.5,w-8)
  };
  // 区域按价格排序后双向挤开，窄区间也能标出真实中心。
  zones.sort((a,b)=>a.target-b.target);
  const step=Math.max(2,Math.min(27,(bot-top-24)/Math.max(1,zones.length-1)));
  let edge=top+12;
  for(const z of zones){z.pos=Math.max(edge,z.target);edge=z.pos+step}
  edge=bot-12;
  for(const z of zones.reverse()){
   z.pos=Math.min(edge,z.pos);edge=z.pos-step;
   line(right-70,z.target,right-59,z.pos,z.col,1.8);
   badge(z.label,right-31,z.pos,56,Math.min(z.small?19:22,step-1),z.col,false,Math.min(z.small?12:14,Math.max(9,step-4)))
  }
  const limit=right-(zones.length?72:2);
  const candles=visible.map((b,i)=>({x:x(known+extra-visible.length+i),top:y(b[2]),bottom:y(b[3])}));
  // 仅在波段确认后标回实际极值，回撤线仍从确认棒开始。
  if(S.layers.fib&&r&&r.ended===null&&r.endIndex>=start){
   const col=ctx.light?'#245bc7':'#79baff';
   line(x(r.beginIndex),y(r.begin),x(r.endIndex),y(r.end),col,1.8,[7,5]);
   for(const [i,p,name,high] of [[r.beginIndex,r.begin,'起点 100%',!r.up],[r.endIndex,r.end,'终点 0%',r.up]]){
    if(i<start)continue;
    const xx=x(i),yy=y(p),w=126,h=20;
    if(hover===i)tips.push(name+'  '+px(p)+' · '+dt(data[r.index][0]).slice(5,16)+' 确认');
    reserved.push({x:xx,y:yy,w:12,h:12});
    let best=null;
    for(const dy of [22,36,50,-24,-40])for(const dx of [0,-48,48]){
     const cx=clamp(xx+dx,w/2+2,limit-w/2),cy=yy+(high?-dy:dy);
     if(cy<top+11||cy>bot-11)continue;
     if(reserved.some(a=>Math.abs(cx-a.x)<(w+a.w)/2+2&&Math.abs(cy-a.y)<(h+a.h)/2+2))continue;
     const hits=candles.filter(b=>Math.abs(b.x-cx)<w/2+S.dx/2&&b.top<cy+12&&b.bottom>cy-12).length;
     if(!best||hits<best.hits)best={x:cx,y:cy,w,h,hits}
    }
    if(best){
     line(xx,yy,best.x,best.y,col,1);
     badge(name+'  '+px(p),best.x,best.y,w,h,col,false,12);
     reserved.push(best)
    }
    c.beginPath();c.arc(xx,yy,5,0,Math.PI*2);
    c.fillStyle=ctx.light?'#fff':'#09131e';c.fill();
    c.lineWidth=2;c.strokeStyle=col;c.stroke()
   }
  }
  if(hover>=0&&hover<known){
   const time=i=>dt(data[i][0]).slice(5,16);
   for(const e of events)if(e.index===hover)tips.push(e.name+(e.up?' ↑  ':' ↓  ')+px(e.price));
   for(const v of pivots)if(pivotIndex(v)===hover){
    tips.push(v.label+(v.high?' 摆动高点  ':' 摆动低点  ')+px(v.p));
    tips.push('极值 '+time(v.index)+' · 确认 '+time(v.confirmed))
   }
   for(const z of [...active,...past])if(z.index===hover||z===hoveredZone){
    const status=z.firstTouch===null||z.firstTouch>hover?'未触及':'首触 '+time(z.firstTouch);
    tips.push(z.name+(z.up?' ↑  ':' ↓  ')+px(z.bottom)+'–'+px(z.top));
    if(z.index!==hover)tips.push(time(z.index)+' 确认');
    tips.push(status);
    if(z.name==='Unicorn')tips.push(unicornDetail(z,time));
    if(z.source!=null){
     tips.push((z.name==='IFVG'?'原 FVG ':'原 OB ')+time(z.source)+' · 击穿 '+time(z.broken));
     if(z.change!=null)tips.push('扫取 '+time(z.sweep)+' · CHoCH '+time(z.change))
    }
    if(z.anchor!=null){
     tips.push('反向棒 '+time(z.anchor));
     const quotes=S.page==='markets'?'':blockQuotes(data,z.breakIndex);
     if(quotes)tips.push(quotes)
    }
   }
  }
  if(fibLabels.length){
   const left=x(r.beginIndex),w=112,h=16;
   const cx=left>w+6?left-w/2-4:Math.max(0,left)+w/2+4;
   for(const l of fibLabels){
    const cy=l.yy;
    if(cy<top+9||cy>bot-9||cx+w/2>limit)continue;
    if(reserved.some(a=>Math.abs(cx-a.x)<(w+a.w)/2+2&&Math.abs(cy-a.y)<(h+a.h)/2+1))continue;
    if(candles.some(b=>Math.abs(b.x-cx)<w/2+S.dx/2&&b.top<cy+9&&b.bottom>cy-9))continue;
    const col=ctx.light?'#355f87':'#a5c6eb';
    badge(l.pct+'%  '+px(l.price),cx,cy,w,h,col,false,11,true);
    reserved.push({x:cx,y:cy,w,h})
   }
  }
  if(S.smc){
   const placed=[],priority=e=>Number(e.name==='BOS'||e.name==='CHoCH');
   const recent=events.slice(-6).filter(e=>e.index>=known-60);
   const labeled=[];
   const rank=e=>Number(e.index===hover)*4+Number(recent.includes(e))*2+priority(e);
   for(const e of events.filter(e=>e.index>=start).reverse().sort((a,b)=>rank(b)-rank(a))){
    const xx=x(e.index),yy=y(e.price),col=e.up?UP:DN;
    if(xx<0||xx>right||yy<top||yy>bot)continue;
    const main=priority(e),old=!recent.includes(e)&&e.index!==hover;
    const w=main?(e.name==='BOS'?60:76):52,h=main?24:20;
    if(old){
     c.beginPath();c.arc(xx,yy,main?4:3,0,Math.PI*2);
     c.fillStyle=col+'cd';c.fill();c.strokeStyle='#081019';c.lineWidth=1;c.stroke();
     if(!detail&&(!main||S.dx<5||labeled.some(tx=>Math.abs(xx-tx)<90)))continue
    }else line(xx-10,yy,xx+10,yy,col,main?2.5:1.6);
    search: for(const offset of (main?[0,-36,36]:[0])){
     const cx=clamp(xx+offset,w/2+2,limit-w/2);
     for(const shift of [28,-28,44,-44,60,-60,76,-76,92,-92]){
      const cy=yy+(e.up?-shift:shift);
      if(cy<top+h/2+2||cy>bot-h/2-2)continue;
      if(reserved.some(p=>Math.abs(cx-p.x)<(w+p.w)/2+3&&Math.abs(cy-p.y)<(h+p.h)/2+3))continue;
      if(placed.some(p=>Math.abs(cx-p.x)<(w+p.w)/2+5&&Math.abs(cy-p.y)<(h+p.h)/2+5))continue;
      if(candles.some(b=>Math.abs(b.x-cx)<w/2+S.dx/2&&b.top<cy+h/2+4&&b.bottom>cy-h/2-4))continue;
      labeled.push(xx);
      placed.push({x:cx,y:cy,w,h,col,main,old,label:main?e.name+(e.up?' ↑':' ↓'):e.name});
      line(xx,yy,cx,cy,col+(old?'76':'ff'),main?1.6:1,[3,2]);
      break search;
     }
    }
   }
   for(const v of pivots.slice(detail?0:-8).reverse()){
    const i=pivotIndex(v),xx=x(i),col=v.high?DN:UP;
    if(i<start||xx<16||xx>limit-16||(S.dx<5&&hover!==i))continue;
    for(const shift of [15,30,45]){
     const yy=y(v.p)+(v.high?-shift:shift);
     if(yy<top+9||yy>bot-9)continue;
     if([...placed,...reserved].some(p=>Math.abs(xx-p.x)<p.w/2+18&&Math.abs(yy-p.y)<p.h/2+10))continue;
     if(candles.some(b=>Math.abs(b.x-xx)<16+S.dx/2&&b.top<yy+9&&b.bottom>yy-9))continue;
     placed.push({x:xx,y:yy,w:34,h:16,col,label:v.label,old:true,pivot:true});
     break
    }
   }
   for(const p of placed){
    if(p.old&&!p.pivot)c.globalAlpha=detail ? .82 : .74;
    badge(p.label,p.x,p.y,p.w,p.h,p.col,p.main&&!p.old,p.main&&!p.old?14:12,p.pivot||p.old&&!detail);
    c.globalAlpha=1
   }
  }
  c.restore();
  return tips
 }
}
const structureSeconds={M1:60,M5:300,M15:900,H1:3600,H4:14400,D1:86400};
const structureFrames={key:'',rows:{},timer:null};
function alignedBars(rows,tf,cutoff,mt){
 // MT5 最后一根仍在形成。归档按名义收盘时刻截取。
 const closed=mt?rows.slice(0,-1):rows;
 return closed.filter(r=>r[0]+structureSeconds[tf]<=cutoff).slice(-200)
}
function frameBiases(m){
 const replay=!!S.review,mt=!replay&&!!S.gold.rows?.length,offset=mt?S.offset||0:0;
 const cutoff=S.analysisTime+offset+structureSeconds[S.tf];
 const asOf=cutoff-offset-1;
 const key=[S.tf,cutoff,replay,mt,offset,S.internal].join('/');
 const frames=structureFrames,periods=['M1','M5','M15','H1'],internal=S.internal;
 if(key!==frames.key){
  clearTimeout(frames.timer);frames.key=key;frames.rows={};
  const others=periods.filter(tf=>tf!==S.tf);
  frames.timer=setTimeout(async()=>{
   await Promise.all(others.map(async tf=>{
    let entry=null;
    try{
     const response=replay?await reviewCandles(tf,cutoff,200):await get(mt?'state?tf='+tf:'bars?tf='+tf+'&size=200&until='+(cutoff-structureSeconds[tf]));
     const rows=alignedBars(mt?response.gold.rows:response.rows,tf,cutoff,mt);
     if(rows.length>=40&&(replay||mt||cutoff<response.last+2*structureSeconds[tf])){
      entry={bias:inspectStructure(rows,internal).bias,time:rows.at(-1)[0]-offset,
       midnight:tf==='M15'?nyMidnightOpen(rows,asOf,offset):null}
     }
    }catch{ /* 不混用归档和 MT5 */ }
    if(key===frames.key)frames.rows[tf]=entry
   }));
   if(key===frames.key&&S.page==='analysis'&&S.structure?.state)insights()
  },160)
 }
 return '<div class="facts frameBiases">'+periods.map(tf=>{
  const r=tf===S.tf?{bias:m.bias,time:S.analysisTime}:frames.rows[tf];
  const label=r===undefined?'…':!r?'缺数据':r.bias>0?'↑ 多头':r.bias<0?'↓ 空头':'未定';
  return '<div title="'+(r?'末根开盘 '+dt(r.time).slice(0,16):'')+'"><small>'+tf+'</small><b class="'+
    (r?.bias>0?'up':r?.bias<0?'down':'muted')+'">'+label+'</b></div>'
 }).join('')+'</div>'
}
function zoneList(m){
 const zones=displayedZones(m).sort((a,b)=>b.index-a.index);
 const time=i=>dt(S.rows[S.eventOffset+i][0]).slice(5,16);
 let html='<h3>有效区域 <small>按影线计算触及深度</small></h3>';
 if(!zones.length)return html+'<div class="empty">暂无有效区域</div>';
 for(const z of zones){
  const status=z.firstTouch===null?'未触及':(z.firstTouch===m.series.length-1?'首触 ':'已触及 ')+Math.floor(z.filled*100)+'%';
  const quotes=z.breakIndex==null?'':blockQuotes(S.rows,S.eventOffset+z.breakIndex);
  const title='确认 '+time(z.index)+(z.name==='Unicorn'?' · '+unicornDetail(z,time):'')+(z.source!=null?' · 原区域 '+time(z.source)+' · 击穿 '+time(z.broken):'')+(z.anchor!=null?' · 反向棒 '+time(z.anchor):'')+(z.firstTouch!==null?' · 首触 '+time(z.firstTouch):'')+(quotes?' · '+quotes:'');
  html+='<div class="event" title="'+title+'"><b class="'+(z.up?'up':'down')+'">'+(z.name==='Unicorn'?'独角兽':z.name)+(z.up?'↑':'↓')+'</b><small>'+status+'</small><span>'+px(z.bottom)+'–'+px(z.top)+'</span></div>'
 }
 return html
}
function insights(){
 const m=S.structure,box=$('insights');
 if(!m?.state){box.innerHTML='<div class="empty">至少需要 40 根已收盘 K 线</div>';return}
 const trend=m.state.includes('区间')||m.state==='极端震荡'?'':m.up?'上行 · ':'下行 · ';
 const metric=(name,v)=>'<div><small>'+name+'</small><b>'+v+'</b></div>';
 let html='<h3>价格行为 · '+S.tf+'<small>已收盘 · '+(S.internal?'内部结构':'主结构')+'</small></h3><div class="section"><strong class="gold">'+trend+m.state+'</strong>'+
 '<div class="facts">'+metric('效率 ER20',fmt(m.er,3))+metric('波幅 ATR14',px(m.atr))+metric('重叠率',fmt(m.overlap*100,1)+'%')+'</div>'+
 '<p>末根开盘 '+dt(S.analysisTime).slice(0,16)+' · 近 40 根回归通道</p>'+frameBiases(m)+'</div>'+chartBiasPanel()+layerSummary(m)+zoneList(m);
 html+='<h3>结构事件 <small>确认棒开盘时间</small></h3>';
 const retests=[...S.ict.visible,...S.ict.unicorns].filter(z=>ictEnabled(z)&&z.firstTouch!=null).map(z=>({
  name:(z.name==='Unicorn'?'独角兽':z.name)+' 回测',index:z.firstTouch,up:z.up,price:z.up?z.top:z.bottom
 }));
 const unicorns=S.layers.unicorn?S.ict.unicorns.flatMap(z=>{
  const price=z.up?z.top:z.bottom;
  const events=[{name:'独角兽确认',index:z.index,up:z.up,price}];
  if(z.ended!=null)events.push({name:'独角兽失效',index:z.ended,up:z.up,price:z.up?z.bottom:z.top});
  return events
 }):[];
 for(const e of [...unicorns,...m.events,...retests].sort((a,b)=>b.index-a.index).slice(0,7)){
  html+='<div class="event"><span class="muted">'+dt(S.rows[S.eventOffset+e.index][0]).slice(5,16)+'</span><b class="'+(e.up?'up':'down')+'">'+(e.up?'↑ ':'↓ ')+e.name+'</b><span>'+px(e.price)+'</span></div>'
 }
 html+='<div class="section"><small>BOS 结构突破 · CHoCH 方向改变</small><p>主结构左右各 4 根，内部结构各 2 根。收盘越界至少 0.1 ATR，需同向实体或连续两次越界。FVG 过滤小缺口和弱动能。OB 需强位移和同向 FVG，无法确认真实委托。</p></div>';
 box.innerHTML=html
}

// Compare closed paths by Pearson correlation without scoring subsequent returns.
async function similarHistory(){
 if(!S.structure?.state){notify('请先加载至少 40 根已收盘 K 线');return}
 const tf=S.tf,end=S.eventOffset+S.structure.series.length;
 const sample=S.rows.slice(end-20,end);
 const until=sample[0][0]+(S.gold.rows?.length?S.offset||0:0)-1;
 const date=b=>dt(b[0]).slice(0,16);
 const norm=bars=>{
  const mean=bars.reduce((a,b)=>a+b[4],0)/bars.length;
  const dev=bars.map(b=>b[4]-mean),length=Math.hypot(...dev);
  return length>1e-8?dev.map(v=>v/length):null
 };
 const target=norm(sample);
 if(!target){notify('样本收盘价没有波动');return}
 try{
  const {rows}=S.review?await reviewCandles(tf,sample[0][0]):await get('bars?tf='+tf+'&size=2000&until='+until);
  if(S.page!=='analysis'||S.tf!==tf||$('modal').open)return;
  const matches=[],best=[];
  for(let i=19;i<rows.length;i++){
   const z=norm(rows.slice(i-19,i+1));
   if(z)matches.push({i,r:z.reduce((s,v,j)=>s+v*target[j],0)})
  }
  for(const m of matches.sort((a,b)=>b.r-a.r)){
   if(best.every(b=>Math.abs(m.i-b.i)>=20))best.push(m);
   if(best.length===5)break
  }
  dialog('历史相似形态 · '+tf,'<p>样本 '+date(sample[0])+' — '+date(sample.at(-1))+'</p>'+
   '<p>在样本之前的本地历史中比较 '+matches.length+' 个窗口。按 20 根收盘价的相关系数排序，结果互不重叠。</p>'+
   (best.map(({i,r})=>'<div class="line"><label>'+date(rows[i-19])+' — '+date(rows[i])+'</label><b class="gold">'+fmt(r,3)+'</b></div>').join('')||'<p>此前没有足够的历史数据。</p>')+
   '<p>历史时间沿用本地文件。相关系数仅衡量形状相似程度，未计算后续收益。</p>')
 }catch{notify('历史形态读取失败')}
}
