'use strict';
// The desktop owns the window geometry. Each frame runs the original dashboard
// with its own timeframe, cursor, chart layers and replay controls.
function startDesktop(initial){
 // Coalesce identical requests from adjacent charts. Each chart mutates its
 // own candles, so only share the response text, never the parsed data.
 const pending=new Map();
 window.chartRequest=async path=>{
  if(!pending.has(path)){
   const request=fetch('/api/'+path,{cache:'no-store',signal:AbortSignal.timeout(12000)})
    .then(r=>{if(!r.ok)throw Error(r.status);return r.text()})
    .finally(()=>setTimeout(()=>pending.delete(path),300));
   pending.set(path,request)
  }
  return JSON.parse(await pending.get(path))
 };
 const labels=new Map(Array.from($('nav').children,b=>[b.dataset.v,b.textContent]));
 labels.set('markets','多市场');
 const windows=[],stage=document.createElement('section'),tabs=document.createElement('div');
 let active=null,topZ=0,tiled=false;
 document.body.classList.add('desktop');
 stage.id='stage';tabs.id='windowTabs';tabs.setAttribute('aria-label','已打开的窗口');
 document.querySelector('main').after(stage,tabs);
 const tools=document.createElement('div');
 tools.id='windowTools';
 tools.innerHTML='<button id="newWindow" title="在新窗口打开当前模块">＋ 新窗口</button><button id="tileWindows" title="平铺所有未最小化的窗口">平铺</button>';
 $('nav').after(tools);
 stage.innerHTML='<button id="emptyWindow" class="muted">＋ 打开看盘窗口</button>';
 const visible=()=>windows.filter(w=>!w.min);
 function place(w,r){
  const W=stage.clientWidth,H=stage.clientHeight;
  const width=clamp(Math.round(r.width),Math.min(330,W),W);
  const height=clamp(Math.round(r.height),Math.min(245,H),H);
  const left=clamp(Math.round(r.left),0,W-width),top=clamp(Math.round(r.top),0,H-height);
  w.rect={width,height,left,top};
  Object.assign(w.box.style,{width:width+'px',height:height+'px',left:left+'px',top:top+'px'})
 }
 function maximize(w,on){
  if(on===w.max)return;
  w.max=on;
  if(on)w.normal=w.rect;
  place(w,on?{left:0,top:0,width:stage.clientWidth,height:stage.clientHeight}:w.normal);
  const button=w.box.querySelector('[data-action="max"]');
  button.title=on?'还原':'最大化';button.textContent=on?'❐':'□';
  button.setAttribute('aria-label',button.title)
 }
 function tile(){
  const list=visible(),W=stage.clientWidth,H=stage.clientHeight;
  if(!list.length)return;
  if(list.length===1){maximize(list[0],true);tiled=false;return}
  const cols=list.length===2&&W>=680?2:Math.min(list.length,Math.max(1,Math.round(Math.sqrt(list.length*W/H/1.45))));
  const rows=Math.ceil(list.length/cols);
  list.forEach((w,i)=>{
   maximize(w,false);
   const row=Math.floor(i/cols),n=Math.min(cols,list.length-row*cols);
   const width=W/n,height=H/rows;
   place(w,{width:width-2,height:height-2,left:(i%cols)*width+1,top:row*height+1})
  });
  tiled=true
 }
 function syncStatus(){
  const doc=active?.frame.contentDocument;
  for(const id of ['badge','mtstatus','depthstatus','save']){
   const source=doc?.getElementById(id);
   $(id).innerHTML=source?.innerHTML||(id==='badge'?(active?labels.get(active.page):'无窗口'):'');
   $(id).className=source?.className||''
  }
  if(!S.msgid)$('notice').textContent=doc?.getElementById('notice')?.textContent||'';
  for(const b of $('nav').children)b.classList.toggle('on',b.dataset.v===active?.page);
  if(active?.state){
   const s=active.state;
   S.tf=s.tf;S.gold=s.gold;S.offset=s.offset;S.online=s.online
  }else S.online=false
 }
 function focusWindow(w){
  active=w;
  if(w){
   w.min=false;w.box.hidden=false;w.box.style.zIndex=++topZ;
   w.tab.scrollIntoView({block:'nearest',inline:'nearest'})
  }
  for(const item of windows){
   item.box.classList.toggle('focused',item===w);
   item.tab.classList.toggle('current',item===w);
   item.tab.classList.toggle('minimized',item.min);
   item.tab.setAttribute('aria-pressed',String(item===w))
  }
  $('emptyWindow').hidden=!!w;
  syncStatus()
 }
 function dismiss(w,close){
  if(close){
   windows.splice(windows.indexOf(w),1);
   w.box.remove();w.tab.remove()
  }else{w.min=true;w.box.hidden=true}
  if(active===w)focusWindow(visible().sort((a,b)=>b.box.style.zIndex-a.box.style.zIndex)[0]||null);
  else w.tab.classList.add('minimized');
  if(tiled&&close)tile()
 }
 function gesture(e,w,edge){
  if(e.button!==0||e.target.closest('button')||w.max&&edge)return;
  const handle=e.currentTarget;
  handle.setPointerCapture(e.pointerId);
  const x=e.clientX,y=e.clientY;
  let start=w.rect;
  handle.onpointermove=move=>{
   const dx=move.clientX-x,dy=move.clientY-y;
   if(Math.abs(dx)+Math.abs(dy)<3)return;
   tiled=false;
   if(w.max){
    const ratio=(x-w.box.getBoundingClientRect().left)/start.width;
    maximize(w,false);start={...w.rect,top:0,left:x-ratio*w.rect.width}
   }
   let {left,top,width,height}=start;
   if(!edge){left+=dx;top+=dy}
   if(edge.includes('e'))width=Math.min(width+dx,stage.clientWidth-left);
   if(edge.includes('s'))height=Math.min(height+dy,stage.clientHeight-top);
   if(edge.includes('w')){const d=clamp(dx,-left,width-330);left+=d;width-=d}
   if(edge.includes('n')){const d=clamp(dy,-top,height-245);top+=d;height-=d}
   place(w,{left,top,width,height})
  };
  handle.onlostpointercapture=()=>{handle.onpointermove=null}
 }
 function title(w){
  const s=w.state;
  if(!s)return;
  w.page=s.page;
  let name=labels.get(s.page);
  if(s.page==='flow'){
   const grid=s.flowDisplay;
   name=(grid?.foot?'报价足迹':'市场深度')+' · '+periodLabel(grid?.seconds??s.depthSeconds)+(s.cursor?' · 回放':'')
  }
  else if(s.page!=='brief')name=(w.symbol||s.gold.symbol||'XAUUSD')+' · '+s.tf+'　'+name;
  if(w.tab.textContent!==name){
   w.caption.textContent=w.tab.textContent=w.frame.title=name;
   w.tab.title=name
  }
 }
 function openWindow(page,tf='M15',market=null){
  const box=document.createElement('section'),tab=document.createElement('button');
  box.className='chartWindow';
  box.innerHTML='<div class="windowBar"><span></span><button data-action="min" aria-label="最小化" title="最小化">−</button><button data-action="max" aria-label="最大化" title="最大化">□</button><button data-action="close" aria-label="关闭窗口" title="关闭窗口">×</button></div><iframe class="chartFrame"></iframe>';
  const bar=box.firstElementChild,frame=box.querySelector('iframe');
  const w={box,tab,frame,page,tf,caption:bar.firstElementChild,max:false,min:false,symbol:market?.symbol};
  tab.textContent=w.caption.textContent=frame.title=labels.get(page);
  windows.push(w);tabs.append(tab);
  frame.src=market?'/markets.html?'+new URLSearchParams(market):'/?pane=1&tf='+tf+'#'+page;
  frame.onload=()=>{
   const child=frame.contentWindow;
   child.document.addEventListener('pointerdown',()=>{if(active!==w)focusWindow(w)},true);
   child.document.addEventListener('focusin',()=>{if(active!==w)focusWindow(w)},true);
   w.state=child.chartState;
   w.symbol=new URL(child.location.href).searchParams.get('symbol');
   title(w);if(active===w)syncStatus()
  };
  stage.append(box);
  place(w,{left:stage.clientWidth*.1,top:stage.clientHeight*.08,width:stage.clientWidth*.8,height:stage.clientHeight*.82});
  tab.onclick=()=>focusWindow(w);
  box.onpointerdown=()=>{if(w!==active)focusWindow(w)};
  bar.onpointerdown=e=>gesture(e,w,'');
  const toggle=()=>{tiled=false;maximize(w,!w.max)};
  bar.ondblclick=e=>{if(!e.target.closest('button'))toggle()};
  bar.onclick=e=>{
   const action=e.target.dataset.action;
   if(action==='max')toggle();
   if(action==='min'||action==='close')dismiss(w,action==='close')
  };
  for(const edge of ['n','s','e','w','ne','nw','se','sw']){
   const grip=document.createElement('div');
   grip.className='grip '+edge;grip.onpointerdown=e=>gesture(e,w,edge);
   box.append(grip)
  }
  if(visible().length===1){tiled=false;maximize(w,true)}
  else if(tiled||visible().some(item=>item.max))tile();
  focusWindow(w)
 }
 function newWindow(){
  const page=active?.page||'gold';
  const tf=(active?.state?.tf||active?.tf)==='M15'?'H1':'M15';
  if(page==='markets'){
   const params=Object.fromEntries(new URL(active.frame.contentWindow.location.href).searchParams);
   openWindow(page,tf,{...params,tf})
  }else openWindow(page,tf)
 }
 $('newWindow').onclick=$('emptyWindow').onclick=newWindow;
 $('tileWindows').onclick=tile;
 function navigate(page,duplicate=false){
  if(!labels.has(page)||page==='markets')return;
  const existing=windows.filter(w=>w.page===page).sort((a,b)=>b.box.style.zIndex-a.box.style.zIndex)[0];
  if(existing&&!duplicate)focusWindow(existing);
  else openWindow(page)
 }
 $('nav').onclick=e=>navigate(e.target.dataset.v,e.shiftKey);
 addEventListener('hashchange',()=>navigate(location.hash.slice(1)||'gold'));
 window.openMarketWindow=args=>openWindow('markets',args.tf,args);
 new ResizeObserver(()=>{
  if(tiled)tile();
  for(const w of windows){
   if(w.max)place(w,{left:0,top:0,width:stage.clientWidth,height:stage.clientHeight});
   else if(!tiled||w.min)place(w,w.rect)
  }
 }).observe(stage);
 setInterval(()=>{
  windows.forEach(title);syncStatus();
  if(active?.state&&!active.state.cursor&&!['replay','markets'].includes(active.page))checkAlert()
 },500);
 openWindow(initial)
}
