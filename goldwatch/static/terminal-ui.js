'use strict';
// The desktop hosts the palette and messages. Each frame positions its own tips.
window.terminal=(()=>{
 const text=(node,value)=>{if(node.textContent!==value)node.textContent=value};
 function source(s){
  if(s.review||s.barReplay||s.cursor)return ['回放','warn'];
  if(s.instrument){
   if(s.marketError||s.liveFailed)return [s.history.length?'缓存':'暂不可用','warn'];
   if(s.pan)return ['浏览历史','warn'];
   if(s.liveBar)return ['行情更新中','normal'];
   if(s.history.length)return ['收盘行情','normal']
  }else{
   if(s.pan)return ['浏览历史','warn'];
   if(s.online&&s.gold?.live)return ['实时 · MT5','live'];
   if(s.gold?.rows?.length)return [s.online?'MT5 行情':'离线缓存','warn'];
   if(s.history.length)return ['历史行情','warn']
  }
  return ['等待行情','normal']
 }
 function updateQuote(box,s){
  const badge=box.querySelector('.windowSource'),[label,tone]=source(s);
  const blocked=box.classList.contains('blockedFrame');
  if(blocked){
   text(badge,'回放');badge.dataset.tone='warn';badge.dataset.tip='回放期间隐藏实时行情';
   const current=box.querySelector('.barQuote');
   if(current)current.hidden=true;
   return
  }
  text(badge,label);
  badge.dataset.tone=tone;
  badge.dataset.tip=(s.instrument?s.marketError||s.provider:s.gold?.msg)||label;
  let strip=box.querySelector('.barQuote');
  if(!strip){
   strip=document.createElement('div');
   strip.className='barQuote';
   strip.innerHTML='<number-flow></number-flow><b></b><div class="barRange"><small></small><i></i><small></small></div><time></time>';
   badge.before(strip)
  }
  // Only use the chart's rendered series. Never read the full replay archive.
  const row=s.rows?.at(-1);
  strip.hidden=!row||s.pan>0||s.sheet||!['gold','pa','analysis'].includes(s.page);
  if(strip.hidden)return;
  const [at,open,high,low,close]=row,digits=s.precision??2;
  const id=[marketKeys(s.instrument),s.chartLabel||s.tf,at,digits,!!s.review,!!s.barReplay].join('/');
  const flow=strip.querySelector('number-flow');
  if(flow.dataset.bar!==id){
   flow.locales='en-US';
   flow.format={minimumFractionDigits:digits,maximumFractionDigits:digits};
   flow.transformTiming={duration:260,easing:'ease-out'};
   flow.animated=false;
   flow.update(close);
   flow.dataset.bar=id;
   flow.animated=true
  }else if(flow.value!==close)flow.update(close);
  strip.dataset.side=close===open?'flat':close>open?'up':'down';
  text(strip.querySelector('b'),open?(close>open?'+':'')+fmt((close-open)/open*100,2)+'%':'—');
  const [lo,hi]=strip.querySelectorAll('small');
  text(lo,fmt(low,digits));text(hi,fmt(high,digits));
  strip.querySelector('i').style.setProperty('--where',(high>low?clamp((close-low)/(high-low),0,1)*100:50)+'%');
  text(strip.querySelector('time'),'开盘 '+(window.workspaceReplay?.blind?hh(at):dt(at).slice(5,16)));
  strip.dataset.tip='末根 K 线 · '+(s.studyForming?'形成中':'已收盘')+' · 涨跌幅相对本根开盘价 · 横线标出最低、收盘与最高价 · 北京时间'
 }
 function notice(message){
  const stack=$('notice');
  if(!message)return;
  let item=Array.from(stack.children).find(el=>el.firstElementChild.textContent===message);
  if(!item){
   item=document.createElement('div');
   item.innerHTML='<span></span><button aria-label="关闭消息">×</button>';
   item.firstElementChild.textContent=message;
   item.lastElementChild.onclick=()=>item.remove();
   item.onmouseenter=item.onfocusin=()=>clearTimeout(item.expiry);
   item.onmouseleave=item.onfocusout=()=>expire(item)
  }
  stack.prepend(item);
  if(stack.children.length>4)stack.lastElementChild.remove();
  expire(item)
 }
 function expire(item){
  clearTimeout(item.expiry);
  item.expiry=setTimeout(()=>item.remove(),8000)
 }
 function tips(){
  const tip=document.createElement('div');
  tip.className='terminalTip';tip.setAttribute('role','tooltip');
  tip.hidden=true;document.body.append(tip);
  let anchor,timer,title;
  function hide(){
   clearTimeout(timer);tip.hidden=true;
   if(title&&anchor&&!anchor.title)anchor.title=title;
   anchor=null;title=''
  }
  function show(e){
   if(e.pointerType==='touch')return;
   const el=e.target.closest('[data-tip],.appBar button[title],#windowTools button[title],#drawRail button[title],#tools button[title],.windowBar button[title]');
   if(!el||el===anchor||!el.title&&!el.dataset.tip)return;
   hide();anchor=el;title=el.title;
   if(title)el.removeAttribute('title');
   timer=setTimeout(async()=>{
    if(!el.isConnected)return hide();
    tip.textContent=el.dataset.tip||title;
    (el.closest('dialog')||document.body).append(tip);
    tip.style.visibility='hidden';tip.hidden=false;
    const {computePosition,offset,flip,shift}=TerminalUI;
    const point=await computePosition(el,tip,{strategy:'fixed',placement:el.closest('#drawRail')?'right':'bottom',
     middleware:[offset(7),flip({padding:8}),shift({padding:8})]});
    if(anchor===el)Object.assign(tip.style,{left:point.x+'px',top:point.y+'px',visibility:'visible'})
   },300)
  }
  document.addEventListener('pointerover',show);
  document.addEventListener('focusin',e=>{if(e.target.matches(':focus-visible'))show(e)});
  document.addEventListener('pointerout',e=>{if(anchor&&!anchor.contains(e.relatedTarget))hide()});
  for(const type of ['focusout','pointerdown','scroll','keydown','resize','blur'])window.addEventListener(type,hide,true)
 }
 function sortableTab(tab,strip,changed){
  tab.draggable=true;
  tab.setAttribute('aria-keyshortcuts','Alt+ArrowLeft Alt+ArrowRight');
  function move(target,before){
   if(!target||target===tab)return;
   const old=new Map(Array.from(strip.children,b=>[b,b.offsetLeft]));
   strip.insertBefore(tab,before?target:target.nextSibling);
   changed();
   if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
    for(const [b,x] of old)if(x!==b.offsetLeft)b.animate([{transform:'translateX('+(x-b.offsetLeft)+'px)'},{transform:'none'}],{duration:180,easing:'ease-out'})
  }
  tab.ondragstart=e=>{
   e.dataTransfer.effectAllowed='move';
   e.dataTransfer.setData('text/plain',tab.textContent);
   tab.classList.add('moving')
  };
  tab.ondragend=()=>strip.querySelectorAll('.moving,.insertLeft,.insertRight').forEach(el=>el.classList.remove('moving','insertLeft','insertRight'));
  tab.ondragover=e=>{
   if(!strip.querySelector('.moving'))return;
   e.preventDefault();
   const before=e.clientX<tab.getBoundingClientRect().left+tab.offsetWidth/2;
   tab.classList.toggle('insertLeft',before);tab.classList.toggle('insertRight',!before)
  };
  tab.ondragleave=()=>tab.classList.remove('insertLeft','insertRight');
  tab.ondrop=e=>{
   e.preventDefault();
   const moving=strip.querySelector('.moving');
   if(moving){
    moving.moveTab(tab,tab.classList.contains('insertLeft'));
    moving.ondragend()
   }
  };
  tab.moveTab=move;
  tab.onkeydown=e=>{
   if(!e.altKey||!['ArrowLeft','ArrowRight'].includes(e.key))return;
   e.preventDefault();e.stopPropagation();
   const left=e.key==='ArrowLeft';
   move(left?tab.previousElementSibling:tab.nextElementSibling,left);tab.focus()
  }
 }
 function palette(){
  const dlg=$('palette'),query=$('commandQuery'),list=$('commandList');
  const symbols={
   '综合看盘':'M5 3v18m-2-12h4v7H3zM12 2v17m-2-14h4v7h-4zM19 7v15m-2-11h4v7h-4z',
   '足迹与深度':'M3 5h12M3 10h8M3 15h16M3 20h10',
   'PA 诊断':'M2 12h5l3-8 4 16 3-8h5',
   '结构分析':deskGlyphs.trend,
   '视图':'M4 3h16v18H4zM8 8h8m-8 4h8m-8 4h4',
   '切换周期':'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 6v6l4 2',
   '图表':deskGlyphs.sliders,'工作区':deskGlyphs.workspace,'常用标的':deskGlyphs.bars
  };
  let commands=[],hits=[],active=0;
  function build(){
   const doc=document.querySelector('.focused .chartFrame')?.contentDocument||document;
   const state=doc.defaultView.chartState||S;
   commands=[];
   const add=(group,name,keywords,run,icon)=>commands.push({group,name,keywords,run,icon});
   const action=(group,name,id,keywords='')=>{
    const button=$(id);
    if(button&&!button.hidden&&!button.disabled)add(group,name,keywords,()=>button.click(),
     button.querySelector('svg')||document.querySelector('#palette .commandSearch svg'))
   };
   action('常用','搜索标的','marketPicker','symbol 股票 代码');
   action('常用','市场总览','openOverview','market 行情 自选');
   action('常用','后台预警','openWatch','alert 提醒');
   action('常用','切换 AI 分析面板','aiToggle','助手');
   action('常用','切换回放工具栏','replayMode','replay 历史 训练');
   for(const b of $('nav').children)add('视图',b.textContent,b.dataset.v,()=>b.click());
   if(doc.defaultView.chartState&&!state.sheet&&['gold','analysis','pa'].includes(state.page)){
    for(const tf of ['M1','M5','M15','H1','H4','D1']){
     const button=doc.querySelector('#tools [data-c="'+tf+'"]');
     const label=tf.slice(1)+({M:'分钟',H:'小时',D:'日线'})[tf[0]];
     if(button&&!button.disabled)add('切换周期',tf+' · '+label,'',()=>doc.querySelector('#tools [data-c="'+tf+'"]')?.click())
    }
    const studies=doc.getElementById('studies');
    if(studies)add('图表','指标中心','研究 因子 回测 pine',()=>doc.getElementById('studies')?.click())
   }
   action('工作区','新建图表窗口','newWindow');
   action('工作区','平铺图表','tileWindows');
   action('工作区','多图布局','multiChart');
   action('工作区','保存或切换工作区','workspace');
   action('工作区','显示与数据源设置','settings','模型 API');
   if(!window.workspaceReplay?.time&&!window.workspaceReplay?.blind&&!state.barReplay)
    for(const [src,symbol,name] of presets){
     if(src==='tv')continue;
     add('常用标的',name+' · '+symbol,groups[src],()=>{
      const m=parseInstrument({source:src,symbol});
      if(window.changeInstrument)window.changeInstrument(m);
      else location.assign(instrumentURL(m,S.page,S.tf,false))
     })
    }
   text($('commandContext'),marketTitle(state.instrument)+'  /  '+(state.chartLabel||state.tf))
  }
  function highlight(index,scroll=true){
   if(!hits.length){query.removeAttribute('aria-activedescendant');return}
   active=(index+hits.length)%hits.length;
   const selected=$('cmd-'+active);
   list.querySelector('[aria-selected=true]')?.setAttribute('aria-selected','false');
   selected.setAttribute('aria-selected','true');
   query.setAttribute('aria-activedescendant',selected.id);
   if(scroll)selected.scrollIntoView({block:'nearest'})
  }
  function render(){
   const normalize=value=>value.toLowerCase().replace(/\s+/g,'');
   const key=normalize(query.value);
   hits=commands.filter(c=>!key||normalize(c.name+c.keywords+c.group).includes(key));
   list.replaceChildren();
   let group='';
   hits.forEach((cmd,i)=>{
    if(group!==cmd.group){
     group=cmd.group;
     const heading=document.createElement('small');
     heading.textContent=group;heading.setAttribute('role','presentation');list.append(heading)
    }
    const row=document.createElement('div');
    row.setAttribute('role','option');row.id='cmd-'+i;row.textContent=cmd.name;
    if(cmd.icon)row.prepend(cmd.icon.cloneNode(true));
    else{
     const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
     const path=document.createElementNS(svg.namespaceURI,'path');
     path.setAttribute('d',symbols[cmd.name]||symbols[cmd.group]);
     svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
     svg.append(path);row.prepend(svg)
    }
    row.onpointermove=()=>highlight(i,false);row.onclick=()=>run(i);
    list.append(row)
   });
   if(!hits.length)list.textContent='没有匹配项，请换个关键词';
   list.scrollTop=0;highlight(0,false)
  }
  function run(i){
   if(!hits[i])return;
   dlg.close();hits[i].run()
  }
  $('commands').onclick=()=>{
   if(dlg.open){dlg.close();return}
   if(document.querySelector('dialog[open]'))return;
   build();query.value='';render();dlg.showModal();query.focus()
  };
  $('commandClose').onclick=()=>dlg.close();
  dlg.onclick=e=>{if(e.target===dlg)dlg.close()};
  dlg.onkeydown=e=>{
   e.stopPropagation();
   if(e.isComposing||e.target!==query)return;
   if(e.key==='Enter'){e.preventDefault();run(active)}
   if(['ArrowDown','ArrowUp'].includes(e.key)){
    e.preventDefault();highlight(active+(e.key==='ArrowDown'?1:-1))
   }
  };
  query.oninput=render
 }
 function start(){
  tips();
  if(!pane)palette();
  document.addEventListener('keydown',e=>{
   if(e.isComposing||e.altKey||e.shiftKey||!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='k')return;
   if(document.querySelector('dialog[open]:not(#palette)')||e.target.closest('textarea,[contenteditable],input:not(#commandQuery)'))return;
   e.preventDefault();e.stopPropagation();
   if(!e.repeat)(pane?parent.document:document).getElementById('commands').click()
  },true);
  if(!pane&&window.chartState){
   const picker=$('marketPicker');
   setInterval(()=>{
    const [label,tone]=source(S);
    picker.dataset.status=label;picker.dataset.tone=tone;
    picker.setAttribute('aria-label','搜索标的 · '+picker.textContent+' · '+label)
   },500)
  }
 }
 return {start,notice,sortableTab,updateQuote}
})();
