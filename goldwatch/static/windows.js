'use strict';
const workspacePages=['gold','analysis','pa','flow'];
const savedToggles=['light','ema','levels','smc','channel','internal','profile','deltaProfile','cvdLines','bubbles','bands','magnet','rightSpace','summary','heat','changes','dom','pocLine'];
function restoreChart(saved,page){
 if(saved.lab){S.lab=structuredClone(saved.lab);S.labPage=page}
 if(saved.studySet){S.studySet=structuredClone(saved.studySet);S.studyPage=page}
 if(page==='gold'&&Number.isInteger(saved.customMinutes)&&saved.customMinutes>0&&saved.customMinutes<=1440&&saved.customMinutes*60%structureSeconds[S.tf]===0)S.customMinutes=saved.customMinutes;
 for(const k of savedToggles)if(typeof saved[k]==='boolean')S[k]=saved[k];
 if(Number.isInteger(saved.count)&&saved.count)S.count=clamp(saved.count,18,350);
 if(page==='analysis'){
  for(const k of Object.keys(S.layers))if(typeof saved.layers?.[k]==='boolean')S.layers[k]=saved.layers[k];
  S.fvg=S.layers.fvg;S.ob=S.layers.ob;
  for(const input of smcMenu.querySelectorAll('input'))input.checked=S.layers[input.value];
  if(Object.hasOwn(historyModes,saved.historyMode))S.historyMode=saved.historyMode
 }
 if([1,3,5,10,30,60,180,300,900,1800,3600].includes(saved.depthSeconds))S.depthSeconds=saved.depthSeconds;
 if(page==='flow'&&Number.isInteger(saved.columns))S.flowZoom={first:null,count:clamp(saved.columns,2,200),seconds:S.depthSeconds};
 if([0,10,20,50,100].includes(saved.priceStep)||S.instrument&&[.0001,.01,.1,1,500,1000,5000].includes(saved.priceStep))S.priceStep=saved.priceStep;
 if([0,2,3,5].includes(saved.imbalance))S.imbalance=saved.imbalance;
 const options=page==='flow'?['delta','ticks','cvd','none']:['auto','real','tick','er','loc','atr','none'];
 if(page==='pa')options.push('frames','candles');
 if(options.includes(saved.panel))S.panels={[page==='flow'?'depth':page]:saved.panel};
 const key='goldwatch.layout.'+page;
 if(saved.layout?.blocks)panelLayouts.set(key,{...saved.layout,key});
}
// The desktop owns the window geometry. Each frame runs the original dashboard
// with its own timeframe, chart layers and shared replay time.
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
 const marketOf=w=>w?.state?.instrument||w?.market||null;
 const isSame=(w,m)=>marketKeys(marketOf(w))===marketKeys(m);
 const windows=[],stage=document.createElement('section'),tabs=document.createElement('div');
 let active=null,topZ=0,tiled=false;
 document.body.classList.add('desktop');
 stage.id='stage';tabs.id='windowTabs';tabs.setAttribute('aria-label','已打开的窗口');
 document.querySelector('main').after(stage,tabs);
 const tools=document.createElement('div');
 tools.id='windowTools';
 tools.innerHTML='<button id="newWindow" title="在新窗口打开当前模块">＋ 新窗口</button><button id="tileWindows" title="平铺所有未最小化的窗口">平铺</button>'+
  '<button id="multiChart" title="多周期看盘布局" aria-haspopup="true">多图 ▾</button>'+
  '<button id="chartLink" aria-pressed="true" title="联动可见图表的时间光标">联动</button><button id="workspace" title="保存标的与图表组合">工作区 ▾</button>';
 const strip=document.createElement('div');
 strip.id='openCharts';
 tabs.append(strip,tools);
 tools.setAttribute('role','group');
 tools.setAttribute('aria-label','窗口管理');
 stage.innerHTML='<button id="emptyWindow" class="muted">＋ 打开看盘窗口</button>';
 const timeline=setupTimeline(()=>windows,()=>active?.state);
 const visible=()=>windows.filter(w=>!w.min);
 const charts=()=>windows.filter(w=>workspacePages.includes(w.page)&&w.state);
 window.refreshPanes=()=>{
  for(const w of charts())if(!w.min&&w.page!=='flow')w.frame.contentWindow.draw()
 };
 const link=$('chartLink');
 let source=null,lastTime=null,lastPrice=null;
 const quick=document.createElement('div');
 quick.id='quickPeriod';
 quick.innerHTML=Object.keys(structureSeconds).map(k=>'<button data-period="'+k+'">'+k+'</button>').join('')+'<button data-period="reset">还原视图</button>';
 quick.onclick=e=>{
  const k=e.target.dataset.period;
  if(k&&active?.state)active.frame.contentDocument.querySelector('#tools [data-c="'+k+'"]')?.click()
 };
 strip.after(quick);
 window.alignPanes=(sender,time)=>{
  if(!window.mirrorPan||link.getAttribute('aria-pressed')!=='true')return;
  for(const w of charts()){
   const s=w.state,child=w.frame.contentWindow;
   if(child===sender||w.min)continue;
   if(s.page==='flow'){
    const g=s.flowModel;
    if(!g)continue;
    s.flowZoom=child.flowWindow(g,g.count,Math.floor(time/g.seconds)*g.seconds-(g.count-1)*g.seconds);
    child.scheduleFootHistory()
   }else{
    const i=child.barForTime(s.rows,time,s.chartSeconds||structureSeconds[s.tf]);
    if(i<0)continue;
    s.pan=Math.max(0,s.rows.length-1-i)
   }
   child.draw()
  }
 };
 window.linkChartTime=(sender,time,price=null)=>{
  if(time==null&&sender&&sender!==source)return;
  if(time!=null&&link.getAttribute('aria-pressed')==='false')return;
  if(sender===source&&time===lastTime&&lastPrice===price)return;
  lastPrice=price;
  source=time==null?null:sender;lastTime=time;
  for(const w of charts()){
   const child=w.frame.contentWindow,target=sender===child?null:time;
   const mark=target==null||marketKeys(sender?.chartState?.instrument)!==marketKeys(w.state.instrument)?null:price;
   if(w.state.linkTime===target&&w.state.linkPrice===mark)continue;
   w.state.linkPrice=mark;
   w.state.linkTime=target;
   if(!w.min)child.draw()
  }
 };
 window.clearChartLink=()=>window.linkChartTime(null,null);
 link.onclick=()=>{
  window.clearChartLink();
  link.setAttribute('aria-pressed',String(link.getAttribute('aria-pressed')!=='true'))
 };
 const key='goldwatch.workspace.v1',menu=$('workspaceMenu');
 function readWorkspace(storageKey=key){
  try{
   const data=JSON.parse(localStorage.getItem(storageKey));
   if(Array.isArray(data?.views)&&data.views.length&&data.views.every(v=>
    workspacePages.includes(v?.page)&&Object.hasOwn(structureSeconds,v.tf)&&
    ['left','top','width','height'].every(k=>Number.isFinite(v.rect?.[k]))))return data
  }catch{}
 }
 function snapshot(w){
  const s=w.state,r=w.max?w.normal:w.rect;
  const W=stage.clientWidth,H=stage.clientHeight;
  return {instrument:s.instrument,page:s.page,tf:s.tf,customMinutes:s.customMinutes,studySet:s.studySet,lab:s.lab,panel:s.panel,count:s.count,depthSeconds:s.depthSeconds,
   columns:s.flowZoom?.count,priceStep:s.priceStep,imbalance:s.imbalance,layout:w.frame.contentWindow.layoutState(),
   layers:s.layers,historyMode:s.historyMode,
   ...Object.fromEntries(savedToggles.map(k=>[k,s[k]])),
   rect:{left:r.left/W,top:r.top/H,width:r.width/W,height:r.height/H},
   compact:w.compact,max:w.max,min:w.min,z:Number(w.box.style.zIndex)}
 }
 $('workspace').onclick=()=>{
  const n=readWorkspace()?.views.length;
  menu.innerHTML='<strong>图表工作区</strong><button id="saveWorkspace">'+(n?'更新':'保存')+'当前布局</button>'+
   '<button id="forgetWorkspace" '+(n?'':'disabled')+'>取消启动恢复</button>'+
   '<small>'+(n?'首页将恢复 '+n+' 个窗口。':'保存后从首页自动恢复。')+'<br>保存标的和图表布局，不含简报、回放进度和自动分析。</small>';
  const prefix=key+'.named.';
  menu.insertAdjacentHTML('beforeend','<button id="nameLayout">另存为命名布局</button><button id="syncPan">同步平移　'+(window.mirrorPan?'开':'关')+'</button>');
  $('syncPan').onclick=()=>{window.mirrorPan=!window.mirrorPan;menu.hidePopover()};
  $('nameLayout').onclick=()=>{
   const name=prompt('布局名称，例如「订单流」')?.trim().slice(0,24);
   if(!name||!charts().some(w=>!w.min))return;
   try{
    if(readWorkspace(prefix+name)&&!confirm('覆盖同名布局？'))return;
    localStorage.setItem(prefix+name,JSON.stringify({views:charts().map(snapshot),tiled,mirrorPan:!!window.mirrorPan,link:link.getAttribute('aria-pressed')==='true'}));
    menu.hidePopover();notify('已另存布局')
   }catch{notify('保存失败')}
  };
  for(const k of Object.keys(localStorage).filter(k=>k.startsWith(prefix))){
   const btn=document.createElement('button');
   btn.textContent='切换 · '+k.slice(prefix.length);menu.append(btn);
   btn.onclick=()=>{
    const saved=readWorkspace(k);
    if(!saved)return;
    timeline.pause();menu.hidePopover();tiled=false;
    for(const w of [...charts()])dismiss(w,true);
    restoreWorkspace(saved)
   }
  }
  $('saveWorkspace').onclick=()=>{
   const list=charts();
   if(windows.some(w=>workspacePages.includes(w.page)&&!w.state)){
    notify('图表正在加载，请稍后再保存');menu.hidePopover();return
   }
   if(!list.some(w=>!w.min)){notify('请先打开一个可见图表');menu.hidePopover();return}
   try{
    localStorage.setItem(key,JSON.stringify({views:list.map(snapshot),tiled,mirrorPan:!!window.mirrorPan,link:link.getAttribute('aria-pressed')==='true'}));
    notify('已保存 '+list.length+' 个图表窗口，下次打开首页时恢复')
   }catch{notify('工作区保存失败，请检查本地存储')}
   menu.hidePopover()
  };
  $('forgetWorkspace').onclick=()=>{
   try{localStorage.removeItem(key);notify('已取消启动恢复，当前窗口保持不变')}catch{notify('无法更新本地存储')}
   menu.hidePopover()
  };
  openChartMenu(menu,$('workspace'))
 };
 // Reuse matching charts, keeping every other window in its tab without reloading its frame.
 function openPreset(periods){
  const m=marketOf(active);
  if(m)periods=periods.map(t=>supportedPeriod(m,t)?t:'M1');
  window.clearChartLink();
  const chosen=periods.map(tf=>{
   const match=windows.filter(w=>isSame(w,m)&&w.page==='gold'&&!w.state?.customMinutes&&(w.state?.tf||w.tf)===tf)
    .sort((a,b)=>Number(a.min)-Number(b.min)||b.box.style.zIndex-a.box.style.zIndex)[0];
   return match||openWindow('gold',tf,m)
  });
  const rest=windows.filter(w=>!chosen.includes(w));
  windows.splice(0,windows.length,...chosen,...rest);
  for(const w of windows){
   strip.append(w.tab);
   w.min=w.box.hidden=!chosen.includes(w);
   if(!w.min){
    w.compact=true;
    showTools(w)
   }
  }
  tile();focusWindow(chosen[periods.indexOf('M15')])
 }
 $('multiChart').onclick=()=>{
  menu.innerHTML='<strong>多周期看盘</strong>'+
   '<button id="dualCharts">'+deskIcon('dual')+'双图　H1 · M15</button>'+
   '<button id="orderCharts">'+deskIcon('tileWindows')+'复盘　M15 · M5 · 足迹</button>'+
   '<button id="quadCharts">'+deskIcon('tileWindows')+'四图　H4 · H1 · M15 · M5</button>'+
   '<small>复用综合看盘窗口，其余窗口暂时最小化。点击标题栏的「工具」可展开画线和周期设置。</small>';
  const m=marketOf(active);
  if(m){
   if(!supportedPeriod(m,'H4'))$('quadCharts').textContent='四图　M1 · H1 · M15 · M5'
  }
  $('dualCharts').onclick=()=>{menu.hidePopover();openPreset(['H1','M15'])};
  $('orderCharts').onclick=()=>{
   menu.hidePopover();
   const panes=[['gold','M15'],['analysis','M5'],['flow','M1']].map(([page,tf])=>
    windows.find(w=>isSame(w,m)&&w.page===page&&!w.state?.customMinutes&&(page==='flow'||(w.state?.tf||w.tf)===tf))||openWindow(page,tf,m));
   for(const w of windows)w.min=w.box.hidden=!panes.includes(w);
   panes.forEach((w,i)=>{
    maximize(w,false);
    const W=stage.clientWidth,H=stage.clientHeight,h=Math.round(H*.55);
    place(w,i===2?{left:0,top:h,width:W,height:H-h}:{left:i*W/2,top:0,width:W/2,height:h});
    w.area=i===2?{x:0,y:.55,w:1,h:.45}:{x:i/2,y:0,w:.5,h:.55};
    if(i===2){
     const init=()=>{
      const s=w.state;
      if(m){
       w.frame.contentWindow.prepareMarketFlow();
       w.frame.contentWindow.layout();
       return
      }
      s.depthSeconds=60;s.priceStep=0;s.summary=true;s.flowZoom={count:Math.max(2,Math.floor(stage.clientWidth/104)),first:null,seconds:60};
      s.panels.depth='cvd';w.frame.contentWindow.layout();w.frame.contentWindow.scheduleFootHistory()
     };
     if(w.state)init();else w.frame.addEventListener('load',init,{once:true})
    }
   });
   tiled=false;focusWindow(panes[0])
  };
  $('quadCharts').onclick=()=>{menu.hidePopover();openPreset(['H4','H1','M15','M5'])};
  openChartMenu(menu,$('multiChart'))
 };
 function showTools(w){
  const button=w.box.querySelector('[data-action="tools"]');
  const compact=!!w.compact&&!w.max;
  button.hidden=w.max||w.page!=='gold';
  button.setAttribute('aria-expanded',String(!compact));
  button.title=compact?'展开周期和画线工具':'收起工具，扩大图表';
  const body=w.frame.contentDocument?.body;
  if(body&&body.classList.contains('cleanPane')!==compact){
   body.classList.toggle('cleanPane',compact);
   if(compact&&w.state?.draw)w.frame.contentWindow.finishDrawing()
  }
 }
 function place(w,r){
  const W=stage.clientWidth,H=stage.clientHeight;
  const width=clamp(Math.round(r.width),Math.min(330,W),W);
  const height=clamp(Math.round(r.height),Math.min(document.body.classList.contains('paperOpen')?140:245,H),H);
  const left=clamp(Math.round(r.left),0,W-width),top=clamp(Math.round(r.top),0,H-height);
  w.rect={width,height,left,top};
  Object.assign(w.box.style,{width:width+'px',height:height+'px',left:left+'px',top:top+'px'})
 }
 function maximize(w,on){
  if(on===w.max)return;
  w.max=on;
  showTools(w);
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
  const cols=[2,4].includes(list.length)&&W>=680?2:Math.min(list.length,Math.max(1,Math.round(Math.sqrt(list.length*W/H/1.45))));
  const rows=Math.ceil(list.length/cols);
  list.forEach((w,i)=>{
   w.area=null;
   maximize(w,false);
   const row=Math.floor(i/cols),n=Math.min(cols,list.length-row*cols);
   const width=W/n,height=H/rows;
   place(w,{width:width-2,height:height-2,left:(i%cols)*width+1,top:row*height+1})
  });
  tiled=true
 }
 function syncStatus(){
  const current=marketOf(active);
  if(marketKeys(current)!==marketKeys(S.instrument)){S.instrument=current;setInstrumentLabel(current)}
  quick.querySelector('[data-period="H4"]').hidden=!supportedPeriod(current,'H4');
  quick.hidden=!active?.compact||active.max||!active?.state||!['gold','analysis','pa'].includes(active.page);
  for(const el of quick.children)el.classList.toggle('on',!active?.state?.customMinutes&&el.dataset.period===active?.state?.tf);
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
  window.clearChartLink();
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
   tiled=false;w.area=null;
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
  w.page=s.sheet||s.page;
  let name=s.instrument&&s.sheet==='brief'?'标的简报':labels.get(w.page);
  if(s.instrument&&w.page==='flow')name=s.instrument.symbol+' · '+periodLabel(s.depthSeconds)+'　'+(s.flowKind==='volume'?'量价分布':s.flowDisplay?.foot?'成交足迹':'市场深度');
  else if(s.instrument)name=s.instrument.symbol+' · '+(s.chartLabel||s.tf)+'　'+name;
  else if(s.page==='flow'){
   const grid=s.flowDisplay;
   name=(grid?.foot?'报价足迹':'市场深度')+' · '+periodLabel(grid?.seconds??s.depthSeconds)+(s.cursor?' · 回放':'')
  }
  else if(s.page!=='brief')name=(w.symbol||s.gold.symbol||'XAUUSD')+' · '+(s.chartLabel||s.tf)+'　'+name;
  if(w.tab.textContent!==name){
   w.caption.textContent=w.tab.textContent=w.frame.title=name;
   w.tab.title=name
  }
  if(!w.min)terminal.updateQuote(w.box,s);
 }
 function openWindow(page,tf='M15',market=null,saved=null){
  const box=document.createElement('section'),tab=document.createElement('button');
  box.className='chartWindow';
  box.innerHTML='<div class="windowBar"><span class="windowCaption"></span><span class="windowSource" aria-label="行情状态"></span><button data-action="min" aria-label="最小化" title="最小化">−</button><button data-action="max" aria-label="最大化" title="最大化">□</button><button data-action="close" aria-label="关闭窗口" title="关闭窗口">×</button></div><iframe class="chartFrame"></iframe>';
  const bar=box.firstElementChild,frame=box.querySelector('iframe');
  bar.firstElementChild.insertAdjacentHTML('afterend','<button data-action="tools" hidden>'+deskIcon('sliders',14)+'工具</button>');
  const w={box,tab,frame,page,tf,market,caption:bar.firstElementChild,max:false,min:false,symbol:market?.symbol,compact:page==='gold'&&!!saved?.compact};
  tab.textContent=w.caption.textContent=frame.title=labels.get(page);
  windows.push(w);strip.append(tab);
  terminal.sortableTab(tab,strip,()=>{
   const order=Array.from(strip.children);
   windows.sort((a,b)=>order.indexOf(a.tab)-order.indexOf(b.tab));
   if(tiled)tile()
  });
  frame.savedChart=saved;
  frame.src=instrumentURL(market,page,tf,true);
  frame.onload=()=>{
   const child=frame.contentWindow;
   child.document.addEventListener('pointerdown',()=>{if(active!==w)focusWindow(w)},true);
   child.document.addEventListener('focusin',()=>{if(active!==w)focusWindow(w)},true);
   w.state=child.chartState;
   showTools(w);
   timeline.sync(w);
   w.symbol=new URL(child.location.href).searchParams.get('symbol');
   title(w);if(active===w)syncStatus()
  };
  if(timeline.time)box.classList.add('blockedFrame');
  stage.append(box);
  place(w,{left:stage.clientWidth*.1,top:stage.clientHeight*.08,width:stage.clientWidth*.8,height:stage.clientHeight*.82});
  tab.onclick=()=>focusWindow(w);
  box.onpointerdown=()=>{if(w!==active)focusWindow(w)};
  bar.onpointerdown=e=>gesture(e,w,'');
  const toggle=()=>{tiled=false;maximize(w,!w.max)};
  bar.ondblclick=e=>{if(!e.target.closest('button'))toggle()};
  bar.onclick=e=>{
   const action=e.target.dataset.action;
   if(e.target.closest('[data-action="tools"]')){w.compact=!w.compact;showTools(w)}
   if(action==='max')toggle();
   if(action==='min'||action==='close')dismiss(w,action==='close')
  };
  for(const edge of ['n','s','e','w','ne','nw','se','sw']){
   const grip=document.createElement('div');
   grip.className='grip '+edge;grip.onpointerdown=e=>gesture(e,w,edge);
   box.append(grip)
  }
  if(saved){
   const r=saved.rect,W=stage.clientWidth,H=stage.clientHeight;
   place(w,{left:r.left*W,top:r.top*H,width:r.width*W,height:r.height*H});
   if(saved.max)maximize(w,true);
   w.min=box.hidden=!!saved.min;
   box.style.zIndex=Number(saved.z)||1;
   topZ=Math.max(topZ,Number(saved.z)||1);
   return
  }
  if(visible().length===1){tiled=false;maximize(w,true)}
  else if(tiled||visible().some(item=>item.max))tile();
  focusWindow(w);
  return w
 }
 function newWindow(){
  const page=active?.page||'gold';
  const tf=(active?.state?.tf||active?.tf)==='M15'?'H1':'M15';
  openWindow(page,tf,marketOf(active))
 }
 $('newWindow').onclick=$('emptyWindow').onclick=newWindow;
 $('tileWindows').onclick=tile;
 function navigate(page,duplicate=false){
  if(page==='replay'){timeline.open();return}
  if(!labels.has(page)||page==='markets')return;
  const m=marketOf(active);
  if(m&&!duplicate&&active.state){active.frame.contentWindow.switchPage(page);title(active);syncStatus();return}
  const existing=windows.filter(w=>isSame(w,m)&&w.page===page).sort((a,b)=>b.box.style.zIndex-a.box.style.zIndex)[0];
  if(existing&&!duplicate)focusWindow(existing);
  else openWindow(page,'M15',m)
 }
 $('nav').onclick=e=>navigate(e.target.dataset.v,e.shiftKey);
 addEventListener('hashchange',()=>navigate(location.hash.slice(1)||'gold'));
 window.changeInstrument=m=>{
  if(!active){openWindow('gold','M15',m);return}
  const w=active;
  if(isSame(w,m))return;
  window.clearChartLink();
  const page=w.page,tf=w.state?.tf||w.tf;
  const saved=w.state?snapshot(w):null;
  if(saved){saved.customMinutes=0;delete saved.panel}
  w.market=m;w.symbol=m?.symbol;w.state=null;w.tf=tf;
  w.box.querySelector('.barQuote')?.remove();
  const source=w.box.querySelector('.windowSource');
  source.textContent=source.dataset.tip='等待行情';source.dataset.tone='normal';
  w.caption.textContent=marketTitle(m)+' · '+tf;
  w.frame.savedChart=saved;
  w.frame.src=instrumentURL(m,page,tf,true);
  S.instrument=m;setInstrumentLabel(m)
 };
 new ResizeObserver(()=>{
  if(tiled)tile();
  else{
   for(const w of windows)if(!w.max&&w.area){
    const r=w.area;
    place(w,{left:r.x*stage.clientWidth,top:r.y*stage.clientHeight,width:r.w*stage.clientWidth,height:r.h*stage.clientHeight})
   }
  }
  for(const w of windows){
   if(w.max)place(w,{left:0,top:0,width:stage.clientWidth,height:stage.clientHeight});
   else if(!tiled||w.min)place(w,w.rect)
  }
 }).observe(stage);
 setInterval(()=>{
  windows.forEach(title);syncStatus();
  if(!timeline.time&&active?.state&&!active.state.instrument&&!active.state.cursor&&!['replay','markets'].includes(active.page))checkAlert()
 },500);
 const saved=!location.hash&&readWorkspace();
 function restoreWorkspace(saved){
  window.mirrorPan=!!saved.mirrorPan;
  link.setAttribute('aria-pressed',String(saved.link!==false));
  for(const v of saved.views)openWindow(v.page,v.tf,parseInstrument(v.instrument),v);
  if(saved.tiled)tile();
  focusWindow(visible().sort((a,b)=>b.box.style.zIndex-a.box.style.zIndex)[0]||windows[0])
 }
 if(saved&&!S.instrument)restoreWorkspace(saved);else openWindow(initial,Object.hasOwn(structureSeconds,params.get('tf'))?params.get('tf'):'M15',S.instrument)
}
