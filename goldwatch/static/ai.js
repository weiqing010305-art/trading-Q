'use strict';
const ai={view:'',config:null,job:{},busy:false};
const modelDialog=$('modelDialog');
const aiTime=j=>dt(j.stamp-j.offset).slice(0,16);
const aiName=j=>j.source==='market'?'标的快照':j.source==='mt5'?'MT5 快照':j.source==='replay'?'历史回放':'历史文件';
const aiDock=$('aiDock');
function aiChart(){
 if(window.chartState)return window.chartState;
 return document.querySelector('#stage .chartWindow.focused:not([hidden]) .chartFrame')?.contentWindow.chartState
}
// Use the selected chart's right edge, excluding the live or partial replay bar.
function aiSnapshot(){
 const state=chatOnly?S:aiChart();
 if(!state)return {message:'正在识别当前标的…'};
 if(chatOnly){
  const m=state.instrument;
  const target={source:'direct',feed:m?.source||'mt5',symbol:m?.symbol||'XAUUSD',exchange:m?.exchange||'',tf:state.tf};
  return {state,target,key:JSON.stringify(target)}
 }
 if(state.customMinutes)return {state,message:'模型分析仅支持原生周期，请先切换图表周期。'};
 const {tf,rows,review,gold}=state;
 const pan=state.page==='flow'||state.sheet?0:state.pan;
 if((review||0)!==(reviewHost()?.time||0)||review&&state.reviewLoadedAt!==review)
  return {state,message:state.reviewMessage||'正在同步回放时间…'};
 const mt=!review&&!!gold.rows?.length,offset=mt?state.offset||0:0;
 const forming=review?!!state.forming:mt||!!state.liveBar&&!state.barReplay;
 const end=Math.min(rows.length-clamp(pan,0,Math.max(0,rows.length-15)),rows.length-Number(forming));
 if(end<40)return {state,message:rows.length?'当前截止点不足 40 根已收盘 K 线。':'正在读取行情…'};
 const row=rows[end-1],source=state.instrument?'market':review?'replay':mt?'mt5':'archive';
 const target={...(state.instrument?{symbol:state.instrument.symbol,feed:state.instrument.source,exchange:state.instrument.exchange}:{}),tf,stamp:row[0]+offset,offset,source,close:row[4]};
 return {state,end,target,key:[state.page,tf,source,offset,...row.slice(0,5),Math.min(end,1500),!!pan,!!state.full,!!state.online,!!gold.live].join('/')}
}
function aiTarget(){return aiSnapshot().target}
function syncAIDock(force=false){
 if(aiDock.hidden)return;
 const {state,target,key,message}=aiSnapshot();
 const changed=ai.chart!==state||ai.page!==state?.page;
 const signature=key||message;
 if(!force&&!changed&&ai.signature===signature)return;
 ai.chart=state;ai.page=state?.page;ai.signature=signature;
 const source=$('aiSource');
 if(!target){
  source.textContent=message;
  aiLabel();
  return
 }
 if(chatOnly){
  source.innerHTML='<div><b>'+safe(target.symbol)+'</b><select id="chatTF" aria-label="分析周期">'+
   Object.keys(structureSeconds).filter(tf=>supportedPeriod(state.instrument,tf)).map(tf=>'<option'+(target.tf===tf?' selected':'')+'>'+tf+'</option>').join('')+
   '</select><span>后台读取 · 最新收盘</span></div><div>足迹与深度 · PA 诊断 · ICT 结构</div>';
  $('chatTF').onchange=e=>{state.tf=e.target.value;syncAIDock(true)};
  aiLabel();return
 }
 const page={gold:'综合看盘',analysis:'结构分析',pa:'PA 诊断',flow:'足迹与深度',brief:'简报'}[state.sheet||state.page]||'后台读取';
 source.innerHTML='<div><b>'+safe(target.symbol||'XAUUSD')+' · '+target.tf+'</b><span>'+page+' · '+aiName(target)+'</span></div>'+
  '<div><time>'+aiTime(target)+' 开盘</time><span>收 '+px(target.close)+'</span></div>';
 aiLabel()
}
function setAIDock(open){
 if(pane||open===!aiDock.hidden)return;
 aiDock.hidden=!open;
 document.body.classList.toggle('aiDocked',open);
 $('aiToggle').setAttribute('aria-expanded',String(open));
 $('aiToggle').title=open?'关闭右侧 AI 分析窗口':'打开右侧 AI 分析窗口';
 clearInterval(ai.syncTimer);
 if(!open){
  ai.chart=null;
  if(location.hash==='#ai')history.replaceState(null,'',location.pathname+location.search);
  $('aiToggle').focus({preventScroll:true});return
 }
 syncAIDock(true);
 ai.syncTimer=setInterval(syncAIDock,250);
 $('aiClose').focus({preventScroll:true})
}
function setupAIDock(){
 $('chatStandalone').onclick=e=>{
  const state=aiChart();
  if(state?.review||state?.barReplay||window.workspaceReplay?.time){e.preventDefault();notify('请先退出回放');return}
  const m=state?.instrument;
  $('chatStandalone').href='/?'+new URLSearchParams({chat:'1',tf:state?.tf||'M15',...(m||{})})
 };
 $('aiToggle').onclick=()=>setAIDock(aiDock.hidden);
 $('aiClose').onclick=()=>setAIDock(false);
 aiDock.onclick=aiClick;
 const question=$('aiQuestion');
 question.oninput=()=>{ai.error='';aiLabel()};
 question.onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){
   e.preventDefault();if(!$('aiSend').disabled)runAI()
  }
 };
 aiDock.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!chatOnly){e.preventDefault();e.stopPropagation();setAIDock(false)}
 });
 const resize=$('aiResize');
 function size(width){
  const max=Math.max(320,Math.min(680,innerWidth-460));
  const value=clamp(Math.round(width),320,max);
  document.body.style.setProperty('--aiWidth',value+'px');
  resize.setAttribute('aria-valuemin',320);resize.setAttribute('aria-valuemax',max);
  resize.setAttribute('aria-valuenow',value)
 }
 const fit=()=>size(ai.width??innerWidth*.29);
 fit();addEventListener('resize',fit);
 resize.onpointerdown=e=>{
  if(e.button!==0)return;
  const x=e.clientX,w=aiDock.offsetWidth;
  resize.setPointerCapture(e.pointerId);
  resize.onpointermove=ev=>size(ai.width=w+x-ev.clientX);
  resize.onlostpointercapture=()=>{resize.onpointermove=null}
 };
 resize.ondblclick=()=>{ai.width=null;fit()};
 resize.onkeydown=e=>{
  if(['ArrowLeft','ArrowRight'].includes(e.key)){
   e.preventDefault();size(ai.width=aiDock.offsetWidth+(e.key==='ArrowLeft'?16:-16))
  }
 };
 addEventListener('hashchange',()=>{
  if(chatOnly||location.hash==='#ai')setAIDock(true);
  if(location.hash==='#ict-qa'&&!modelDialog.open)knowledgeDialog()
 });
 if(chatOnly||location.hash==='#ai')setAIDock(true)
}
function aiSame(j){
 const a=aiTarget();
 if(chatOnly)return a&&j&&a.tf===j.tf&&a.symbol===j.symbol&&(a.feed==='mt5'?j.source==='mt5':a.feed===j.feed);
 return a&&j&&j.mode==='dual'&&j.full&&a.tf===j.tf&&a.source===j.source&&(a.source!=='market'||a.symbol===j.symbol&&a.feed===j.feed&&a.exchange===j.exchange)&&a.stamp===j.stamp&&a.close===j.close
}
function activeChat(){
 const j=ai.job;
 return !ai.fresh&&j.id&&j.mode==='dual'&&j.full?j:null
}
function chatTurn(text,user=false){
 return '<div class="'+(user?'chatUser':'chatReply')+'">'+safe(text)+'</div>'
}
function threadHTML(j){
 if(!j){
  const samples=['足迹支持 PA 和 ICT 的方向判断吗？','哪些关键价位需要等收盘确认？','什么情况会让当前判断失效？'];
  return '<div class="chatIntro"><svg width="38" height="38" viewBox="0 0 38 38" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6h26v20H18l-9 6v-6H6z"/><path d="m11 20 6-6 4 3 6-7"/></svg><h3>想了解当前行情的哪一面？</h3>'+
   '<p>自动核对足迹、PA 价格行为和 ICT 结构，无需切换页面。</p>'+
   samples.map(q=>'<button data-ai="suggest">'+q+'<span aria-hidden="true">↗</span></button>').join('')+'</div>'
 }
 const label=safe(j.symbol)+' · '+safe(j.tf)+' · '+aiTime(j)+' 开盘';
 let html='<div class="chatStamp">'+label+'</div>'+chatTurn(j.opening||'分析这张图的趋势和确认条件。',true);
 if(j.footprint){
  const f=j.footprint;
  html+='<div class="chatStamp">'+(f.available?safe(f.kind)+' · '+f.samples+' 条 · Δ '+safe(String(f.delta))+' '+safe(f.unit)+(f.cvd!=null?' · 日内 CVD '+f.cvd:''):safe(f.reason))+'</div>'
 }
 if(j.cross){
  const c=j.cross;
  html+='<div class="chatVerdict">'+safe(c.verdict)+'<span>PA '+paDir[c.pa]+'　ICT '+paDir[c.ict]+'</span></div>'+
   chatTurn('PA　'+j.second.decision.reasoning+'\n\nICT　'+j.ict.reasoning)+
   '<details class="chatDetails"><summary>查看证据、确认条件与风险</summary>'+aiReport()+'</details>'
 }else if(j.status==='error'&&j.first){
  html+='<details class="chatDetails"><summary>仅完成部分分析</summary>'+aiReport()+'</details>'
 }
 for(const pair of j.chat)html+=chatTurn(pair.q,true)+chatTurn(pair.a);
 if(j.pending)html+=chatTurn(j.pending,true);
 if(j.status==='running')html+='<div class="chatProgress">'+safe(j.phase)+'…</div>';
 if(j.error)html+='<p class="down">'+safe(j.error)+'</p>';
 return html
}
function aiLabel(){
 if(aiDock.hidden)return;
 const c=ai.config,j=activeChat(),target=aiTarget(),follow=!!j?.cross;
 const locked=ai.busy||ai.job.status==='running',box=$('aiQuestion'),thread=$('aiThread');
 const key=JSON.stringify([j?.id,j?.status,j?.phase,j?.requests,j?.error,j?.chat.length]);
 if(thread.dataset.key!==key){
  const expanded=thread.querySelector('.chatDetails')?.open;
  const same=thread.dataset.run===j?.id;
  thread.innerHTML=threadHTML(j);thread.dataset.key=key;thread.dataset.run=j?.id||'';
  const details=thread.querySelector('.chatDetails');
  if(details&&same&&expanded)details.open=true;
  thread.scrollTop=j?.chat.length||j?.pending?thread.scrollHeight:0
 }
 $('aiContext').textContent=j&&!aiSame(j)?'对话锁定 '+j.symbol+' · '+j.tf+' · '+aiTime(j)+'。要分析当前图表，请新建对话。':'';
 $('aiInlineError').textContent=ai.error||'';
 $('aiCost').textContent=follow?'追问 · 1 次付费请求':'首轮 · 最多 3 次付费请求';
 $('chatModel').textContent=c?.configured?c.model+' · 发送内容':'模型设置与发送内容';
 $('aiPrivacy').textContent='问题、40 根已收盘 K 线、逐笔足迹与可用盘口摘要、PA 周期摘要与扩展资料、ICT 结构和概念卡将发送至 '+(c?.base||'所选模型服务商')+'。追问附带已有分析及最近 3 轮对话。不含账户和持仓。';
 $('aiNew').disabled=locked||!j;
 $('aiAnalyze').disabled=locked||!target||!c;
 box.placeholder=follow?'继续追问这张快照…':'输入关于当前标的的问题…';
 box.readOnly=locked;
 const send=$('aiSend');
 send.textContent=locked?'分析中…':!c?'重试':!c.configured?'设置模型':'发送 ↑';
 send.disabled=locked||!!(c?.configured&&(!box.value.trim()||!target&&!follow))
}
async function runAI(quick=false){
 if(ai.busy||ai.job.status==='running')return;
 const c=ai.config,box=$('aiQuestion'),j=quick?null:activeChat();
 const question=quick?'请用 PA 和 ICT 独立分析最新选定的已收盘快照，结合足迹 Delta、可用 CVD 和盘口说明支持或背离，比较趋势、关键位、确认条件与失效风险。':box.value.trim();
 if(!c){refreshAI();return}
 if(!c.configured){showAI('config');return}
 if(!question){box.focus();return}
 let payload;
 if(j?.cross){
  payload={action:'follow',run:j.id,question}
 }else{
  const {target,key,message,state}=aiSnapshot();
  if(!target||state!==ai.chart||key!==ai.signature){
   ai.error=message||'图表已更新，请核对后发送。';syncAIDock(true);return
  }
  if(!ai.ictReady){ai.error='请重启金衡服务并刷新页面。';aiLabel();return}
  try{
   payload={...target,action:'analyze',mode:'dual',full:true,question,
    provider:c.provider,model:c.model,base:c.base,structure:chatOnly?undefined:currentStructure(target)}
  }catch(e){ai.error=e.message;aiLabel();return}
 }
 if(reviewHost()?.time)reviewHost().pause();
 ai.busy=true;ai.error='';ai.gen++;aiLabel();
 try{
  ai.job=await aiPost('run',payload);ai.fresh=false;if(!quick)box.value='';
  refreshAI()
 }catch(e){ai.error=e.message}
 finally{ai.busy=false;aiLabel()}
}
function aiError(e){
 if(modelDialog.open&&$('aiError'))$('aiError').textContent=e.message;
 else notify(e.message)
}
async function aiPost(path,body){
 const r=await fetch('/api/ai/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Goldwatch':'pa'},
  body:JSON.stringify(body),signal:AbortSignal.timeout(body.explain?205000:30000)});
 const data=await r.json();
 if(!r.ok)throw Error(typeof data.detail==='string'?data.detail:'请求失败，请检查模型设置。');
 return data
}
function aiShell(title,html){
 modelDialog.innerHTML='<div class="flex aiHead"><h3 id="modelTitle">'+title+'</h3>'+space+
  '<button data-ai="close" aria-label="关闭">✕</button></div><div id="aiBody">'+html+'<p id="aiError" role="alert"></p></div>';
 if(!modelDialog.open)modelDialog.showModal()
}
function settingsShell(html){
 const tab=(id,text)=>'<button data-ai="'+id+'" aria-pressed="'+(ai.view===id)+'">'+text+'</button>';
 aiShell('设置','<div class="settingsTabs" role="group" aria-label="设置分类">'+
  tab('display','显示与数据源')+tab('config','模型 API 设置')+tab('knowledge','ICT 问答')+'</div>'+html)
}
async function refreshAI(){
 clearTimeout(ai.timer);
 const gen=++ai.gen;
 try{
  const data=await get('ai');
  if(gen!==ai.gen)return;
  const c=data.config;
  ai.ictReady=data.ict===true;ai.config=c;ai.job=data.job;aiLabel()
 }catch(e){
  ai.error='模型状态暂不可用，请检查本机服务。';aiLabel();
  if(modelDialog.open)aiError(Error('模型状态暂不可用，请检查本机服务。'))
 }finally{
  if(gen===ai.gen&&ai.job.status==='running')ai.timer=setTimeout(refreshAI,1400)
 }
}
ai.gen=0;
function providerFields(){
 const id=$('aiProvider').value,p=ai.config.providers[id];
 $('aiBase').value=p.base;
 $('aiBase').readOnly=!p.editable;
 $('aiBase').placeholder=id==='qwen'?'https://工作空间ID.cn-beijing.maas.aliyuncs.com/compatible-mode/v1':'https://服务商域名/v1';
 $('aiModel').value=p.model;
 $('aiModelOptions').replaceChildren(...p.models.map(name=>new Option(name,name)));
 $('aiKey').value='';
 $('aiKey').placeholder=p.configured?'留空沿用该服务商密钥':'填写该服务商的 API Key';
 $('aiNote').textContent=id==='qwen'?'按百炼控制台填写所属地域的完整兼容地址。更换地址需要重新输入密钥。':
  p.editable?'仅支持公网 HTTPS 的 OpenAI Chat Completions 兼容接口。请核对域名，更换地址需重新输入密钥。':
  '固定官方接口。点击读取模型会向所选服务商请求模型列表，不发送行情。';
 $('aiClear').disabled=!p.configured;
 $('aiClear').textContent=p.configured?'清除此密钥':'未保存密钥';
 $('aiError').textContent='';
 $('aiFetched').hidden=true;
 $('aiKeyLink').hidden=id!=='deepseek'
}
function aiSettings(c){
 const options=Object.entries(c.providers).map(([id,p])=>'<option value="'+id+'" '+(c.provider===id?'selected':'')+'>'+safe(p.name)+(p.configured?'　✓':'')+'</option>').join('');
 settingsShell(`<p>各家密钥分别用 Windows 加密保存。切换服务商后，点击「保存并启用」才会生效。</p>
 <label>服务商<select id="aiProvider">${options}</select></label>
 <label>接口地址<input id="aiBase" autocomplete="off" maxlength="320" spellcheck="false"></label>
 <p id="aiNote"></p>
 <label>API Key<input id="aiKey" type="password" spellcheck="false" autocomplete="off" maxlength="2048"></label>
 <label>模型 ID<input id="aiModel" list="aiModelOptions" placeholder="填写模型 ID 或从列表选择" maxlength="180" autocomplete="off" spellcheck="false"><datalist id="aiModelOptions"></datalist><button type="button" class="gold" data-ai="check">读取模型</button></label>
 <select id="aiFetched" hidden aria-label="可用模型"></select>
 <p id="aiKeyLink"><a class="gold" rel="noreferrer" target="_blank" href="https://platform.deepseek.com/api_keys">前往 DeepSeek 创建密钥 ↗</a></p>
 <div class="flex"><button id="aiClear" data-ai="clear"></button>${space}<button class="on" data-ai="save">保存并启用</button></div>
 <p>模型列表可能包含非对话模型，请选择支持 Chat Completions 的模型。保存不会发起分析。</p>`);
 $('aiProvider').onchange=providerFields;
 $('aiFetched').onchange=e=>{if(e.target.value)$('aiModel').value=e.target.value};
 $('aiBase').oninput=()=>{
  $('aiKey').value='';$('aiKey').placeholder='地址改变后请重新输入密钥';$('aiFetched').hidden=true
 };
 providerFields()
}
async function showAI(view){
 if(view!=='display'&&reviewHost()?.time)reviewHost().pause()
 if(view==='config'&&(ai.busy||ai.job.status==='running')){
  aiError(Error('请等当前模型请求完成后再修改设置。'));return
 }
 ai.view=view;
 if(view==='display'){displaySettings();return}
 if(view==='config')aiLabel();
 if(!ai.config){
  await refreshAI();
  if(ai.view!==view)return;
  if(!ai.config){ai.view='';aiError(Error('请检查本机模型服务'));return}
 }
 aiSettings(ai.config)
}
function aiReport(){
 const j=ai.job,a=j.first,b=j.second;
 if(!j.id)return '';
 const items=list=>'<ul>'+list.map(s=>'<li>'+safe(s)+'</li>').join('')+'</ul>';
 const forecast=(label,p)=>'<div class="aiLine"><b>'+label+'</b><b class="'+paTone(p.direction)+'">'+paDir[p.direction]+'</b><span>'+safe(p.reasoning)+'</span></div>';
 let body='<div class="aiAnchor"><b>双体系验证 · 扩展</b><span>'+safe(j.tf)+' · '+aiName(j)+'</span></div>'+
 '<div class="aiMeta">'+safe(j.symbol||'XAUUSD')+' · '+aiTime(j)+' 开盘 · 收 '+px(j.close)+'</div>'+
 '<details class="aiReceipt"><summary>快照明细 · '+j.requests+' 次请求 · '+(j.tokens?fmt(j.tokens,0)+' tokens':'暂无用量')+'</summary>'+
 '<b>'+safe(ai.config.providers[j.provider]?.name||j.provider)+' · '+safe(j.model)+'</b>'+
 '<p>原始 K1　开 '+px(j.latest[0])+'　高 '+px(j.latest[1])+'　低 '+px(j.latest[2])+'　收 '+px(j.latest[3])+'</p></details>';
 if(j.footprint?.available){
  const f=j.footprint;
  body+='<h4>足迹与深度</h4><p>'+safe(f.kind)+' · '+f.minutesObserved+' 分钟有记录</p>'+
   '<p>'+dt(f.first).slice(0,19)+' 至 '+dt(f.last).slice(11,19)+' · '+safe(f.unit)+'</p>'+
   '<p>下调 / 主动卖 '+f.down+'　持平 '+f.flat+'　上调 / 主动买 '+f.up+'</p>'+
   '<p>最密集价位下沿 '+px(f.topLevels[0][0])+' · 每档 '+f.priceStep+'</p>'+
   (f.book?'<p>末次盘口　买一 '+px(f.book.bids[0][0])+'　卖一 '+px(f.book.asks[0][0])+'</p>':'')
 }
 if(j.structure)body+=ictReport(j,items);
 if(a){
  body+='<h4>PA 01　市场诊断　'+safe(j.state)+' · '+paDir[a.direction]+'</h4><p>规则状态 '+safe(j.rule)+'　·　'+({proceed:'可继续评估',wait:'等待确认',unknown:'依据不足'})[a.gate_result]+'</p>'+
   items(a.key_signals)+'<p>'+safe(a.htf_context)+'</p><p class="gold">'+safe(a.risk_warning)+'</p>'+
   '<details><summary>策略路由 · '+j.routes.length+' 份资料 · 扩展</summary>'+items(j.routes)+'</details>'
 }
 if(b){
  const d=b.decision;
  body+='<h4>PA 02　情景分析</h4><p>'+safe(d.reasoning)+'</p>'+items(d.watch_points)+
   forecast('下一根',b.next_bar_prediction)+forecast('后续结构',b.next_cycle_prediction)+
   '<p><b>失效条件　</b>'+safe(d.invalidation)+'</p><p><b>风险　</b>'+safe(d.risk_assessment)+'</p>'
 }
 if(j.unmatched?.length)body+='<p class="gold">以下数值未在快照原价中直接匹配，可能是推演值，请核对　'+j.unmatched.map(px).join('、')+'</p>';
 if(a||j.ict)body+='<p>模型可能误读价位或时间。请以原始 K 线为准，方向描述不代表胜率。</p>';
 return '<div class="aiReport">'+body+'</div>'
}
async function aiClick(e){
 const b=e.target.closest('[data-ai]');if(!b)return;
 const op=b.dataset.ai;
 if(op==='close'){modelDialog.close();return}
 if(ai.busy)return;
 if(op==='knowledge'){knowledgeDialog(b.dataset.term);return}
 if(op==='new'){
  if(ai.job.status==='running')return;
  ai.fresh=true;ai.error='';$('aiQuestion').value='';aiLabel();$('aiQuestion').focus();return
 }
 if(op==='suggest'){
  $('aiQuestion').value=b.firstChild.textContent;aiLabel();$('aiQuestion').focus();return
 }
 if(op==='analyze'){runAI(true);return}
 if(op==='send'){runAI();return}
 if(op==='display'||op==='config'){
  if(op!==ai.view)showAI(op);
  return
 }
 ai.busy=true;b.disabled=true;
 try{
  if(op==='check'||op==='clear'||op==='save'){
   const provider=$('aiProvider').value,base=$('aiBase').value.trim(),key=$('aiKey').value.trim();
   const fields=['aiProvider','aiKey','aiBase','aiModel','aiFetched'].map($);
   fields.forEach(el=>el.disabled=true);
   try{
    if(op==='check'){
     const {models}=await aiPost('check',{provider,base,key});
     if(!modelDialog.open||$('aiProvider')!==fields[0])return;
     const picker=$('aiFetched');
     picker.replaceChildren(new Option('已读取 '+models.length+' 个模型，点击选择',''),...models.map(name=>new Option(name,name)));
     picker.hidden=false;
     $('aiModelOptions').replaceChildren(...models.map(name=>new Option(name,name)));
     $('aiError').textContent='';return
    }
    ai.config=await aiPost('config',{provider,base,clear:op==='clear',model:$('aiModel').value,key:op==='save'?key:''});
    fields[1].value='';
    const message=op==='clear'?'已清除该服务商的密钥':ai.config.name+' 已启用';
    if(modelDialog.open&&$('aiProvider')===fields[0]){
     ai.error='';
     aiSettings(ai.config);
     $('aiNote').textContent=message
    }else notify(message);
    return
   }finally{fields.forEach(el=>el.disabled=false)}
  }
 }catch(err){aiError(err)}
 finally{ai.busy=false;b.disabled=false;aiLabel()}
};
modelDialog.onclick=aiClick;
modelDialog.onclose=()=>{modelDialog.replaceChildren();ai.view=''};
if(!pane){
 setupAIDock();
 refreshAI().then(()=>{
  if(modelDialog.open)return;
  if(location.hash==='#ict-qa')knowledgeDialog();
  else if(['#deepseek','#models'].includes(location.hash)&&ai.config)showAI('config')
 })
}
