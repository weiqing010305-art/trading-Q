'use strict';
const $=s=>document.getElementById(s);
const UP='#22d5a4',DN='#ff6573',GRID='#1c2833',INK='#a5b4c4',GOLD='#f4c673';
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const fmt=(v,n=2)=>Number.isFinite(v)?v.toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n}):'—';
const px=v=>fmt(v,S.precision??2);
const dt=t=>new Date(t*1000+28800000).toISOString().replace('T',' ');
const hh=t=>dt(t).slice(11,16);
const tm=t=>dt(t).slice(11,19);
const mono='Consolas,monospace';
function indicatorColor(ctx){return ctx.light?'#5054bb':GOLD}
function surface(id){
 const el=$(id),W=el.clientWidth,H=el.clientHeight,d=Math.min(devicePixelRatio||1,2);
 if(!W||!H)return null;
 if(el.width!==Math.round(W*d)||el.height!==Math.round(H*d)){
  el.width=Math.round(W*d);el.height=Math.round(H*d)
 }
 const c=el.getContext('2d');c.setTransform(d,0,0,d,0,0);c.clearRect(0,0,W,H);
 const light=S.light&&S.page!=='flow';
 if(light){c.fillStyle='#ffffff';c.fillRect(0,0,W,H)}
 function text(str,x,y,col=INK,align='left',sz=12,font=mono){
  if(light&&[INK,'#dce5ef','#e1e8ee'].includes(col))col='#353b47';
  c.font=sz+'px '+font;c.textAlign=align;c.fillStyle=col;c.textBaseline='middle';c.fillText(str,x,y)
 }
 function line(x,y,a,b,color=GRID,width=1,dash=[]){
  if(color===GRID)color=light?'#e9ebef':S.page==='flow'?'#323236':GRID;
  c.beginPath();c.setLineDash(dash);c.strokeStyle=color;c.lineWidth=width;
  c.moveTo(x,y);c.lineTo(a,b);c.stroke();c.setLineDash([])
 }
 function box(x,y,w,h,color){c.fillStyle=color;c.fillRect(x,y,w,h)}
 return {c,W,H,text,line,box,light}
}
function stepFor(span,count){
 let raw=span/Math.max(1,count),u=10**Math.floor(Math.log10(raw));
 return [1,2,2.5,5,10].find(x=>x*u>=raw)*u||raw
}
function scale(ctx,lo,hi,top,bottom,right){
 const {W,H,text,line,box}=ctx;
 const y=p=>top+(hi-p)/(hi-lo)*(bottom-top);
 const step=stepFor(hi-lo,(bottom-top)/38);
 for(let p=Math.ceil(lo/step)*step;p<=hi;p+=step){
  line(0,Math.round(y(p))+.5,right,y(p));text(px(p),W-7,y(p),INK,'right')
 }
 line(right,0,right,H-22);
 function tag(p,col){
  const yy=clamp(y(p),top,bottom);
  line(0,yy,right,yy,col,.9,[5,5]);box(right,yy-10,W-right,20,col);
  text(px(p),W-7,yy+1,ctx.light&&col!==GOLD?'#fff':'#061216','right',12)
 }
 return {y,tag}
}
function tooltip(id,p,lines){
 const t=$(id);t.hidden=!p||!lines;
 if(t.hidden)return;
 t.textContent=lines.join('\n');
 t.style.left=(p.x+t.offsetWidth+22>p.w?Math.max(2,p.x-t.offsetWidth-16):p.x+15)+'px';
 t.style.top=clamp(p.y-t.offsetHeight/2,2,p.h-t.offsetHeight-4)+'px'
}
function timeGuide(ctx,x){
 ctx.line(x,0,x,ctx.H-22,'#82909e',.8,[4,4])
}
function cross(ctx,p,x){
 if(!p)return;
 timeGuide(ctx,x);
 ctx.line(0,p.y,ctx.W,p.y,'#82909e',.8,[4,4])
}
// Both canvases use the same visible rows, pixel centers and time ticks.
function candleAxis(width,rows,pan,zoom,gutter,tf){
 const right=width-74,end=rows.length-clamp(pan,0,Math.max(0,rows.length-15));
 const count=Math.min(zoom||Math.max(1,Math.floor(right/9)),end),start=end-count;
 const dx=Math.max(1,right-20-gutter)/(count+2);
 const x=i=>dx<1?10+(i+.5)*dx:Math.floor(10+(i+.5)*dx)+.5;
 const indexAt=px=>clamp(Math.floor((px-10)/dx),0,count-1);
 const step=Math.max(1,Math.ceil(92/dx)),ticks=[];
 for(let i=(step-start%step)%step;i<count;i+=step){
  const t=rows[start+i][0];
  ticks.push({xx:x(i),label:structureSeconds[tf]<3600?hh(t):dt(t).slice(5,tf==='D1'?10:16)})
 }
 return {right,start,end,count,dx,x,indexAt,ticks}
}
function drawCandleTime(ctx,axis,top){
 for(const {xx,label} of axis.ticks){
  ctx.line(xx,top,xx,ctx.H-24);
  ctx.text(label,Math.max(38,xx),ctx.H-12,INK,'center',11)
 }
}
// Keep tick counts at index 5 for structure statistics. MT5 real volume is
// optional at index 6. Never mix the two units within one visible series.
function volumeSeries(rows,mode,source){
 const mt5=!source||source==='mt5';
 const real=mt5&&rows.some(row=>row[6]>0);
 if(mt5&&mode!=='tick'&&(real||mode==='real')){
  return {label:'成交量',values:rows.map(row=>row[6]>0?row[6]:null),missing:!real}
 }
 const label=mt5?(mode==='auto'?'Tick 量（报价次数，未提供成交量）':'Tick 量（报价次数）'):
  source==='tv'?'源报告量':'成交量';
 return {label,values:rows.map(row=>row[5])}
}
function panelControl(){
 const flow=S.page==='flow',pa=S.page==='pa',market=S.page==='markets';
 const mode=flow?'depth':market?'market-'+S.marketSource:S.page;
 const options={none:'无'};
 if(flow)Object.assign(options,{delta:'报价 Delta',cvd:'报价 CVD',ticks:'报价次数'});
 else{
  if(pa)Object.assign(options,{frames:'多周期',candles:'逐根形态'});
  if(!market||S.marketSource==='mt5')Object.assign(options,{auto:'成交量（自动）',real:'仅真实成交量',tick:'Tick 量'});
  else options.auto=S.marketSource==='tv'?'源报告量':'成交量';
  Object.assign(options,{er:'趋势效率 ER20',atr:'ATR 14',loc:'区间位置'})
 }
 const key='goldwatch.panel.'+mode;
 S.panels??={};
 if(!S.panels[mode]){
  let saved;
  try{saved=localStorage.getItem(key)}catch{}
  S.panels[mode]=Object.hasOwn(options,saved)?saved:flow?'delta':pa?'frames':S.page==='gold'?'auto':'er'
 }
 const value=S.panel=S.panels[mode];
 S.vol=['auto','real','tick'].includes(value);
 S.lowerPA=['er','atr','loc'].includes(value)?value:null;
 const desk=pa&&['frames','candles'].includes(value);
 document.body.classList.toggle('paView',desk);
 document.body.classList.toggle('noPanel',S.vol||value==='none');
 document.body.classList.toggle('keepPlayback',flow||S.page==='replay');
 document.body.classList.toggle('noPanelHead',!flow&&S.page!=='replay');
 const label=document.createElement('label');
 label.className='panelChoice';label.textContent='副图';
 const select=document.createElement('select');
 select.setAttribute('aria-label','副图');select.id='panelChoice';
 for(const [id,name] of Object.entries(options))select.add(new Option(name,id,false,id===value));
 select.onchange=()=>{
  S.panels[mode]=select.value;
  try{localStorage.setItem(key,select.value)}catch{}
  S.submouse=null;$('subtip').hidden=true;
  if(market){controls();draw()}else layout()
 };
 label.append(select);
 return label
}
function barsView(ctx){
 const {c,W,H,text,box,line}=ctx, rows=S.rows;
 S.structure=null;
 if(!rows.length){if(usingPA())resetPA();$('hint').textContent='正在读取黄金行情…';return}
 const gutter=S.patterns&&!usingPA()&&(S.fvg||S.ob||['pools','previous','fib','ifvg','breaker','strength','liquidity','premium'].some(k=>S.layers[k]))?56:0;
 const axis=candleAxis(W,rows,S.pan,S.count,gutter,S.tf);
 const {right,start,end,count,dx,x}=axis;
 S.visibleCount=count;
 const a=rows.slice(start,end),last=a.at(-1);
 S.dx=dx;
 const low=Math.min(...a.map(b=>b[3])),high=Math.max(...a.map(b=>b[2])),gap=Math.max(S.precision?10**-S.precision:.1,high-low)*.095;
 const volume=volumeSeries(a,S.vol?S.panel:'auto',S.marketSource);
 const vh=S.vol&&!volume.missing?Math.floor(H*(S.volumeFraction||.16)):0,bot=H-31-vh;
 const levels=S.levels&&S.gold.daily?.length===2&&S.page!=='replay'&&!S.pan&&S.gold.rows?.length?
   [['昨高',S.gold.daily[0][2]],['昨低',S.gold.daily[0][3]],['今开',S.gold.daily[1][1]]]:[];
 const ymax=Math.max(high,...levels.map(l=>l[1]))+gap,ymin=Math.min(low,...levels.map(l=>l[1]))-gap;
 const priceBottom=bot-(S.patterns&&!usingPA()&&S.layers.sessions&&structureSeconds[S.tf]<=3600?24:0);
 const top=10;
 const {y,tag}=scale(ctx,ymin,ymax,top,priceBottom,right);
 for(const [,p] of levels)line(0,y(p),right,y(p),'#90805e',1,[5,4]);
 const maxV=Math.max(...volume.values,1);
 if(vh)line(0,bot+4,right,bot+4);
 const warm=Math.max(0,start-300);
 let ema=rows[warm][4],path=[];
 for(let i=warm;i<end;i++){
  ema+=(rows[i][4]-ema)*2/21;
  if(i>=start)path.push(ema)
 }
 const light=ctx.light,emaColor=indicatorColor(ctx);
 drawCandleTime(ctx,axis,0);
 if(vh)a.forEach(([,o,,,cl],i)=>{
  const v=volume.values[i];
  if(v==null)return;
  const w=Math.max(1,Math.floor(dx*.73));
  box(x(i)-w/2,H-25,w,-v/maxV*(vh-4),light?(cl>=o?'#b7becd':'#707888'):(cl>=o?UP:DN)+'68')
 });
 const drawCandles=()=>a.forEach(([,o,h,l,cl],i)=>{
  const xx=x(i),col=light?'#17171a':cl>=o?UP:DN;
  const w=Math.max(1,2*Math.floor(dx*.34));
  line(xx,y(h),xx,y(l),col,1);
  const yy=Math.min(y(o),y(cl)),height=Math.max(1,Math.abs(y(o)-y(cl)));
  if(light&&w>1){
   box(xx-w/2,yy,w,height,cl>=o?'#fff':col);
   c.strokeStyle=col;c.lineWidth=1.05;c.strokeRect(xx-w/2,yy,w,height)
  }else box(xx-w/2,yy,w,height,col)
 });
 const pos=S.mouse,hover=pos||((S.patterns||S.lowerPA)&&!S.full&&S.submouse);
 const idx=hover?axis.indexAt(hover.x):count-1;
 axis.hover=hover?idx:null;
 let drawLabels;
 const confirmed=Math.min(end,rows.length-((S.page!=='replay'&&S.gold.rows?.length)?1:0));
 axis.forming=end>confirmed;
 if((S.patterns||S.lowerPA)&&confirmed>0){
  // PA diagnosis has its own 200-bar window. The replay indicator spans the chart.
  const base=S.eventOffset=Math.max(0,confirmed-1500);
  const closed=rows.slice(base,confirmed);
  if(!S.patterns||usingPA())S.structure=chartStructure(closed,S.internal);
  else drawLabels=paintStructure(ctx,closed,i=>x(i+base-start),y,right,top,bot,start-base,
   pos&&Math.abs(pos.x-x(idx))<=dx/2+.5?start+idx-base:-1);
 }
 drawCandles();
 if(usingPA())paintPA(ctx,confirmed,i=>x(confirmed-i-start),y,right,top,bot);
 if(S.ema){
  c.strokeStyle=emaColor;c.lineWidth=1.55;c.beginPath();path.forEach((v,i)=>c.lineTo(x(i),y(v)));c.stroke()
 }
 const v=volume.values.at(-1);
 const volumeText=volume.label+'  '+(v==null?'暂无数据':fmt(v,Number.isInteger(v)?0:2));
 if(vh)text(volumeText,12,bot+17);
 else if(S.vol&&volume.missing)text('当前区间暂无真实成交量',12,bot-9,INK);
 const reserved=[];
 for(const [p,k] of [[high,2],[low,3]]){
  const xx=x(a.findIndex(b=>b[k]===p)),sign=xx>right-82?-1:1,yy=y(p);
  line(xx,yy,xx+sign*12,yy+(k===2?-8:8),INK);
  reserved.push({x:xx+sign*43,y:yy+(k===2?-8:8),w:60,h:14});
  text(px(p),xx+sign*15,yy+(k===2?-8:8),'#dce5ef',sign===1?'left':'right',11)
 }
 let edge=22;
 for(const [label,p] of levels.sort((a,b)=>b[1]-a[1])){
  const yy=Math.max(edge+17,y(p));edge=yy;
  box(6,yy-8,96,16,'#211e18');text(label+' '+px(p),10,yy,GOLD,'left',11)
 }
 if(S.mark!=null&&S.mark>=ymin&&S.mark<=ymax)tag(S.mark,GOLD);
 tag(last[4],light?'#252937':last[4]>=last[1]?UP:DN);
 drawLabels?.(a,end-confirmed,reserved);
 if(S.volumeOnly){
  c.clearRect(0,0,W,H);
  if(light)box(0,0,W,H,'#fff');
  const peak=Math.max(1,...volume.values),w=Math.max(1,dx*.72);
  const i=S.mouse?axis.indexAt(S.mouse.x):count-1;
  drawCandleTime(ctx,axis,26);
  if(!volume.missing)volume.values.forEach((v,k)=>{
   if(v!=null)box(x(k)-w/2,H-25,w,-v/peak*(H-55),ctx.light?(a[k][4]>=a[k][1]?'#b7becd':'#707888'):(a[k][4]>=a[k][1]?UP:DN)+'68')
  });
  text(volume.missing?'当前区间暂无真实成交量':volumeText,12,15);
  if(S.mouse)timeGuide(ctx,x(i));
  return axis
 }
 S.valueAt=py=>ymax-(py-top)*(ymax-ymin)/(priceBottom-top);
 if(pos){
  cross(ctx,pos,x(idx));$('tip').hidden=true
 }else if(hover)timeGuide(ctx,x(idx));
 return axis
}
function subView(ctx,axis){
 const {W,H,text,line,box}=ctx;
 const flow=S.page==='flow';
 const top=28,bot=H-24;
 if(!flow&&S.lowerPA){
  if(!axis){$('subtip').hidden=true;return}
  const {start,end,x,hover}=axis;
  const series=S.structure?.series||[],base=series.length?S.eventOffset||0:0;
  const values=series.slice(start-base,end-base).map(b=>b[S.lowerPA]);
  // Preview the forming bar without adding it to confirmed structure or PA.
  if(axis.forming&&base+series.length===end-1){
   values.push(candleMetrics(S.rows,end-1,series)[S.lowerPA])
  }
  const highest=S.lowerPA!=='atr'?1:Math.max(.001,...values)*1.05;
  const y=v=>bot-v/highest*(bot-top);
  const color=indicatorColor(ctx);
  const title=({atr:'平均真实波幅 ATR14',er:'趋势效率 ER20',loc:'区间位置 · 21 根'})[S.lowerPA];
  const selected=hover??(values.length-1),value=values[selected];
  text(title+'   '+fmt(values.at(-1),3),12,13,color);
  if(W>400&&values.length&&S.rows)text(dt(S.rows[start+values.length-1][0]).slice(0,16),axis.right-8,13,INK,'right',11);
  drawCandleTime(ctx,axis,top);
  for(let j=0;j<=2;j++){
   const v=highest*j/2;
   line(0,y(v),axis.right,y(v));
   text(fmt(v,2),W-7,y(v),INK,'right',11)
  }
  line(axis.right,0,axis.right,bot);
  for(let i=1;i<values.length;i++)line(x(i-1),y(values[i-1]),x(i),y(values[i]),color,1.6);
  if(hover!==null){
   const xx=x(hover),stamp=dt(S.rows[start+hover][0]).slice(0,16);
   if(S.submouse){
    cross(ctx,S.submouse,xx);
    tooltip('subtip',S.submouse,[stamp,value==null?'未收盘':fmt(value,4)])
   }else timeGuide(ctx,xx);
  }
  if(value!=null&&(hover!==null||values.length===1))box(x(selected)-2.5,y(value)-2.5,5,5,color);
  return
 }
 if(flow)flowDelta(ctx)
}
function draw(){
 $('hint').textContent='';
 const a=surface('price'),b=surface('delta');
 const axis=a&&(S.page==='flow'?heatView(a):barsView(a));
 if(b)subView(b,axis);if(S.page==="analysis"&&!S.resizingBlock)insights()
}
