'use strict';
// Layout state is per frame. New frames inherit the last saved layout for this mode.
const panelLayouts=new Map();
function layoutState(){
 const key='goldwatch.layout.'+S.page;
 if(!panelLayouts.has(key)){
  let saved;
  try{saved=JSON.parse(localStorage.getItem(key))}catch{}
  panelLayouts.set(key,{key,blocks:{},...saved})
 }
 return panelLayouts.get(key)
}
function saveLayout(state){
 try{localStorage.setItem(state.key,JSON.stringify(state))}catch{}
}
function divider(axis,name,begin,reset){
 const bar=document.createElement('div');
 bar.className='divider '+axis;bar.title=name+' · 双击还原';
 bar.setAttribute('role','separator');bar.setAttribute('aria-label',name);
 bar.setAttribute('aria-orientation',axis==='vertical'?'vertical':'horizontal');
 bar.ondblclick=reset;
 bar.onpointerdown=e=>{
  if(e.button!==0)return;
  e.preventDefault();bar.setPointerCapture(e.pointerId);S.resizingBlock=bar.closest('.blockContent,#insights,#paPanel')!=null;
  const move=begin(),state=layoutState();
  bar.onpointermove=p=>move(p.clientX-e.clientX,p.clientY-e.clientY);
  bar.onlostpointercapture=()=>{S.resizingBlock=false;bar.onpointermove=null;saveLayout(state)}
 };
 return bar
}
function sectionBlocks(container){
 const state=layoutState();
 for(const head of container.querySelectorAll(':scope > h3:not(.foldable)')){
  const key=head.firstChild.textContent.split('·')[0].trim();
  const cfg=state.blocks[key]??={};
  const content=document.createElement('div');
  content.className='blockContent';
  while(head.nextElementSibling&&!head.nextElementSibling.matches('h3,.paSource')){
   content.append(head.nextElementSibling)
  }
  head.classList.add('foldable');
  const toggle=document.createElement('button');
  toggle.type='button';toggle.className='foldButton';
  head.prepend(toggle);
  const resize=divider('horizontal','调整'+key+'高度',()=>{
   const h=content.offsetHeight;
   return (_,dy)=>{cfg.height=clamp(h+dy,48,1200);content.style.height=cfg.height+'px'}
  },()=>{delete cfg.height;content.style.height='';saveLayout(state)});
  head.after(content,resize);
  function sync(){
   toggle.textContent=cfg.closed?'▸':'▾';
   toggle.title=(cfg.closed?'展开':'收起')+key;
   toggle.setAttribute('aria-label',toggle.title);
   toggle.setAttribute('aria-expanded',String(!cfg.closed));
   content.hidden=resize.hidden=!!cfg.closed;
   if(cfg.height)content.style.height=cfg.height+'px'
  }
  head.onclick=e=>{
   if(e.target.closest('button')&&e.target!==toggle)return;
   e.stopPropagation();cfg.closed=!cfg.closed;sync();saveLayout(state)
  };
  sync()
 }
}
function watchSections(){
 for(const panel of [$('paPanel'),$('insights')]){
  if(!panel)continue;
  const update=()=>sectionBlocks(panel);
  new MutationObserver(update).observe(panel,{childList:true,subtree:true});
  update()
 }
}
function setupLayout(){
 const body=document.body,work=$('work'),main=work.parentElement;
 const state=layoutState();
 const side=body.matches('.withPA,.analysis');
 const playback=body.classList.contains('keepPlayback');
 const panel=S.panel!=='none'&&!S.vol;
 const wide=()=>main.clientWidth>=(S.page==='markets'?980:690);
 if(S.page==='brief'){work.applyLayout=null;for(const cls of ['splitSide','stackSide','onlySide','sideOff','mainOff'])body.classList.remove(cls);return}
 if(!document.querySelector('#sideDivider')){
  const sideBar=divider('vertical','调整侧栏宽度',()=>{
   const w=main.clientWidth-work.offsetWidth;
   return dx=>{layoutState().width=clamp(w-dx,270,main.clientWidth-270);work.applyLayout()}
  },()=>{delete layoutState().width;work.applyLayout();saveLayout(layoutState())});
  sideBar.id='sideDivider';main.append(sideBar);
  const stackBar=divider('horizontal','调整上下区域高度',()=>{
   const height=work.offsetHeight;
   return (_,dy)=>{layoutState().stack=clamp(height+dy,190,Math.max(500,innerHeight));work.applyLayout()}
  },()=>{delete layoutState().stack;work.applyLayout();saveLayout(layoutState())});
  stackBar.id='stackDivider';work.after(stackBar);
  const subBar=divider('horizontal','调整副图高度',()=>{
   const height=$('sub').offsetHeight;
   return (_,dy)=>{layoutState().bottom=clamp(height-dy,65,Math.max(65,work.clientHeight-180));work.applyLayout()}
  },()=>{delete layoutState().bottom;work.applyLayout();saveLayout(layoutState())});
  subBar.id='subDivider';work.append(subBar);
  const volumeBar=divider('horizontal','调整量柱高度',()=>{
   const h=$('price').clientHeight,initial=S.volumeFraction;
   return (_,dy)=>{layoutState().volume=clamp(initial-dy/h,.07,.65);work.applyLayout();draw()};
  },()=>{delete layoutState().volume;work.applyLayout();saveLayout(layoutState());draw()});
  volumeBar.id='volumeDivider';$('chart').append(volumeBar);
  new ResizeObserver(()=>work.applyLayout?.()).observe(main);
  watchSections()
 }
 function apply(){
  const full=body.classList.contains('full');
  const showSide=side&&!state.sideOff&&!full;
  const showSub=panel&&!full;
  S.volumeOnly=!!(state.mainOff&&S.vol&&!full);
  body.classList.toggle('volumeOnly',S.volumeOnly);
  const hideMain=state.mainOff&&!S.volumeOnly&&(showSub||showSide);
  const onlySide=hideMain&&!showSub;
  const split=showSide&&wide()&&!onlySide;
  const width=clamp(state.width||Math.max(350,main.clientWidth*.28),270,main.clientWidth-270);
  main.style.setProperty('--sideWidth',width+'px');
  work.style.setProperty('--subHeight',state.bottom?state.bottom+'px':S.page==='flow'?'16%':'24%');
  body.classList.toggle('splitSide',split);
  body.classList.toggle('sideOff',side&&!showSide);
  body.classList.toggle('mainOff',!!hideMain);
  body.classList.toggle('onlySide',!!onlySide);
  body.classList.toggle('stackSide',showSide&&!split&&!onlySide);
  $('sideDivider').hidden=!split;
  work.style.setProperty('--stackHeight',state.stack?state.stack+'px':'max(340px,72dvh)');
  $('subDivider').hidden=!showSub||!!hideMain;
  $('volumeDivider').hidden=!S.vol||S.volumeOnly;
  S.volumeFraction=state.volume||.16;
  $('volumeDivider').style.bottom='calc('+S.volumeFraction*100+'% + 24px)';
  work.style.gridTemplateRows='var(--plotToolbarHeight,42px) '+(hideMain?'0px':'minmax(0,1fr)')+
   (typeof Lab==='undefined'?'':Lab.height())+(typeof Studies==='undefined'?'':Studies.height())+(playback&&!full?' 40px':'')+(showSub?(hideMain?' minmax(0,1fr)':' clamp(60px,var(--subHeight),max(60px,100% - 175px))'):'');
  $('subDivider').style.bottom=playback?'calc(clamp(60px,var(--subHeight),max(60px,100% - 175px)) + 36px)':'calc(clamp(60px,var(--subHeight),max(60px,100% - 175px)) - 4px)'
 }
 work.applyLayout=apply;work.applyLayout();
 const menu=document.createElement('div');menu.id='partsMenu';menu.popover='auto';
 $('partsMenu')?.remove();body.append(menu);
 const button=document.createElement('button');button.textContent='布局 ▾';button.popoverTargetElement=menu;
 const pen=$('tools').querySelector('[data-c="pen"]');
 if(pen)pen.before(button);else $('tools').prepend(button);
 button.onclick=()=>{
  const rect=button.getBoundingClientRect();
  menu.style.left=Math.max(4,rect.left)+'px';menu.style.top=rect.bottom+4+'px'
 };
 function reopen(){
  S.full=false;
  if(S.page==='markets'){controls();draw()}else layout()
 }
 function option(name,on,change){
  const label=document.createElement('label'),input=document.createElement('input');
  input.type='checkbox';input.checked=on;
  input.onchange=()=>{change(input.checked);saveLayout(state);reopen()};
  label.append(input,name);menu.append(label)
 }
 option('主图',!body.classList.contains('mainOff')&&!S.volumeOnly,on=>{
  state.mainOff=!on;
  if(!on&&!panel&&!S.vol){
   if(side)state.sideOff=false;
   else selectPanel(S.page==='flow'?'delta':'er')
  }
 });
 if(side)option('右侧分析栏',!state.sideOff,on=>{state.sideOff=!on;if(!on&&!panel&&!S.vol)state.mainOff=false});
 function selectPanel(value){
  const select=$('panelChoice');
  if(S.page==='flow'&&S.flowKind==='volume'&&value!=='none')value='ticks';
  select.value=value;select.dispatchEvent(new Event('change'))
 }
 option('副图',S.panel!=='none',on=>{
  if(!on){state.previous=S.panel;state.mainOff=false}
  selectPanel(on?(state.previous||({pa:'frames',flow:'delta',gold:'auto'}[S.page]||'er')):'none')
 });
 const reset=document.createElement('button');reset.textContent='还原布局';
 reset.onclick=()=>{
  panelLayouts.delete(state.key);
  try{localStorage.removeItem(state.key)}catch{}
  if(typeof PA!=='undefined'&&usingPA()&&PA.data?.selected)paPanel();
  reopen()
 };
 menu.append(reset)
}
