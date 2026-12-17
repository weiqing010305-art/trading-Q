'use strict';
const daySeconds=86400;
function priorLevels(daily,rows,offset){
 const day=Math.floor((rows.at(-1)[0]+offset)/daySeconds)*daySeconds;
 const monday=day-((day/daySeconds+3)%7)*daySeconds;
 const closed=daily.filter(b=>b[0]<day);
 const previous=closed.at(-1);
 if(!previous||day-previous[0]>7*daySeconds)return [];
 const week=closed.filter(b=>b[0]>=monday-7*daySeconds&&b[0]<monday);
 const levels=[];
 for(const [name,period,from] of [['昨',[previous],day],['周',week,monday]]){
  if(!period.length)continue;
  const index=rows.findIndex(b=>b[0]+offset>=from);
  const observed=[...closed.filter(b=>b[0]>=from),...rows.slice(index)];
  for(const high of [true,false]){
   const field=high?2:3,sign=high?1:-1;
   const price=sign*Math.max(...period.map(b=>sign*b[field]));
   const broken=observed.some(b=>sign*(b[field]-price)>0);
   levels.push({name:(name==='周'?'上周':name)+(high?'高':'低'),price,index,broken})
  }
 }
 return levels
}
// 独立缓存实时和归档日线。对齐使用经纪商原始日界，回放不得借用实时数据。
const dailyCache=new Map();
function dailyContext(rows){
 const live=S.page!=='replay'&&!!S.gold.rows?.length;
 const offset=live?S.offset||0:0;
 const day=Math.floor((rows.at(-1)[0]+offset)/daySeconds)*daySeconds;
 const key=(live?'mt':'archive')+day;
 const cached=dailyCache.get(key);
 if(cached?.rows?.length===0&&Date.now()-cached.started>30000)dailyCache.delete(key);
 if(!dailyCache.has(key)){
  if(dailyCache.size>=12)dailyCache.delete(dailyCache.keys().next().value);
  const entry={rows:null,started:Date.now()};
  dailyCache.set(key,entry);
  get(live?'state?tf=D1':'bars?tf=D1&size=24&until='+(day-1))
   .then(r=>{entry.rows=live?r.gold.rows.slice(0,-1):r.rows})
   .catch(()=>{entry.rows=[]})
   .finally(()=>{
    if(S.patterns&&(S.layers.previous||S.layers.liquidity))draw()
   })
 }
 const daily=dailyCache.get(key).rows;
 return daily?priorLevels(daily,rows,offset):null
}

// 固定图表时间 (UTC+8)。跨午夜的纽约时段按开始日归组。
const sessionRules=[
 {name:'伦敦',hour:16,color:'#9565d4'},
 {name:'纽约',hour:21,color:'#d08a31'}
];
function sessionRanges(rows,seconds){
 if(seconds>3600)return [];
 const ranges=[];
 for(const rule of sessionRules){
  let range;
  for(let i=0;i<rows.length;i++){
   const [t,,h,l]=rows[i],shift=(rule.hour-8)*3600;
   const open=Math.floor((t-shift)/daySeconds)*daySeconds+shift;
   if(t>=open+9*3600)continue;
   if(range?.open!==open){
    range={...rule,open,index:i,partial:t!==open,points:[]};
    ranges.push(range)
   }
   const prev=range.points.at(-1);
   range.points.push({high:Math.max(h,prev?.high??h),low:Math.min(l,prev?.low??l)});
   range.end=i
  }
 }
 return ranges
}
function drawSessions(ctx,ranges,x,top,bot,start,hover,tips){
 for(const r of ranges){
  if(r.end<start)continue;
  const left=Math.max(0,x(r.index)-S.dx/2),right=x(r.end)+S.dx/2;
  const base=bot-(r.name==='伦敦'?19:3);
  ctx.box(left,top,right-left,bot-top,r.color+(ctx.light?'16':'20'));
  ctx.line(left,base,right,base,r.color,3);
  if(right-left>44)ctx.text(r.name,left+4,base-8,ctx.light?'#42495c':'#c6d1e0','left',11,'Microsoft YaHei');
  if(hover>=r.index&&hover<=r.end){
   const p=r.points[hover-r.index];
   tips.push(r.name+(r.partial?' · 局部':'')+'  '+px(p.low)+'–'+px(p.high))
  }
 }
}
function paintLevels(ctx,m,rows,x,y,top,bot,right,start,hover,zones,tips){
 const {line,light}=ctx;
 const label=(index,price,col,name,pattern)=>{
  const yy=y(price);
  if(yy<top||yy>bot)return;
  line(Math.max(0,x(index)),yy,right-60,yy,col+'aa',1.2,pattern);
  zones.push({target:yy,col,label:name,small:true});
 };
 const taken=S.ict?paintIctLevels(S.ict,label,rows,y,hover,tips):new Set();
 const poolColor=light?'#6c47ae':'#bf9fff';
 if(S.layers.pools){
  for(const p of m.pools){
   const end=p.ended??rows.length-1;
   if(end<start)continue;
   const yy=y(p.price);
   if(p.ended===null){
    if(!taken.has(p.name+'@'+p.price))label(p.index,p.price,poolColor,p.name,[3,3])
   }else if(S.historyMode!=='recent'||end>=rows.length-60){
    line(x(p.index),yy,x(end),yy,poolColor+'a0',1,[3,3]);
    line(x(end)-3,yy-3,x(end)+3,yy+3,poolColor,1.5);
    line(x(end)-3,yy+3,x(end)+3,yy-3,poolColor,1.5)
   }else continue;
   if(hover===p.index||hover===p.ended||
    (hover>p.index&&hover<end+1&&Math.abs(S.mouse?.y-yy)<6)){
    tips.push(p.name+' '+px(p.price)+' · '+(hover===p.ended?(p.reclaimed?'扫后收回':'已越界'):'已确认'))
   }
  }
 }
 const r=S.layers.premium?S.ict.range:m.retracement;
 if(S.layers.fib&&r){
  const color=light?'#146f83':'#6bc6db';
  if(r.ended===null){
   if(!S.layers.premium)label(r.index,r.mid,color,'50%',[6,4]);
   label(r.index,r.fib,color,'61.8%',[6,4])
  }else if(r.ended>r.index&&r.ended>=start){
   for(const price of [r.mid,r.fib])line(x(r.index),y(price),x(r.ended),y(price),color+'80',1,[6,4])
  }
  if(hover>=r.index&&hover<rows.length&&(r.ended===null||hover<r.ended)){
   const depth=(r.end-rows[hover][4])/(r.end-r.begin);
   tips.push('收盘回撤 '+fmt(100*Math.max(0,depth),1)+'%')
  }else if(hover===r.ended&&hover>=r.index)tips.push('回撤触及起点 · 波段已失效')
 }
 if(S.layers.previous)for(const p of S.priorLevels||[]){
  if(taken.has(p.name+'@'+p.price))continue;
  const color=light?'#966015':'#f1bd6b';
  label(p.index,p.price,color,p.name+(p.broken?' ×':''),p.broken?[2,5]:[8,3])
 }
 if(smcMenu.matches(':popover-open'))showLayerState(m,start,rows.length,y,top,bot)
}
function showLayerState(m,start,count,y,top,bot){
 const visible=price=>y(price)>=top&&y(price)<=bot;
 const totals=(prices,inView=visible)=>{
  const shown=prices.filter(inView).length;
  return shown===prices.length?shown+' 条可见':shown+' 条可见 · '+(prices.length-shown)+' 条图外'
 };
 const pools=m.pools.filter(p=>p.ended===null);
 const r=S.layers.premium?S.ict.range:m.retracement;
 const {range,groups,selected}=S.ict;
 const flips=name=>totals(selected.filter(z=>z.name===name),z=>y(z.top)<=bot&&y(z.bottom)>=top);
 const statuses={
  premium:!S.layers.premium?'Premium / Discount':range?'EQ '+px(range.mid):'等待完整区间',
  ifvg:S.layers.ifvg?flips('IFVG'):'IFVG',
  breaker:S.layers.breaker?flips('BB'):'BB',
  liquidity:S.layers.liquidity?totals(groups.map(g=>g.price)):'BSL / SSL',
  swings:'HH · HL · LH · LL',breaks:'BOS · CHoCH',sweeps:'扫取 · 回踩',
  fvg:'FVG',ob:'OB',
  pools:!S.layers.pools?'EQH · EQL':pools.length?totals(pools.map(p=>p.price)):'暂无未扫价位',
  previous:!S.layers.previous?'MT5 日线':!S.priorLevels?'读取日线中':S.priorLevels.length?totals(S.priorLevels.map(l=>l.price)):'日线不足',
  fib:!S.layers.fib?'斐波那契分区':!r?'等待摆动点':r.ended!==null?'波段已失效':r.endIndex<start?'波段在图外':'6 个回撤区间',
  sessions:!S.layers.sessions?'伦敦 · 纽约':structureSeconds[S.tf]>3600?'仅 H1 及以下':S.sessions.filter(r=>r.end>=start).length+' 段可见'
 };
 const set=(el,value)=>{if(el.textContent!==value)el.textContent=value};
 set($('smcLayerState'),S.tf+' · '+count+' 根已收盘');
 for(const input of smcMenu.querySelectorAll('input'))set(input.nextElementSibling,statuses[input.value])
}
function layerSummary(m){
 const rows=[];
 const item=(name,desc,value)=>rows.push('<div class="event"><b>'+name+'</b><small>'+desc+'</small><span>'+value+'</span></div>');
 const {range,groups}=S.ict;
 if(S.layers.premium){
  if(range){
   const close=S.rows[S.eventOffset+m.series.length-1][4];
   const loc=(close-Math.min(range.begin,range.end))/Math.abs(range.end-range.begin);
   item(loc<0||loc>1?'区间外':loc===.5?'均衡':loc>.5?'溢价区':'折价区','EQ '+px(range.mid),fmt(loc*100,1)+'%')
  }else item('溢价 / 折价','等待强弱端点确认','—')
 }
 if(S.layers.liquidity)for(const g of groups){
  item(g.name,[...new Set(g.sources.map(p=>p.name))].join(' · '),px(g.price))
 }
 if(S.layers.pools){
  const open=m.pools.filter(p=>p.ended===null&&!(S.layers.liquidity&&groups.some(g=>g.sources.some(s=>s.name===p.name&&s.price===p.price))));
  for(const p of open.slice(-4).reverse())item(p.name,p.high?'等高 · 未扫':'等低 · 未扫',px(p.price));
  const last=m.pools.filter(p=>p.ended!==null).sort((a,b)=>b.ended-a.ended)[0];
  if(last)item(last.name,(last.reclaimed?'扫后收回 ':'越界 ')+dt(S.rows[S.eventOffset+last.ended][0]).slice(5,16),px(last.price))
 }
 if(S.layers.fib){
  const r=S.layers.premium?range:m.retracement;
  if(r&&r.ended!==null)item('波段已失效','触及起点',px(r.begin));
  else if(r){
   item(r.up?'上行回撤':'下行回撤',px(r.begin)+' → '+px(r.end),fmt(100*r.current,1)+'%');
   item('最深回撤','按影线',fmt(100*r.deepest,1)+'%')
  }else item('回撤','等待一对反向摆动点','—')
 }
 if(S.layers.previous){
  if(!S.priorLevels?.length)item('前期高低',S.priorLevels?'日线不足':'加载中','—');
  for(const l of S.priorLevels||[])item(l.name,l.broken?'已越界':'未见越界',px(l.price))
 }
 if(S.layers.sessions){
  if(structureSeconds[S.tf]>3600)item('交易时段','请切换到 H1 或更小周期','—');
  else for(const r of S.sessions.filter(s=>s.end===m.series.length-1)){
   const p=r.points.at(-1);
   item(r.name,r.partial?'局部高低':'时段高低',px(p.low)+'–'+px(p.high))
  }
 }
 return rows.length?'<h3>结构图层 <small>截至末根收盘</small></h3>'+rows.join(''):''
}
