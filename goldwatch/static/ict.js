'use strict';
// 此模块只接收已收盘前缀。所有 index 均为确认棒，source 为原区域确认棒。
const ICT_RULES={inversionMargin:.10,breakerWindow:5,mergeATR:.2,perSide:3};

// 只看击穿时已确认的摆动。原多头 OB 要出现更低的高点，空头则反之。
function failedSwing(rows,pivots,z,broken){
 const high=z.up,field=high?2:3,dir=high?1:-1;
 const last=pivots.findLast(p=>p.high===high&&p.confirmed<=broken);
 if(!last||last.index<=z.index)return false;
 const prior=pivots.findLast(p=>p.high===high&&p.index<last.index);
 if(!prior||prior.index<z.index||dir*(last.p-prior.p)>=0)return false;
 for(let i=prior.index+1;i<=broken;i++)if(dir*(rows[i][field]-prior.p)>0)return false;
 return true
}

function reverseZones(rows,m){
 const result=[],events=m.events;
 const changes=events.filter(e=>e.name==='CHoCH');
 const sweeps=events.filter(e=>e.name==='扫前高'||e.name==='扫前低');
 for(const z of [...m.gaps,...m.blocks,...m.history]){
  if(z.ended===null)continue;
  const gap=z.name==='FVG',up=!z.up,dir=up?1:-1;
  const far=up?z.top:z.bottom,near=up?z.bottom:z.top;
  let broken=null;
  for(let i=z.ended;i<rows.length;i++){
   const move=dir*(rows[i][4]-far);
   if(move>0&&(!gap||move>=ICT_RULES.inversionMargin*m.series[i-1].atr)){broken=i;break}
  }
  if(broken===null)continue;
  let index=broken,sweep=null,change=null;
  if(!gap){
   // 多头 OB 转空需扫高，空头 OB 转多需扫低。首次击穿后不重复尝试。
   sweep=sweeps.findLast(e=>e.up===up&&e.index>z.index&&e.index<=broken)?.index;
   if(sweep==null){
    if(!failedSwing(rows,m.pivots||[],z,broken))continue
   }else{
    const shift=changes.findLast(e=>e.index<=broken);
    const event=shift?.up===up&&shift.index>z.index?shift:changes.find(e=>e.index>broken);
    if(!event||event.up!==up||Math.abs(event.index-broken)>ICT_RULES.breakerWindow)continue;
    change=event.index;
    index=Math.max(change,broken);
    if(rows.slice(broken+1,index+1).some(b=>dir*(b[4]-near)<0))continue
   }
  }
  const zone={name:gap?'IFVG':sweep==null?'MB':'BB',up,top:z.top,bottom:z.bottom,source:z.index,
   index,broken,sweep,change,firstTouch:null,filled:0,ended:null,invalid:null};
  for(let i=index+1;i<rows.length;i++){
   const b=rows[i];
   if(dir*(b[4]-near)<0){
    zone.invalid=i;zone.ended??=i;break
   }
   const depth=dir*(far-b[up?3:2]);
   if(depth<0||(zone.name==='MB'&&(b[2]<z.bottom||b[3]>z.top)))continue;
   zone.firstTouch??=i;
   zone.filled=Math.min(1,Math.max(zone.filled,depth/(z.top-z.bottom)));
   if(gap)zone.ended??=i
  }
  result.push(zone)
 }
 return result.sort((a,b)=>a.index-b.index)
}

// 只配对扫取至击穿这一段的同向缺口。BB 确认后不回写，
// 击穿棒作为中棒时，必须再等一根收盘才能知道有没有 FVG。
function unicornZones(rows,m,flips){
 const gaps=[...m.gaps,...m.history.filter(z=>z.name==='FVG')];
 const result=[];
 for(const bb of flips){
  if(bb.name!=='BB')continue;
  let best=null;
  for(const g of gaps){
   if(g.up!==bb.up||g.index-1<bb.sweep||g.index-1>bb.broken)continue;
   const index=Math.max(bb.index,g.index);
   if((bb.ended!=null&&bb.ended<=index)||(g.firstTouch!=null&&g.firstTouch<=index))continue;
   const top=Math.min(bb.top,g.top),bottom=Math.max(bb.bottom,g.bottom);
   if(top<=bottom)continue;
   // 取首次可以确认时的最大交集；等宽时取较新的缺口。
   if(best&&index>best.index)continue;
   if(index===best?.index){
    const diff=(top-bottom)-(best.top-best.bottom);
    if(diff<0||(diff===0&&g.index<best.gap))continue
   }
   best={name:'Unicorn',up:bb.up,index,top,bottom,breaker:bb.index,gap:g.index,
    ratio:(top-bottom)/(bb.top-bb.bottom),firstTouch:null,filled:0,ended:null}
  }
  if(!best)continue;
  const z=best;
  for(let i=z.index+1;i<rows.length;i++){
   const [,,high,low,close]=rows[i];
   if(z.up?close<z.bottom:close>z.top){z.ended=i;break}
   if(high<z.bottom||low>z.top)continue;
   z.firstTouch??=i;
   const depth=z.up?z.top-low:high-z.bottom;
   z.filled=Math.max(z.filled,Math.min(1,depth/(z.top-z.bottom)))
  }
  result.push(z)
 }
 return result.sort((a,b)=>a.index-b.index)
}
function unicornDetail(z,time){
 return 'BB '+time(z.breaker)+' · FVG '+time(z.gap)+' · 覆盖 BB '+fmt(z.ratio*100,1)+'%'
}

// 只允许在突破当时已确认的对侧极值成为保护点。弱端必须在突破后确认。
function protectedSwing(rows,m){
 const event=m.events.findLast(e=>e.name==='BOS'||e.name==='CHoCH');
 if(!event)return {};
 const {up,index}=event,dir=up?1:-1;
 const broken=(price,sign,from,to=rows.length-1)=>{
  let prior=false;
  for(let i=from+1;i<=to;i++){
   const atr=m.series[i-1].atr,b=rows[i],distance=sign*(b[4]-price);
   const beyond=distance>0&&distance>=SMC_RULES.margin*atr;
   if(beyond&&(prior||sign*(b[4]-b[1])>=SMC_RULES.body*atr))return true;
   prior=beyond
  }
  return false
 };
 const strong=m.pivots.findLast(p=>p.high!==up&&p.confirmed<=index&&
  !broken(p.p,-dir,p.confirmed,index));
 if(!strong||broken(strong.p,-dir,index))return {};
 const anchor={...strong,name:up?'强低':'强高',since:index};
 let weak;
 for(const p of m.pivots){
  if(p.index<index||p.high!==up||dir*(p.p-strong.p)<=0)continue;
  if(!weak||dir*(p.p-weak.p)>=0)weak=p
 }
 if(!weak||broken(weak.p,dir,weak.confirmed))return {strong:anchor};
 const size=weak.p-strong.p,depth=p=>Math.max(0,(weak.p-p)/size);
 let deepest=0;
 for(let i=weak.index+1;i<rows.length;i++)deepest=Math.max(deepest,depth(rows[i][up?3:2]));
 return {strong:anchor,weak:{...weak,name:up?'弱高':'弱低',since:weak.confirmed},
  range:{index:weak.confirmed,beginIndex:strong.index,endIndex:weak.index,begin:strong.p,end:weak.p,
   up,mid:(weak.p+strong.p)/2,fib:weak.p-size*.618,current:depth(rows.at(-1)[4]),deepest,ended:null}}
}

function liquiditySources(rows,m,sessions,internal,seconds){
 const levels=[],swept=[];
 const add=(name,high,price,index,rank,origin=index)=>{
  const side=high?1:-1,field=high?2:3;
  for(let i=index+1;i<rows.length;i++){
   if(side*(rows[i][field]-price)<=0)continue;
   swept.push({name,high,price,index,origin,ended:i,reclaimed:side*(rows[i][4]-price)<0});
   return
  }
  levels.push({name,high,price,index,origin,rank})
 };
 for(const p of m.pools)add(p.name,p.high,p.price,p.index,3,p.first);
 const swings=(points,minor)=>{
  for(const p of points)add((minor?'内部':'摆动')+(p.high?'高':'低'),p.high,p.p,p.confirmed,minor?1:3,p.index)
 };
 swings(internal?inspectStructure(rows,false).pivots:m.pivots,false);
 if(internal)swings(m.pivots,true);
 for(const s of sessions){
  if(s.partial||rows[s.end][0]+seconds<s.open+9*3600)continue;
  const {high,low}=s.points.at(-1);
  add(s.name+'高',true,high,s.end,2,s.index);
  add(s.name+'低',false,low,s.end,2,s.index)
 }
 return {levels,swept}
}

function groupLiquidity(levels,prior,close,atr){
 const candidates=levels.concat((prior||[]).filter(p=>!p.broken).map(p=>({
  ...p,high:p.name.endsWith('高'),rank:p.name.startsWith('上周')?5:4,origin:p.index
 })));
 const output=[];
 for(const high of [true,false]){
  const side=high?1:-1;
  const sorted=candidates.filter(p=>p.high===high&&side*(p.price-close)>=0)
   .sort((a,b)=>side*(b.price-a.price));
  const groups=[];
  for(const p of sorted){
   let g=groups.at(-1);
   if(!g||Math.abs(g.price-p.price)>atr*ICT_RULES.mergeATR){
    g={name:high?'BSL':'SSL',price:p.price,high,index:p.index,rank:0,sources:[]};
    groups.push(g)
   }
   g.rank=Math.max(g.rank,p.rank);
   g.index=Math.max(g.index,p.index);
   g.sources.push(p)
  }
  groups.sort((a,b)=>b.rank-a.rank||Math.abs(a.price-close)-Math.abs(b.price-close));
  output.push(...groups.slice(0,ICT_RULES.perSide))
 }
 return output
}

// 多空共用一个名额。同棒确认时取较新的原 OB。
function visibleFlips(flips){
 let mb;
 for(const z of flips){
  if(z.name!=='MB'||z.ended!==null)continue;
  if(!mb||z.index>mb.index||(z.index===mb.index&&z.source>mb.source))mb=z
 }
 return flips.filter(z=>z.name!=='MB'||z===mb)
}

function ictView(rows,m,internal,seconds,prior){
 if(!m.ict||m.ict.seconds!==seconds){
  const sessions=sessionRanges(rows,seconds);
  const flips=reverseZones(rows,m);
  m.ict={seconds,sessions,flips,visible:visibleFlips(flips),unicorns:unicornZones(rows,m,flips),...protectedSwing(rows,m),
   ...liquiditySources(rows,m,sessions,internal,seconds)}
 }
 const a=m.ict;
 const groups=groupLiquidity(a.levels,prior,rows.at(-1)[4],m.series.at(-1).atr);
 return {...a,groups,extra:a.visible.filter(z=>z.ended===null)}
}

function ictEnabled(z){
 if(z.name==='MB')return S.layers.mitigation
 return z.name==='Unicorn'?S.layers.unicorn:z.name==='IFVG'?S.layers.ifvg:S.layers.breaker
}
function drawPremium(ctx,r,x,y,right,hover,tips){
 if(!r)return;
 const left=Math.max(0,x(r.index)),w=right-60-left;
 if(w<=0)return;
 const hi=y(Math.max(r.begin,r.end)),lo=y(Math.min(r.begin,r.end)),mid=y(r.mid);
 ctx.box(left,hi,w,mid-hi,ctx.light?'#dc394118':'#ff65731b');
 ctx.box(left,mid,w,lo-mid,ctx.light?'#00a5771c':'#22d5a41b');
 if(w>62&&lo-hi>72){
  ctx.text('溢价区',left+6,hi+11,ctx.light?'#a53446':'#ff909b','left',11,'Microsoft YaHei');
  ctx.text('折价区',left+6,lo-11,ctx.light?'#087357':'#6ad6ba','left',11,'Microsoft YaHei')
 }
 if(hover>=r.index)tips.push('均衡价 EQ  '+px(r.mid))
}
function paintIctLevels(view,label,rows,y,hover,tips){
 const {groups,range}=view;
 const taken=new Set();
 const near=price=>hover>=0&&Math.abs(S.mouse?.y-y(price))<7;
 const stamp=i=>dt(rows[i][0]).slice(5,16);
 if(S.layers.liquidity){
  for(const g of groups){
   const names=[...new Set(g.sources.map(p=>p.name))];
   for(const p of g.sources)taken.add(p.name+'@'+p.price);
   const alias=names.find(n=>(S.layers.pools&&n.startsWith('EQ'))||
    (S.layers.previous&&(n.startsWith('昨')||n.startsWith('上周'))));
   const name=g.name+(alias?'·'+alias:'');
   label(g.index,g.price,g.high?'#ba546b':'#198d83',name,[5,3]);
   if(hover>=g.index&&(near(g.price)||hover===g.index)){
    tips.push(g.name+' '+px(g.price)+' · '+names.join(' / '));
    for(const p of g.sources.slice(0,4))tips.push(p.name+' '+px(p.price)+' · 确认棒 '+stamp(p.index))
   }
  }
  for(const p of view.swept)if(p.ended===hover)
   tips.push((p.high?'BSL':'SSL')+' · '+p.name+' '+px(p.price)+(p.reclaimed?' 扫后收回':' 越界'))
 }
 for(const z of [...view.visible,...view.unicorns])if(z.firstTouch===hover&&ictEnabled(z)){
  tips.push(z.name+(z.up?' ↑':' ↓')+' 首次回测 '+px(z.bottom)+'–'+px(z.top))
 }
 if(S.layers.premium&&range)label(range.index,range.mid,'#79869a',S.layers.fib?'EQ 50%':'EQ',[5,4]);
 return taken
}
