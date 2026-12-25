'use strict';
const deskGlyphs={
 dual:'M3 4h18v16H3zM12 4v16',
 sliders:'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z',
 cursor:'M12 2v6m0 8v6M2 12h6m8 0h6M10 12h4m-2-2v4',
 trend:'M6 18 18 6M2 20a2 2 0 1 0 4 0 2 2 0 1 0-4 0M18 4a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
 level:'M2 12h7m6 0h7M9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
 zone:'M6 5h12M4 7v10m2 2h12m2-2V7M2 3h4v4H2zm16 0h4v4h-4zM2 17h4v4H2zm16 0h4v4h-4z',
 fib:'M3 4h18M3 10h18M3 14h18M3 20h18M5 20 19 4',
 measure:'M2 16 16 2l6 6L8 22zM6 12l3 3m1-7 2 2m2-6 3 3',
 magnet:'M4 4v10a8 8 0 1 0 16 0V4h-5v10a3 3 0 0 1-6 0V4zM4 9h5m6 0h5',
 hide:'M2 12Q12-4 22 12 12 28 2 12ZM9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
 undo:'M8 5 3 10l5 5M3 10h11q7 0 7 6v3',
 redo:'M16 5l5 5-5 5m5-5H10q-7 0-7 6v3',
 minus:'M5 12h14',plus:'M5 12h14M12 5v14',back:'m15 5-7 7 7 7',next:'m9 5 7 7-7 7',
 fit:'M4 11a8 8 0 1 1 2 6M4 5v6h6',
 space:'M5 5v14M2 8h6v8H2zm11-4v16m7-16v2m0 5v2m0 5v2',
 newWindow:'M3 4h18v16H3zM12 8v8m-4-4h8',tileWindows:'M3 4h18v16H3zM12 4v16M3 12h18',
 chartLink:'M10 7l2-2a5 5 0 1 1 7 7l-2 2M7 10l-2 2a5 5 0 1 0 7 7l2-2M8 16l8-8',
 workspace:'M3 5h7l2 2h9v12H3z'
};
function deskIcon(k,size=19){
 return '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"><path d="'+deskGlyphs[k]+'"/></svg>'
}
function setupStudio(){
 setupToolScroll();
 const rail=$('drawRail'),nav=$('chartNav');
 const chart=$('chart');
 chart.addEventListener('pointermove',e=>{
  const bounds=chart.getBoundingClientRect();
  const near=e.clientY>bounds.bottom-110&&Math.abs(e.clientX-bounds.left-bounds.width/2)<112;
  chart.classList.toggle('navVisible',near&&!S.drag&&!S.measure)
 });
 chart.addEventListener('pointerleave',()=>chart.classList.remove('navVisible'));
 function tool(key,title){
  return '<button type="button" data-action="'+key+'" title="'+title+'" aria-label="'+title+'">'+deskIcon(key)+'</button>'
 }
 rail.innerHTML=tool('cursor','十字光标 · Esc')+'<hr>'+
  ['trend','level','zone','fib','measure'].map(k=>tool(k,drawingTools[k])).join('')+
  '<hr>'+tool('magnet','吸附到最近的开高低收')+tool('hide','隐藏或显示画线')+'<hr>'+
  tool('undo','撤销画线 · Ctrl+Z')+tool('redo','重做 · Ctrl+Shift+Z')+
  '<span class="push"></span>'+tool('space','右侧留白');
 rail.onclick=e=>{
  const k=e.target.closest('button')?.dataset.action;
  if(!k)return;
  if(k==='space'){S.rightSpace=!S.rightSpace;draw()}
  else selectDrawing(k)
 };
 nav.innerHTML=tool('minus','缩小')+tool('plus','放大')+tool('back','向前查看')+
  tool('next','向后查看')+tool('fit','恢复视图');
 nav.onclick=e=>{
  const k=e.target.closest('button')?.dataset.action;
  const a=S.axis;
  if(!a||!k)return;
  if(k==='fit'){resetView();return}
  if(k==='minus'||k==='plus')zoomCandles(a.right,k==='minus'?1.18:.84);
  else{
   S.pan=clamp(S.pan+(k==='back'?1:-1)*Math.max(1,Math.round(a.count/5)),0,S.rows.length-a.count);
   if(!a.start&&k==='back')earlierBars()
  }
  draw()
 };
 $('autoPrice').onclick=()=>{S.priceRange=null;draw()};
 for(const id of ['newWindow','tileWindows','chartLink','workspace']){
  const button=$(id);
  if(!button)continue;
  const label=button.textContent.replace('＋ ','');
  button.innerHTML=deskIcon(id,16)+'<span>'+label+'</span>';
  button.setAttribute('aria-label',label)
 }
}
function setupToolScroll(){
 const tools=$('tools');
 function arrow(direction,label,icon){
  const b=document.createElement('button');
  b.className='toolScroll '+icon;
  b.setAttribute('aria-label',label);b.title=label;b.hidden=true;
  b.innerHTML=deskIcon(icon,17);
  b.onclick=()=>tools.scrollBy({left:direction*Math.max(120,tools.clientWidth-90),behavior:'smooth'});
  $('work').append(b);
  return b
 }
 const prev=arrow(-1,'向左查看工具','back'),next=arrow(1,'向右查看更多工具','next');
 function update(){
  prev.hidden=tools.scrollLeft<2;
  next.hidden=tools.scrollLeft+tools.clientWidth>=tools.scrollWidth-2
 }
 tools.addEventListener('scroll',update);
 new ResizeObserver(update).observe(tools);
 new MutationObserver(update).observe(tools,{childList:true});
 update()
}
function updateStudio(axis){
 const rail=$('drawRail');
 if(!rail)return;
 const show=!!axis&&!S.volumeOnly;
 $('autoPrice').hidden=!show||!S.priceRange;
 $('chartNav').hidden=!show||!!S.draw;
 if(!show)return;
 const book=notebook();
 const flags={cursor:!S.draw&&!S.measure,magnet:S.magnet,hide:S.hideDrawings,space:S.rightSpace};
 for(const b of rail.querySelectorAll('button')){
  const k=b.dataset.action;
  if(k==='undo'||k==='redo'){
   if(b.disabled!==!book[k])b.disabled=!book[k]
  }else{
   const selected=String(!!flags[k]||S.draw===k||k==='measure'&&!!S.measure);
   if(b.getAttribute('aria-pressed')!==selected)b.setAttribute('aria-pressed',selected)
  }
 }
}
function resetView(){
 S.priceRange=null;S.pan=S.count=0;finishDrawing();draw()
}
function zoomCandles(at,factor){
 const a=S.axis;
 S.count=clamp(Math.round(a.count*factor),18,350);
 const next=candleAxis(a.right+74,S.rows,0,S.count,a.gutter,S.tf);
 const target=a.start+a.indexAt(at);
 S.pan=clamp(next.start+next.indexAt(at)-target,0,next.start)
}
// Anchor all pointer movement to the original price range, independent of redraws.
function manualRange(drag,dy){
 const {min,max,height,scale}=drag;
 const span=max-min;
 if(!scale){
  const move=span*dy/height;
  return {min:min+move,max:max+move}
 }
 const half=clamp(span*Math.exp(clamp(2*dy/height,-4,4)),.1,100000)/2;
 const mid=(min+max)/2;
 return {min:mid-half,max:mid+half}
}
function candleLegend(ctx,axis,row,previous,ema,linked){
 const {text,light}=ctx;
 const [t,o,h,l,close]=row;
 const color=close>=o?(light?'#047e72':UP):(light?'#c0384e':DN);
 const ink=light?'#202a39':'#ededee';
 const W=axis.right,wide=W>=580;
 const top=axis.top;
 if(top<25||S.draw)return;
 if(S.review&&!S.pan&&S.reviewAsOf){
  const pending=axis.forming;
  const behind=S.review-S.reviewAsOf>=60;
  const label=behind?'至 '+dt(S.reviewAsOf).slice(5,16):pending?'形成中':'已收盘';
  text(label,ctx.W-7,16,light?'#936221':GOLD,'right',11)
 }
 let x=12;
 if(wide&&document.body.classList.contains('cleanPane')){
  text(dt(t).slice(5,16),x,16,linked?'#68ceee':INK);x+=96
 }else if(wide){
  const symbol=S.gold.symbol||'XAUUSD';
  text(symbol,x,16,ink,'left',14);x+=symbol.length*8+12;
  text(S.chartLabel||S.tf,x,16,linked?'#56bfde':INK);x+=S.customMinutes?52:38
 }
 if(W>=352){
  for(const [i,k] of ['开','高','低','收'].entries()){
   text(k,x,16,INK);text(px(row[i+1]),x+18,16,i===3?color:ink);x+=85
  }
 }else{
  text(hh(t),x,16,INK);text('收 '+px(close),x+53,16,color);x+=145
 }
 if(previous&&W>x+85){
  const pct=(close/previous-1)*100;
  text((pct>0?'+':'')+fmt(pct)+'%',x,16,pct>=0?(light?'#047e72':UP):DN);x+=79
 }
 if(W>x+95){text('幅 '+px(h-l),x,16,INK);x+=94}
 if(S.ema&&W>x+132)text('EMA 20  '+px(ema),x,16,indicatorColor(ctx))
}
