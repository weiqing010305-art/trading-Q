'use strict';
const ai={mode:'pa',view:'',config:null,job:{},full:false,busy:false};
const modelDialog=$('modelDialog');
const aiTime=j=>dt(j.stamp-j.offset).slice(0,16);
const aiName=j=>j.source==='mt5'?'MT5 快照':j.source==='replay'?'历史回放':'历史文件';
const aiDock=$('aiDock');
function aiChart(){
 if(window.chartState)return window.chartState;
 return document.querySelector('#stage .chartWindow.focused:not([hidden]) .chartFrame')?.contentWindow.chartState
}
// Use the selected chart's right edge, excluding the live or partial replay bar.
function aiSnapshot(){
 const state=aiChart();
 if(!state||!['gold','analysis','pa'].includes(state.page))
  return {message:'请选中综合看盘、结构分析或 PA 诊断中的黄金图表。'};
 if(state.customMinutes)return {state,message:'模型分析仅支持原生周期，请先切换图表周期。'};
 const {tf,rows,review,gold,pan}=state;
 if((review||0)!==(reviewHost()?.time||0)||review&&state.reviewLoadedAt!==review)
  return {state,message:state.reviewMessage||'正在同步回放时间…'};
 const mt=!review&&!!gold.rows?.length,offset=mt?state.offset||0:0;
 const forming=review?!!state.forming:mt;
 const end=Math.min(rows.length-clamp(pan,0,Math.max(0,rows.length-15)),rows.length-Number(forming));
 if(end<40)return {state,message:rows.length?'当前截止点不足 40 根已收盘 K 线。':'正在读取黄金行情…'};
 const row=rows[end-1],source=review?'replay':mt?'mt5':'archive';
 const target={tf,stamp:row[0]+offset,offset,source,close:row[4]};
 return {state,end,target,key:[state.page,tf,source,offset,...row.slice(0,5),Math.min(end,1500),!!pan,!!state.full,!!state.online,!!gold.live].join('/')}
}
function aiTarget(){return aiSnapshot().target}
function syncAIDock(force=false){
 if(aiDock.hidden)return;
 const {state,target,key,message}=aiSnapshot();
 const changed=ai.chart!==state||ai.page!==state?.page;
 if(ai.auto&&(changed||ai.auto.tf!==target?.tf||target?.source!=='mt5'))stopAutoAI();
 const signature=key||message;
 if(!force&&!changed&&ai.signature===signature){if(ai.auto)autoAnalyze();return}
 ai.chart=state;ai.page=state?.page;ai.signature=signature;
 const source=$('aiSource');
 if(!target){
  source.textContent=message;
  $('aiBar').innerHTML='<button class="kbLink" data-ai="knowledge">'+researchIcon('book')+'ICT 专项问答'+researchIcon('arrow')+'</button>';
  return
 }
 const page={gold:'综合看盘',analysis:'结构分析',pa:'PA 诊断'}[state.page];
 source.innerHTML='<div><b>XAUUSD · '+target.tf+'</b><span>'+page+' · '+aiName(target)+'</span></div>'+
  '<div><time>'+aiTime(target)+' 开盘</time><span>收 '+px(target.close)+'</span></div>';
 aiLabel();autoAnalyze()
}
function setAIDock(open){
 if(pane||open===!aiDock.hidden)return;
 aiDock.hidden=!open;
 document.body.classList.toggle('aiDocked',open);
 $('aiToggle').setAttribute('aria-expanded',String(open));
 $('aiToggle').title=open?'关闭右侧 AI 分析窗口':'打开右侧 AI 分析窗口';
 clearInterval(ai.syncTimer);
 if(!open){
  stopAutoAI();ai.chart=null;
  if(location.hash==='#ai')history.replaceState(null,'',location.pathname+location.search);
  $('aiToggle').focus({preventScroll:true});return
 }
 syncAIDock(true);
 ai.syncTimer=setInterval(syncAIDock,250);
 $('aiClose').focus({preventScroll:true})
}
function setupAIDock(){
 $('aiToggle').onclick=()=>setAIDock(aiDock.hidden);
 $('aiClose').onclick=()=>setAIDock(false);
 aiDock.onclick=aiClick;
 aiDock.addEventListener('keydown',e=>{
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setAIDock(false)}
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
  if(location.hash==='#ai')setAIDock(true);
  if(location.hash==='#ict-qa'&&!modelDialog.open)knowledgeDialog()
 });
 if(location.hash==='#ai')setAIDock(true)
}
function aiSame(j){
 const a=aiTarget();
 return a&&j&&(j.mode||'pa')===ai.mode&&a.tf===j.tf&&a.source===j.source&&a.stamp===j.stamp&&a.close===j.close
}
function stopAutoAI(){
 ai.auto=null;
 if($('aiAuto'))$('aiAuto').checked=false
}
function liveAI(){
 const {state,target}=aiSnapshot();
 return !aiDock.hidden&&target?.source==='mt5'&&!state.pan&&!state.full&&state.online&&state.gold.live&&!document.hidden
}
function aiLabel(){
 const panel=$('aiBar'),c=ai.config,j=ai.job;
 if(aiDock.hidden||!panel||!aiTarget())return;
 if(!c){
  panel.innerHTML='<h3>大模型分析<button data-ai="retry">重新读取设置</button></h3>';
  return
 }
 const running=j.status==='running',disabled=running||ai.busy?'disabled':'';
 const same=aiSame(j),ready=c.configured;
 const action=ready?(same&&(j.second||j.ict)?'重新分析 · 付费':'开始付费分析'):'设置模型密钥';
 const auto=liveAI()||ai.auto;
 const draft=$('aiQuestion')?.dataset.run===j.id?$('aiQuestion')?.value:'';
 const report=j.id?aiReport():'';
 panel.innerHTML=
  '<div class="aiControls"><div class="researchModes" role="group" aria-label="分析方式">'+
  Object.entries(researchModes).map(([mode,name])=>'<button data-ai="mode" data-mode="'+mode+'" aria-pressed="'+(mode===ai.mode)+'" '+disabled+'>'+name+'</button>').join('')+'</div>'+
  '<button class="kbLink" data-ai="knowledge">'+researchIcon('book')+'ICT 专项问答'+space+'<small>免费检索</small>'+researchIcon('arrow')+'</button>'+
  ictPreview()+'<div class="aiMeta aiModelLine"><span>'+safe(c.name)+' · '+safe(c.model)+'</span>'+(ready?'<small>最多 '+researchCost[ai.mode]+' 次请求</small>':'')+'</div>'+
  '<div class="aiActions">'+(ready&&ai.mode!=='ict'?'<select id="aiFull" aria-label="参考资料" '+(ai.auto?'disabled':disabled)+'><option value="0">精简资料</option><option value="1" '+(ai.full?'selected':'')+'>扩展 · 费用较高</option></select>':'')+
  '<button class="on" data-ai="'+(ready?'analyze':'config')+'" '+(ai.auto?'disabled':disabled)+'>'+(running?'分析中…':action)+'</button></div>'+
  (ready&&auto?'<label class="aiAuto"><input type="checkbox" id="aiAuto" '+(ai.auto?'checked':disabled)+'>收盘自动分析 · 按次付费</label>':'')+
  (ready?(auto?'<small>开启后立即检查当前快照，之后每根新收盘更新。</small>':'')+
  (j.id&&!running?'<small class="aiReplace">新分析将替换上次报告和追问。</small>':'')+
  '<details class="aiDisclosure"><summary>发送内容与接口</summary>40 根已收盘 K 线、'+(ai.mode==='ict'?'': 'PA 六周期摘要与资料、')+(ai.mode==='pa'?'':'ICT 主结构和概念摘录、')+'所选周期及收盘价发送至 '+safe(c.base)+'。不含账户和持仓。</details>':'')+
  '<div id="aiInlineError" class="down" role="alert">'+safe(ai.error||'')+'</div></div>'+
  (j.id&&!same&&!running?'<details class="aiPrevious"><summary>上次分析 · '+researchModes[j.mode||'pa']+' · '+safe(j.tf)+' · '+aiTime(j)+'（其他快照或模式）</summary>'+report+'</details>':report);
 const modes=panel.querySelector('.researchModes');
 modes.onkeydown=e=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  const buttons=[...modes.querySelectorAll('button')],i=buttons.indexOf(e.target);
  const target=e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;
  e.preventDefault();buttons[target].focus()
 };
 if(draft&&$('aiQuestion'))$('aiQuestion').value=draft;
 if($('aiFull'))$('aiFull').onchange=e=>{ai.full=e.target.value==='1'};
 if($('aiAuto'))$('aiAuto').onchange=e=>{
  if(e.target.checked&&liveAI()){
   ai.auto={tf:aiTarget().tf,last:aiSame(ai.job)?ai.job.stamp:0};
   ai.error=''
  }else stopAutoAI();
  aiLabel();autoAnalyze()
 }
}
function autoAnalyze(){
 const a=ai.auto,t=aiTarget();
 if(!a||!t||aiChart()!==ai.chart||aiSnapshot().key!==ai.signature||!liveAI()||a.tf!==t.tf||ai.busy||ai.job.status==='running'||modelDialog.open)return;
 if(t.stamp<=a.last)return;
 a.last=t.stamp;
 if(!aiSame(ai.job))runAI('analyze')
}
async function runAI(op){
 if(ai.busy||ai.job.status==='running')return;
 const target=aiTarget(),c=ai.config;
 if(!target||!c?.configured)return;
 if(op==='analyze'&&(aiChart()!==ai.chart||aiSnapshot().key!==ai.signature)){
  stopAutoAI();ai.error='图表已更新，请核对后重新分析。';syncAIDock(true);return
 }
 if(reviewHost()?.time)reviewHost().pause()
 let payload;
 if(op==='follow'){
  const question=$('aiQuestion').value.trim();
  if(!question){$('aiQuestion').focus();return}
  payload={action:op,run:ai.job.id,question};
  stopAutoAI()
 }else{
  payload={...target,mode:ai.mode,action:op,provider:c.provider,model:c.model,base:c.base,full:!!ai.full};
  if(ai.mode!=='pa'){
   if(!ai.ictReady){stopAutoAI();ai.error='请重启金衡服务并刷新页面以启用 ICT。';aiLabel();return}
   try{payload.structure=currentStructure(target)}
   catch(e){stopAutoAI();ai.error=e.message;aiLabel();return}
  }
 }
 ai.busy=true;ai.error='';ai.gen++;aiLabel();
 try{
  ai.job=await aiPost('run',payload);
  if(op==='follow'&&$('aiQuestion'))$('aiQuestion').value='';
  if(ai.job.status==='error')stopAutoAI();
  refreshAI()
 }catch(e){stopAutoAI();ai.error=e.message}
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
  if(ai.auto&&(data.job.status==='error'||!c.configured||['provider','model','base'].some(k=>c[k]!==ai.config[k])))stopAutoAI();
  ai.ictReady=data.ict===true;ai.config=c;ai.job=data.job;aiLabel();autoAnalyze()
 }catch(e){
  stopAutoAI();ai.error='模型状态暂不可用，请检查本机服务。';aiLabel();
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
 if(view==='config'){stopAutoAI();aiLabel()}
 if(!ai.config){
  await refreshAI();
  if(ai.view!==view)return;
  if(!ai.config){ai.view='';aiError(Error('请检查本机模型服务'));return}
 }
 aiSettings(ai.config)
}
function aiReport(){
 const j=ai.job,a=j.first,b=j.second,running=j.status==='running';
 if(!j.id)return '';
 const items=list=>'<ul>'+list.map(s=>'<li>'+safe(s)+'</li>').join('')+'</ul>';
 const forecast=(label,p)=>'<div class="aiLine"><b>'+label+'</b><b class="'+paTone(p.direction)+'">'+paDir[p.direction]+'</b><span>'+safe(p.reasoning)+'</span></div>';
 let body='<div class="aiAnchor"><b>'+researchModes[j.mode||'pa']+'</b><span>'+safe(j.tf)+' · '+aiName(j)+'</span></div>'+
 '<div class="aiMeta">XAUUSD · '+aiTime(j)+' 开盘 · 收 '+px(j.close)+'</div>'+
 (aiSame(j)?'':'<p class="gold">当前图表或分析模式已变化。以下分析和追问均锁定在上方快照。</p>')+
 '<details class="aiReceipt"><summary>快照明细 · '+j.requests+' 次请求 · '+(j.tokens?fmt(j.tokens,0)+' tokens':'暂无用量')+'</summary>'+
 '<b>'+safe(ai.config.providers[j.provider]?.name||j.provider)+' · '+safe(j.model)+'</b>'+
 '<p>原始 K1　开 '+px(j.latest[0])+'　高 '+px(j.latest[1])+'　低 '+px(j.latest[2])+'　收 '+px(j.latest[3])+'</p></details>';
 if(running)body+='<div class="aiWait">'+safe(j.phase)+'　·　正在读取模型结果</div>';
 if(j.error)body+='<p class="down">'+safe(j.error)+'</p>';
 if(j.structure)body+=ictReport(j,items);
 if(a){
  body+='<h4>PA 01　市场诊断　'+safe(j.state)+' · '+paDir[a.direction]+'</h4><p>规则状态 '+safe(j.rule)+'　·　'+({proceed:'可继续评估',wait:'等待确认',unknown:'依据不足'})[a.gate_result]+'</p>'+
   items(a.key_signals)+'<p>'+safe(a.htf_context)+'</p><p class="gold">'+safe(a.risk_warning)+'</p>'+
   '<details><summary>策略路由 · '+j.routes.length+' 份资料 · '+(j.full?'扩展':'精简')+'</summary>'+items(j.routes)+'</details>'
 }
 if(b){
  const d=b.decision;
  body+='<h4>PA 02　情景分析</h4><p>'+safe(d.reasoning)+'</p>'+items(d.watch_points)+
   forecast('下一根',b.next_bar_prediction)+forecast('后续结构',b.next_cycle_prediction)+
   '<p><b>失效条件　</b>'+safe(d.invalidation)+'</p><p><b>风险　</b>'+safe(d.risk_assessment)+'</p>'
 }
 if(j.unmatched?.length)body+='<p class="gold">以下数值未在快照原价中直接匹配，可能是推演值，请核对　'+j.unmatched.map(px).join('、')+'</p>';
 if(a||j.ict)body+='<p>模型可能误读价位或时间。请以原始 K 线为准，方向描述不代表胜率。</p>';
 for(const pair of j.chat)body+='<h4>追问　'+safe(pair.q)+'</h4><p>'+safe(pair.a)+'</p>';
 if(!running&&(b||j.ict))body+='<div class="flex"><input id="aiQuestion" data-run="'+safe(j.id)+'" maxlength="600" autocomplete="off" placeholder="追问这份快照，例如哪些信号互相矛盾？"><button class="on" data-ai="follow">付费追问 · 1 次</button></div>';
 return '<div class="aiReport">'+body+'</div>'
}
async function aiClick(e){
 const b=e.target.closest('[data-ai]');if(!b)return;
 const op=b.dataset.ai;
 if(op==='close'){modelDialog.close();return}
 if(ai.busy)return;
 if(op==='knowledge'){knowledgeDialog(b.dataset.term);return}
 if(op==='mode'){
  if(b.dataset.mode!==ai.mode){
   stopAutoAI();ai.mode=b.dataset.mode;ai.error='';aiLabel();
   document.querySelector('#aiBar [aria-pressed="true"]')?.focus({preventScroll:true})
  }
  return
 }
 if(op==='retry'){refreshAI();return}
 if(op==='analyze'||op==='follow'){runAI(op);return}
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
