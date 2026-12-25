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
// D1 只使用当前经纪商交易日之前已结束的日线。
function dailySnapshot(daily,day){
 const closed=daily.filter(b=>b[0]+daySeconds<=day).slice(-200);
 const prev=closed.at(-1),before=closed.at(-2);
 if(!prev||day-prev[0]>7*daySeconds)return null;
 const up=before&&prev[2]>before[2],down=before&&prev[3]<before[3];
 return {prev,closed,bias:closed.length>=40?inspectStructure(closed).bias:null,
  sweep:!before?'—':up&&down?'双侧越界':up?'越过前高':down?'越过前低':'区间内',
  location:prev[2]>prev[3]?(prev[4]-prev[3])/(prev[2]-prev[3]):null}
}
function dailyContext(rows){
 const replay=!!S.review,live=!replay&&!!S.gold.rows?.length;
 const offset=live||replay?S.offset||0:0;
 const day=Math.floor((rows.at(-1)[0]+offset)/daySeconds)*daySeconds;
 const key=[replay?'replay':live?'mt':'archive',day,offset].join('/');
 const cached=dailyCache.get(key);
 if(cached?.rows?.length===0&&Date.now()-cached.started>30000)dailyCache.delete(key);
 if(!dailyCache.has(key)){
  if(dailyCache.size>=12)dailyCache.delete(dailyCache.keys().next().value);
  const entry={rows:null,started:Date.now()};
  dailyCache.set(key,entry);
  (replay?reviewCandles('D1',day-offset,200):get(live?'state?tf=D1':'bars?tf=D1&size=200&until='+(day-1)))
   .then(r=>{
    entry.rows=live?r.gold.rows.slice(0,-1):r.rows;
    if(replay)for(const row of entry.rows)row[0]+=offset;
    entry.snapshot=dailySnapshot(entry.rows,day)
   })
   .catch(()=>{entry.rows=[]})
   .finally(()=>{
    if(S.patterns)draw()
   })
 }
 const {snapshot,rows:daily}=dailyCache.get(key);
 return {snapshot,prior:daily?priorLevels(daily,rows,offset):null}
}

// 只取同一纽约日期、恰在 00:00 开盘的已收盘棒。缺棒时不借用相邻价格。
const nyClock=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',year:'numeric',
 month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function nyMidnightOpen(rows,stamp,offset=0){
 const target=nyClock.format(stamp*1000).slice(0,-5)+'00:00';
 for(let i=rows.length-1;i>=0;i--){
  const t=rows[i][0]-offset;
  if(t<stamp-25*3600)break;
  if(t<=stamp&&t%3600===0&&nyClock.format(t*1000)===target)return rows[i][1]
 }
 return null
}
function biasPanel(snapshot,prior,view,bar,midnight,tf,showUnicorn=true){
 const close=bar[4],prev=snapshot?.prev,loc=snapshot?.location,bias=snapshot?.bias;
 const heading=bias==null?(prior===null?'读取日线中':'日线不足'):bias>0?'↑ 多头':bias<0?'↓ 空头':'未定';
 const pos=!prev?'—':close>prev[2]?'昨高上方':close<prev[3]?'昨低下方':
  close===(prev[2]+prev[3])/2?'昨区间中点':close>(prev[2]+prev[3])/2?'昨区间上半':'昨区间下半';
 const levels=[...view.levels,...(prior||[]).filter(p=>!p.broken).map(p=>({...p,high:p.name.endsWith('高')}))];
 const nearest=high=>{
  const sign=high?1:-1;
  let best;
  for(const p of levels){
   if(p.high!==high||sign*(p.price-close)<=0)continue;
   if(!best||sign*(p.price-best.price)<0)best=p
  }
  return best?best.name+' '+px(best.price):'—'
 };
 const items=[
  ['昨日越界',snapshot?.sweep??'—'],
  ['昨收位置',loc==null?'—':(loc===.5?'中点':loc>.5?'上半':'下半')+' '+fmt(loc*100,1)+'%'],
  [tf+' 收盘',pos],
  ['纽约零点',midnight==null?'—':(close===midnight?'平于 ':close>midnight?'高于 ':'低于 ')+px(midnight)],
  ['上方未扫',nearest(true)],['下方未扫',nearest(false)]
 ];
 if(showUnicorn){
  const z=view.unicorns.findLast(u=>u.ended===null);
  items.push(['独角兽',!z?'暂无有效区':(z.up?'↑ ':'↓ ')+(z.firstTouch==null?'待回踩':'已回踩')])
 }
 const title='日内偏向 · Daily Bias',direction='D1 '+heading;
 const html='<h3 title="按最近一次已确认的日线主结构突破判断方向">'+title+
  '<small class="'+(bias>0?'up':bias<0?'down':'muted')+'">'+direction+'</small></h3>'+
  '<div class="biasFacts">'+items.map(([k,v])=>'<div><small>'+k+'</small><b>'+v+'</b></div>').join('')+'</div>';
 return {html,text:[title,direction,...items.map(pair=>pair.join(' '))].join(' · ')}
}
function chartBiasPanel(){
 if(S.tf==='D1')return '';
 const v=S.ict,bar=v.bars.at(-1);
 const asOf=bar[0]+structureSeconds[S.tf]-1;
 const midnight=nyMidnightOpen(v.bars,asOf)??structureFrames.rows.M15?.midnight;
 return biasPanel(v.daily,S.priorLevels,v,bar,midnight,S.tf,S.layers.unicorn).html
}

// Compute 08:00 local from the same day's UTC noon. DST changes precede the session.
function sessionShift(rule,t){
 const day=Math.floor(t/daySeconds);
 if(rule.day!==day){
  rule.format??=new Intl.DateTimeFormat('en-GB',{timeZone:rule.zone,hour:'2-digit',hourCycle:'h23'});
  rule.shift=(20-Number(rule.format.format(new Date((day*daySeconds+43200)*1000))))*3600;
  rule.day=day
 }
 return rule.shift
}
const sessionRules=[
 {name:'伦敦',zone:'Europe/London',color:'#9565d4'},
 {name:'纽约',zone:'America/New_York',color:'#d08a31'}
];
function sessionRanges(rows,seconds){
 if(seconds>3600)return [];
 const ranges=[];
 for(const rule of sessionRules){
  let range;
  for(let i=0;i<rows.length;i++){
   const [t,,h,l]=rows[i],shift=sessionShift(rule,t);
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
  unicorn:S.layers.unicorn?flips('Unicorn'):'BB ∩ FVG',
  mitigation:S.layers.mitigation?flips('MB'):'最近 1 个',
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
