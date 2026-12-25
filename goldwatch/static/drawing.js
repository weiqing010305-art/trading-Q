'use strict';
// One notebook per gold symbol. Replay uses a separate, persisted notebook.
const drawingTools={level:'水平线',trend:'趋势线',zone:'矩形区',fib:'斐波那契回撤',measure:'测距'};
function createNotebook(key){
 const undo=[],redo=[];
 let items=[];
 function reload(){
  try{
   const saved=JSON.parse(localStorage.getItem(key));
   const point=p=>Number.isFinite(p?.price)&&Number.isFinite(p?.time);
   items=Array.isArray(saved)?saved.filter(o=>point(o?.a)&&
    (o.kind==='level'||(['trend','zone','fib'].includes(o.kind)&&point(o.b)))):[]
  }catch{items=[]}
  undo.length=redo.length=0
 }
 if(key)reload();
 return {
  reload,get items(){return items},get undo(){return undo.length},get redo(){return redo.length},
  change(action,next){
   if(action==='undo'||action==='redo'){
    const [from,to]=action==='undo'?[undo,redo]:[redo,undo];
    if(!from.length)return;
    to.push(items);items=from.pop()
   }else{
    undo.push(items);if(undo.length>40)undo.shift();
    redo.length=0;items=next
   }
   if(key)try{localStorage.setItem(key,JSON.stringify(items))}
   catch{notify('浏览器存储不可用，画线只保留到关闭页面')}
  }
 }
}
const notebooks=new Map();
function notebook(){
 const host=pane?parent:window;
 if(S.review&&host.workspaceReplay?.trainingBook)return host.workspaceReplay.trainingBook;
 return host.getGoldNotebook(S.review?'goldwatch.practice.drawings':'goldwatch.drawings.'+(S.instrument?marketKeys(S.instrument):S.gold.rows?.length&&S.gold.symbol||'XAUUSD'))
}
window.getGoldNotebook=key=>{
 if(!notebooks.has(key))notebooks.set(key,createNotebook(key));
 return notebooks.get(key)
};
function refreshDrawings(){
 if(window.refreshPanes)window.refreshPanes();
 else if(window.chartState&&['gold','analysis','pa'].includes(S.page))draw()
}
window.addEventListener('storage',e=>{
 if(notebooks.has(e.key)&&e.key){notebooks.get(e.key).reload();refreshDrawings()}
});
function finishDrawing(){
 S.draw=null;S.origin=null;S.measure=null;
 const button=$('tools').querySelector('[data-c="pen"]');
 if(button)button.classList.remove('on')
}
function editDrawing(action,next){
 notebook().change(action,next);
 finishDrawing();
 (pane?parent:window).refreshDrawings()
}
function drawingMenu(){
 const book=notebook(),canEdit=!S.review||book.items.every(o=>o.cutoff<=S.review);
 const buttons=Object.entries(drawingTools).map(([k,v])=>'<button data-tool="'+k+'">'+v+'</button>').join('');
 const menu=$('drawingMenu');
 menu.innerHTML='<strong>'+(S.review?'回放练习':S.instrument?S.instrument.symbol+' 画线':'黄金画线')+'</strong><div class="drawGrid">'+buttons+
  '<button data-tool="magnet">'+(S.magnet?'关闭':'开启')+'吸附</button></div>'+
  '<div class="drawGrid"><button data-tool="undo" '+(!book.undo?'disabled':'')+'>撤销</button>'+
  '<button data-tool="redo" '+(!book.redo?'disabled':'')+'>重做</button>'+
  '<button data-tool="hide">'+(S.hideDrawings?'显示':'隐藏')+'标记</button>'+
  '<button data-tool="reveal">显示单独隐藏</button><button data-tool="clear" '+(!book.items.length||!canEdit?'disabled':'')+'>清空</button></div>'+
  '<small>拖动编辑 · 右键设置 · Esc 取消<br>'+(S.review?'练习标记自动保存':'自动保存 · 跨周期共享')+'</small>';
 menu.onclick=e=>{
  const tool=e.target.dataset.tool;
  if(!tool)return;
  if(tool==='clear'&&e.target.textContent==='清空'){e.target.textContent='确认清空';return}
  menu.hidePopover();selectDrawing(tool)
 };
 openChartMenu(menu,$('tools').querySelector('[data-c="pen"]'))
}
function selectDrawing(tool){
 if(tool==='magnet'){S.magnet=!S.magnet;draw();return}
 const previous=S.draw;
 finishDrawing();
 if(Object.hasOwn(drawingTools,tool)&&previous!==tool){
  S.draw=tool;S.hideDrawings=false;
  $('tools').querySelector('[data-c="pen"]').classList.add('on')
 }else if(tool==='reveal'){S.hideDrawings=false;editDrawing('show',notebook().items.map(o=>({...o,hidden:false})));return}
 else if(tool==='hide')S.hideDrawings=!S.hideDrawings;
 else if(['undo','redo','clear'].includes(tool)){editDrawing(tool,[]);return}
 draw()
}
function openChartMenu(menu,button){
 const r=button.getBoundingClientRect();
 menu.style.left=clamp(r.left,4,innerWidth-216)+'px';
 const above=r.top>innerHeight-r.bottom;
 menu.style.top=above?'auto':r.bottom+8+'px';
 menu.style.bottom=above?innerHeight-r.top+8+'px':'auto';
 menu.style.maxHeight=Math.max(80,(above?r.top:innerHeight-r.bottom)-16)+'px';
 menu.showPopover()
}
function drawingPoint(p){
 const a=S.axis;
 if(!p||!a||p.x<0||p.x>a.right||p.y<a.top||p.y>a.bottom)return null;
 const row=S.rows[a.start+a.indexAt(p.x)];
 if(!row)return null;
 const raw=S.valueAt(p.y);
 const price=S.magnet?row.slice(1,5).reduce((v,n)=>Math.abs(raw-n)<Math.abs(raw-v)?n:v):raw;
 return {time:row[0],price:+price.toFixed(2)}
}
function placeDrawing(p){
 const point=drawingPoint(p);
 if(!point)return;
 if(!S.origin&&S.draw!=='level'){S.origin=point;draw();return}
 const item={kind:S.draw,a:S.origin||point,b:point,cutoff:S.review||0};
 if(S.draw==='measure'){finishDrawing();S.measure=item;draw()}
 else editDrawing('add',[...notebook().items,item])
}
// Locate the containing candle, never bridge a weekend or a missing interval.
function barForTime(rows,t,seconds){
 let lo=0,hi=rows.length;
 while(lo<hi){
  const mid=(lo+hi)>>>1;
  if(rows[mid][0]<=t)lo=mid+1;else hi=mid
 }
 return lo&&t<rows[lo-1][0]+seconds?lo-1:-1
}
function paintDrawings(ctx,axis,y){
 const {c,line,box,text}=ctx,{right,top,bottom,x,start}=axis;
 const seconds=(S.chartSeconds||structureSeconds[S.tf]),rows=S.rows;
 const visible=notebook().items;
 S.hits=[];
 function project(t){
  const i=barForTime(rows,t,seconds);
  return i<0?null:x(i-start)
 }
 function paint(o,index){
  if(o.hidden||S.review&&o.cutoff>S.review)return;
  if(index!=null&&index===S.edit?.index&&S.edit.preview)o=S.edit.preview;
  const level=o.kind==='level',zone=o.kind==='zone',measure=o.kind==='measure';
  let x1=level?0:project(o.a.time),x2=level?right:project(o.b.time);
  if(x1==null||x2==null)return;
  if((zone||o.kind==='fib')&&x1===x2){x1-=axis.dx/2;x2+=axis.dx/2}
  const y1=y(o.a.price),y2=level?y1:y(o.b.price);
  const color=o.color||(level?(ctx.light?'#a96408':GOLD):zone?(ctx.light?'#037d76':'#42dac1'):(ctx.light?'#355cc7':'#8cb6ff'));
  const segment=(a,b,d,e)=>{
   line(a,b,d,e,color,o.width||1.45,level?[6,3]:[]);
   if(index!=null)S.hits.push({a,b,d,e,index})
  };
  if(o.kind==='fib'){
   const left=Math.min(x1,x2),width=Math.abs(x2-x1);
   box(left,y2+(y1-y2)*.5,width,(y1-y2)*.118,color+'22');
   let prior=-Infinity;
   for(const ratio of [0,.236,.382,.5,.618,.786,1]){
    const yy=y2+(y1-y2)*ratio;
    segment(x1,yy,x2,yy);
    if(width>126&&Math.abs(yy-prior)>16){
     const label=(ratio*1000/10)+'%  '+px(o.b.price+(o.a.price-o.b.price)*ratio);
     box(left,yy-8,119,16,ctx.light?'#ffffffed':'#101722ed');
     text(label,left+4,yy,color,'left',11);prior=yy
    }
   }
   return
  }
  if(zone||measure){
   box(x1,y1,x2-x1,y2-y1,color+'20');
   segment(x1,y1,x2,y1);segment(x2,y1,x2,y2);segment(x2,y2,x1,y2);segment(x1,y2,x1,y1)
  }else segment(x1,y1,x2,y2);
  if(level){
   box(4,y1-9,73,18,color);text(px(o.a.price),40,y1,color===GOLD?'#17130d':'white','center',12)
  }else if(measure){
   const diff=o.b.price-o.a.price;
   const n=Math.abs(barForTime(rows,o.b.time,seconds)-barForTime(rows,o.a.time,seconds));
   const label=(diff>0?'+':'')+px(diff)+'  '+fmt(diff/o.a.price*100)+'%  ·  '+n+' 根';
   const w=label.length*7+18,xx=clamp(x2-w/2,0,Math.max(0,right-w)),yy=clamp(y2-24,top+12,bottom-12);
   box(xx,yy-11,w,22,'#19385b');text(label,xx+w/2,yy,'white','center')
  }
 }
 c.save();c.beginPath();c.rect(0,top-5,right,bottom-top+10);c.clip();
 if(!S.hideDrawings)visible.forEach(paint);
 if(S.measure)paint(S.measure);
 if(S.draw){
  const p=drawingPoint(S.mouse);
  if(p&&(S.origin||S.draw==='level'))paint({kind:S.draw,a:S.origin||p,b:p});
  if(S.magnet&&p){
   c.beginPath();c.arc(x(barForTime(rows,p.time,seconds)-start),y(p.price),4,0,Math.PI*2);
   c.fillStyle=ctx.light?'#a96408':GOLD;c.fill()
  }
 }
 c.restore();
 if(S.draw){
  const hint=drawingTools[S.draw]+' · '+(S.draw==='level'?'点击放置':S.origin?'选择终点':'选择起点');
  box(7,4,176,23,'#302719');text(hint,16,16,GOLD)
 }
}
function hitDrawing(p){
 if(S.draw||S.measure){finishDrawing();draw();return}
 if(!S.axis||p.y<S.axis.top||p.y>S.axis.bottom)return;
 const hit=S.hits?.findLast(({a,b,d,e})=>{
  const dx=d-a,dy=e-b,k=clamp(((p.x-a)*dx+(p.y-b)*dy)/(dx*dx+dy*dy||1),0,1);
  return Math.hypot(p.x-a-k*dx,p.y-b-k*dy)<7
 });
 return hit
}
