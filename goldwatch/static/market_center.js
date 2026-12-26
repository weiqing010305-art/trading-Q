'use strict';
(()=>{
 const center=$('marketCenter');
 let view='',timer=0,revision=0,scope='all',tf='D1',query='',sort='default',desc=true,board=[],watch;
 const favKey='goldwatch.overview.favorites';
 let favorites=new Set(),pageIndex=0,pageSize=20;
 try{favorites=new Set(JSON.parse(localStorage.getItem(favKey)||'[]'))}catch{}
 const table=TerminalUI.createTable({
  data:[],state:{},onStateChange:()=>{},autoResetPageIndex:false,
  columns:[
   {id:'symbol',accessorFn:r=>r.symbol,filterFn:({original:r},id,filter)=>
    (filter.scope==='all'||(filter.scope==='favorites'?favorites.has(marketKeys(r)):filter.scope===r.source))&&
    (r.name+r.symbol).toUpperCase().includes(filter.search)},
   ...['price','change'].map(id=>({id,accessorFn:r=>r[id]??undefined,sortUndefined:'last',sortingFn:'basic'}))
  ],
  getCoreRowModel:TerminalUI.getCoreRowModel(),getFilteredRowModel:TerminalUI.getFilteredRowModel(),
  getSortedRowModel:TerminalUI.getSortedRowModel(),getPaginationRowModel:TerminalUI.getPaginationRowModel()
 });
 const fmtValue=n=>n==null?'—':fmt(n,n<.1?7:n<10?4:n<1000?3:2);
 const percent=n=>n==null?'—':(n>0?'+':'')+fmt(n,2)+'%';
 const side=n=>n>0?'up':n<0?'down':'flat';
 const at=t=>t?dt(t).slice(5,16):'—';
 const clock=t=>t?dt(t).slice(11,19):'—';
 const market=s=>s==='mt5'?'黄金':groups[s]||s;
 const icon=(path)=>'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="'+path+'"/></svg>';
 $('openOverview').insertAdjacentHTML('afterbegin',icon('M3 4h7v7H3zM14 4h7v4h-7zM3 15h7v5H3zM14 12h7v8h-7z'));
 $('openWatch').insertAdjacentHTML('afterbegin',icon('M6 9a6 6 0 0 1 12 0v5l2 3H4l2-3zM10 20h4'));
 function open(tab){
  if(S.review||window.workspaceReplay?.time||window.workspaceReplay?.blind||window.aiChart?.()?.barReplay){
   notify('请先退出回放再查看实时行情与预警');return
  }
  view=tab;clearTimeout(timer);revision++;
  center.innerHTML='<div class="mcTop"><strong id="centerTitle">金衡</strong>'+
   ['overview','watch'].map((k,i)=>'<button data-view="'+k+'" aria-pressed="'+(k===tab)+'">'+['市场总览','后台预警'][i]+'</button>').join('')+
   '<span class="push"></span><span class="mcNote" id="mcTime"></span><button id="closeCenter" aria-label="返回图表">返回图表　×</button></div><div id="mcContent"></div>';
  if(!center.open)center.showModal();
  $('closeCenter').onclick=()=>center.close();
  for(const b of center.querySelectorAll('[data-view]'))b.onclick=()=>open(b.dataset.view);
  if(tab==='overview')overview();else watchView()
 }
 $('openOverview').onclick=()=>open('overview');
 $('openWatch').onclick=()=>open('watch');
 center.onclose=()=>{clearTimeout(timer);revision++;view='';center.replaceChildren()};
 function overview(){
  const options=['all','favorites','mt5','cn','hk','us','sina','yahoo','okx','swap'];
  $('mcContent').innerHTML='<div class="mcTitle"><div><h2>跨市场行情</h2><span class="mcNote">对比上根收盘 · 无报价时显示收盘价 · 北京时间</span></div>'+
   '<div class="mcFilters"><input id="mcFilter" type="search" aria-label="筛选标的" placeholder="筛选名称或代码"><select id="mcTF" aria-label="对比周期"><option value="D1">日线</option><option value="M15">15 分钟</option></select></div></div>'+
   '<div id="mcScope">'+options.map(s=>'<button data-scope="'+s+'" aria-pressed="'+(s===scope)+'">'+(s==='favorites'?'☆ 自选':market(s))+'</button>').join('')+'</div>'+
   '<div id="mcStats"></div><div class="mcScroll"><table id="marketTable"><thead><tr><th>标的</th><th>市场</th>'+
   '<th><button data-sort="price">最新价</button></th><th><button data-sort="change">涨跌幅</button></th><th>近 20 根</th><th>报价 / K 线起点</th><th>来源</th><th>状态</th></tr></thead><tbody id="mcBody"></tbody></table></div>'+
   '<div class="mcBottom"><span id="mcCoverage" role="status"></span><div id="mcPages">'+
   '<select id="mcSize" aria-label="每页标的数"><option value="10">10 条</option><option value="20">20 条</option><option value="0">全部</option></select>'+
   '<button id="mcPrev" aria-label="上一页">‹</button><output id="mcPage"></output><button id="mcNext" aria-label="下一页">›</button></div></div>';
  function resetPage(index=0){
   pageIndex=index;center.querySelector('.mcScroll').scrollTop=0;renderBoard()
  }
  $('mcSize').value=pageSize;
  $('mcSize').onchange=e=>{pageSize=+e.target.value;resetPage()};
  $('mcPrev').onclick=()=>resetPage(pageIndex-1);
  $('mcNext').onclick=()=>resetPage(pageIndex+1);
  $('mcTF').value=tf;$('mcFilter').value=query;
  $('mcFilter').oninput=e=>{query=e.target.value;resetPage()};
  $('mcTF').onchange=e=>{tf=e.target.value;board=[];resetPage();refreshBoard()};
  $('mcScope').onclick=e=>{
   if(!e.target.dataset.scope)return;
   scope=e.target.dataset.scope;
   for(const b of $('mcScope').children)b.setAttribute('aria-pressed',b.dataset.scope===scope);
   resetPage()
  };
  for(const b of center.querySelectorAll('[data-sort]'))b.onclick=()=>{
   if(sort!==b.dataset.sort){sort=b.dataset.sort;desc=true}
   else if(desc)desc=false;
   else sort='default';
   resetPage()
  };
  $('mcBody').onclick=e=>{
   const row=e.target.closest('tr[data-row]');if(!row)return;
   const item=board[+row.dataset.row],m=parseInstrument(item);
   if(e.target.closest('.mcStar')){
    const key=marketKeys(item);
    if(favorites.has(key))favorites.delete(key);else favorites.add(key);
    try{localStorage.setItem(favKey,JSON.stringify([...favorites]))}catch{$('mcTime').textContent='自选仅本次有效'}
    renderBoard();return
   }
   center.close();
   if(window.changeInstrument)window.changeInstrument(m);
   else location.assign(instrumentURL(m,S.page,S.tf,false))
  };
  board=[];resetPage();refreshBoard()
 }
 async function refreshBoard(){
  clearTimeout(timer);const id=++revision;
  try{
   const data=await get('overview?tf='+tf);
   if(id!==revision)return;
   board=data.items;$('mcTime').textContent='检查于 '+clock(data.now);
   renderBoard()
  }catch{
   if(id!==revision)return;
   $('mcTime').textContent='连接中断 · 5 秒后重试';
   board=board.map(r=>({...r,status:null,stale:true,loading:false}));renderBoard()
  }
  timer=setTimeout(refreshBoard,board.some(r=>!r.stale||r.loading)?1200:5000)
 }
 function line(r){
  if(!r.prices?.length)return '—';
  const min=Math.min(...r.prices),span=Math.max(...r.prices)-min;
  const step=108/(r.prices.length-1||1);
  const ys=r.prices.map(p=>span?26-23*(p-min)/span:15);
  // Keep each sample and each local extremum on the curve.
  let path='M0 '+ys[0];
  for(let i=1;i<ys.length;i++){
   const x=i*step;
   path+=' C'+(x-step*.6)+' '+ys[i-1]+' '+(x-step*.4)+' '+ys[i]+' '+x+' '+ys[i]
  }
  return '<svg class="mcSpark '+side(r.change)+'" viewBox="0 0 108 30" aria-label="近期价格走势"><path fill="none" stroke="currentColor" stroke-width="1.5" d="'+path+'"/></svg>'
 }
 function status(r){
  if(r.status)return r.status;
  if(r.stale&&r.price!=null)return '缓存';
  if(r.source==='mt5'&&r.price==null){
   return S.gold?.msg==='MT5 未启动'?'MT5 未启动':'等待 MT5 行情'
  }
  if(r.loading)return '更新中';
  return r.stale||r.price==null?'暂缺':'收盘'
 }
 function renderBoard(){
  const size=pageSize||Math.max(1,board.length);
  table.setOptions(old=>({...old,data:board,state:{
   columnFilters:[{id:'symbol',value:{scope,search:query.trim().toUpperCase()}}],
   sorting:sort==='default'?[]:[{id:sort,desc}],pagination:{pageIndex,pageSize:size}
  }}));
  const rows=table.getFilteredRowModel().rows.map(r=>r.original);
  const pages=Math.max(1,table.getPageCount());
  if(pageIndex>=pages){pageIndex=pages-1;return renderBoard()}
  $('mcPrev').disabled=!pageIndex;
  $('mcNext').disabled=pageIndex+1>=pages;
  $('mcPage').value=(pageIndex+1)+' / '+pages;
  $('mcScope').querySelector('[data-scope=favorites]').textContent='★ 自选 '+favorites.size;
  for(const b of center.querySelectorAll('[data-sort]')){
   const on=b.dataset.sort===sort;
   b.parentElement.setAttribute('aria-sort',on?(desc?'descending':'ascending'):'none');
   b.textContent=(b.dataset.sort==='price'?'最新价':'涨跌幅')+(on?(desc?' ↓':' ↑'):' ↕')
  }
  const valid=rows.filter(r=>!r.stale&&r.change!=null);
  const up=valid.filter(r=>r.change>0).length,down=valid.filter(r=>r.change<0).length,flat=valid.length-up-down;
  const rank=[...valid].sort((a,b)=>b.change-a.change);
  const winner=rank[0],loser=rank.at(-1);
  const stat=(name,r)=>'<div><small>'+name+'</small><strong>'+(r?'<span>'+safe(r.name)+'</span> <em class="'+side(r.change)+'">'+percent(r.change)+'</em>':'—')+'</strong></div>';
  $('mcStats').innerHTML='<div class="mcBreadth"><small>当前范围 · 有效 '+valid.length+' / '+rows.length+'</small>'+
   '<strong><em class="up">上涨 '+up+'</em>　平盘 '+flat+'　<em class="down">下跌 '+down+'</em></strong>'+
   '<div class="mcBar"><i style="flex:'+up+'"></i><i style="flex:'+flat+'"></i><i style="flex:'+down+'"></i></div></div>'+
   stat('涨跌幅最高',winner)+stat('涨跌幅最低',loser);
  const body=$('mcBody'),old=new Map(Array.from(body.rows,tr=>[tr.dataset.key,tr]));
  const focused=document.activeElement?.closest('#mcBody button');
  table.getRowModel().rows.forEach(({original:r,index},i)=>{
   const key=marketKeys(r),starred=favorites.has(key);
   let tr=old.get(key);
   if(!tr){
    tr=document.createElement('tr');tr.dataset.key=key;
    tr.innerHTML='<td><div class="mcName"><button class="mcOpen"><b></b><small></small><small class="inlineMarket"></small></button><button class="mcStar"></button></div></td><td></td><td></td><td></td><td></td><td></td><td></td><td><span class="mcQuoteState"></span></td>'
   }
   old.delete(key);tr.dataset.row=index;
   const [name,venue,price,change,spark,time,provider,state]=tr.cells;
   const star=name.querySelector('.mcStar');
   star.textContent=starred?'★':'☆';star.setAttribute('aria-pressed',String(starred));
   star.setAttribute('aria-label',(starred?'移出自选 ':'加入自选 ')+r.name);
   name.querySelector('b').textContent=r.name;
   name.querySelector('small').textContent=r.symbol;
   name.querySelector('.inlineMarket').textContent=venue.textContent=market(r.source);
   price.textContent=fmtValue(r.price);change.textContent=percent(r.change);change.className=side(r.change);
   spark.innerHTML=line(r);
   time.textContent=r.quoteAt?clock(r.quoteAt):at(r.stamp);
   provider.textContent=r.provider||(r.source==='mt5'?'MT5':'—');
   state.dataset.tip='获取时间 '+clock(r.fetched);
   state.firstChild.dataset.state=r.stale?'stale':r.price==null?'missing':'normal';
   state.firstChild.textContent=status(r);
   if(body.rows[i]!==tr)body.insertBefore(tr,body.rows[i]||null)
  });
  for(const tr of old.values())tr.remove();
  if(!rows.length){
   const empty=body.insertRow().insertCell();empty.colSpan=8;
   empty.textContent=!board.length?'正在获取行情…':scope==='favorites'&&!favorites.size?'点击标的旁的星号加入自选':'没有匹配标的，试试其他分类。'
  }
  if(focused&&document.activeElement!==focused)(focused.isConnected?focused:$('mcFilter')).focus({preventScroll:true});
  $('mcCoverage').textContent='共 '+rows.length+' 个标的'+(valid.length!==rows.length?' · '+(rows.length-valid.length)+' 个未计入统计':'')
 }
 function watchView(){
  const current=typeof aiChart==='function'?aiChart():null;
  const allow=(source,code)=>source!=='tv'&&(source!=='mt5'||!code||code==='XAUUSD');
  const chart=S.instrument||{source:'mt5',symbol:'XAUUSD'};
  $('mcContent').innerHTML='<div class="mcTitle"><div><h2>收盘价预警</h2><div class="mcNote">金衡服务运行时每轮约 30 秒检查一次。关闭浏览器后继续监测，电脑休眠或服务停止时暂停。</div></div>'+
   (chart.source==='mt5'&&chart.symbol==='XAUUSD'?'<button id="instantGold">黄金即时提醒 · 仅本页</button>':'')+'</div>'+
   '<div class="watchGrid"><section><h3>新增规则</h3><form id="watchAdd">'+
   '<div><label for="watchSymbol">预警标的</label><button type="button" id="watchSymbol" aria-haspopup="dialog" title="搜索并选择预警标的"><span></span>'+icon('M10 3a7 7 0 1 0 0 14 7 7 0 1 0 0-14M15 15l6 6')+'</button></div>'+
   '<label>周期<select name="tf"></select></label>'+
   '<label>触发条件<select name="direction"><option value="up">收盘价上穿</option><option value="down">收盘价下穿</option></select></label>'+
   '<label>目标价<input name="price" inputmode="decimal" type="number" min="0" step="any" required placeholder="输入价格"></label>'+
   '<label><input name="feishu" type="checkbox" disabled> 同时推送至飞书群</label><button class="on" type="submit">添加后台预警</button></form>'+
   '<p>首个收盘价作为基准。只推送最新一根的触发，超过周期结束时间 30 分钟的信号仅在本机记录。</p>'+
   '<details id="watchChannel"><summary>飞书机器人 <span id="channelState"></span></summary>'+
   '<form id="watchConnect" autocomplete="off"><label>Webhook<input type="password" name="hook" required autocomplete="new-password" placeholder="飞书群自定义机器人地址"></label>'+
   '<label>签名密钥（选填）<input type="password" name="secret" autocomplete="new-password"></label><p>由 Windows 加密保存在本机。保存不会发消息，更换机器人后需逐条重新授权。</p>'+
   '<button type="submit">保存连接</button><button type="button" id="disconnectWatch">解除连接</button></form></details>'+
   '<p id="watchMsg" role="status"></p></section><section id="watchHistory"><h3>监控规则</h3><div id="watchRules"></div><h3>触发记录</h3><div id="watchEvents"></div></section></div>';
  const form=$('watchAdd');
  if($('instantGold'))$('instantGold').onclick=()=>{center.close();$('alarm').click()};
  $('watchChannel').ontoggle=e=>{if(e.target.open)e.target.scrollIntoView({block:'nearest'})};
  const picker=$('watchSymbol'),{tf,price}=form.elements;
  let selected=null,request=0,edited=false;
  async function suggestPrice(){
   const id=++request;
   price.value='';
   price.placeholder='获取收盘价…';
   const params={...selected,tf:tf.value};
   try{
    const data=await get('market?'+new URLSearchParams(params));
    if(id!==request||!form.isConnected||price.value||edited)return;
    if(!data.stale&&Object.keys(params).every(k=>data[k]===params[k])&&data.rows?.length)
     price.value=data.rows.at(-1)[4]
   }catch{ /* A rule can still be set manually while the feed is offline. */ }
   finally{if(id===request)price.placeholder='输入目标价'}
  }
  function choose(m,name){
   if(selected&&marketKeys(m)===marketKeys(selected))return;
   const period=tf.value||current?.tf||S.tf;
   selected={source:m.source,symbol:m.symbol};
   const label=name&&name!=='按代码查看'?name+' · ':'';
   picker.querySelector('span').textContent=label+m.symbol+' · '+market(m.source);
   tf.replaceChildren(...Object.keys(structureSeconds).filter(k=>supportedPeriod(m,k)).map(k=>new Option(k,k)));
   tf.value=supportedPeriod(m,period)?period:'H1';
   form.querySelector('[type=submit]').disabled=false;
   edited=false;
   $('watchMsg').textContent='';
   suggestPrice()
  }
  picker.onclick=()=>openSymbolSearch({onPick:choose,allow});
  price.oninput=()=>{edited=true;request++;price.placeholder='输入目标价'};
  tf.onchange=()=>{if(!edited)suggestPrice()};
  if(allow(chart.source,chart.symbol)){
   choose(chart,presets.find(([src,code])=>src===chart.source&&code===chart.symbol)?.[2])
  }else{
   picker.querySelector('span').textContent='搜索并选择标的';
   form.querySelector('[type=submit]').disabled=true;
   $('watchMsg').textContent='当前图表暂不支持后台预警，请选择其他标的。'
  }
  form.onsubmit=e=>{e.preventDefault();if(!selected)return;updateWatch({action:'add',...selected,tf:tf.value,direction:form.elements.direction.value,
    price:Number(form.elements.price.value),feishu:form.elements.feishu.checked})};
  $('watchConnect').onsubmit=e=>{e.preventDefault();updateWatch({action:'configure',...Object.fromEntries(new FormData(e.target))})};
  $('disconnectWatch').onclick=()=>{if(confirm('解除飞书连接并关闭所有规则的群推送？'))updateWatch({action:'disconnect'})};
  $('watchRules').onclick=e=>{
   const {act,id}=e.target.dataset;if(!act)return;
   if(act==='remove'&&!confirm('删除这条预警？已触发的记录将保留。'))return;
   updateWatch({action:act,id:+id})
  };
  updateWatch()
 }
 async function updateWatch(body){
  clearTimeout(timer);const id=++revision;
  try{
   const r=await fetch('/api/watch',body?{method:'POST',headers:{'Content-Type':'application/json','X-Goldwatch':'pa'},body:JSON.stringify(body)}:{cache:'no-store'});
   const result=await r.json();if(id!==revision)return;
   if(!r.ok)throw Error(result.detail||'预警服务暂不可用');
   watch=result;
   if(body){
    $('watchMsg').textContent=body.action==='configure'?'已保存在本机，尚未验证群投递。':'已更新';
    if(body.action==='configure'||body.action==='disconnect')$('watchMsg').scrollIntoView({block:'nearest'});
    if(body.action==='configure')$('watchConnect').reset()
   }
   $('channelState').textContent=watch.configured?'已配置':'未配置';
   $('disconnectWatch').hidden=!watch.configured;
   const check=$('watchAdd').elements.feishu;
   check.disabled=!watch.configured;if(check.disabled)check.checked=false;
   $('mcTime').textContent=watch.lastRun?'上次检查 '+clock(watch.lastRun):'服务准备中';
   $('watchRules').innerHTML=watch.rules.map(w=>{
    const btn=(act,label)=>'<button data-id="'+w.id+'" data-act="'+act+'">'+label+'</button>';
    return '<article><div><b>'+safe(w.symbol)+' · '+w.tf+' '+(w.direction==='up'?'上穿':'下穿')+' '+w.price+'</b>'+
      '<small>'+(w.enabled?w.state:'已暂停')+' · '+(w.stamp?at(w.stamp)+' 收 '+fmtValue(w.last):'等待行情')+'</small></div>'+
      (watch.configured?btn('push',w.feishu?'停用飞书':'启用飞书'):'')+btn('toggle',w.enabled?'暂停':'继续')+btn('remove','删除')+'</article>'
   }).join('')||'<p>还没有规则。请在新增规则中选择预警标的、周期和目标价。</p>';
   $('watchEvents').innerHTML=watch.events.map(item=>'<article><div>'+safe(item.message)+'<small>'+at(item.created)+' · '+item.delivery+'</small></div></article>').join('')||'<p>规则触发后，时间、价格与飞书发送结果会显示在这里。</p>'
  }catch(e){if(id===revision){$('watchMsg').textContent=e.message;$('watchMsg').scrollIntoView({block:'nearest'})}}
  if(id===revision)timer=setTimeout(()=>updateWatch(),15000)
 }
})();

