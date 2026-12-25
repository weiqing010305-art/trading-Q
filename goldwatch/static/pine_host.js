'use strict';
const PineHost=(()=>{
 // Opaque origin, no connections or storage. One short-lived worker per execution.
 const doc='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' \'unsafe-eval\'; worker-src blob:; connect-src \'none\'">'+
 '<script>onmessage=e=>{const port=e.ports[0];let job;try{job=new Worker(URL.createObjectURL(new Blob([e.data.src],{type:"text/javascript"})));job.onmessage=x=>{port.postMessage(x.data);job.terminate()};job.onerror=x=>port.postMessage({error:x.message||"运行失败"});job.postMessage(e.data.job)}catch(err){port.postMessage({error:err.message})}}</script>';
 let bundle;
 const pending=[],results=new Map();
 let running=0;
 async function run(code,rows,seconds,offset){
  if(!bundle)bundle=Promise.all(['vendor/pinets/pinets.min.browser.js','study_math.js','pine_worker.js'].map(async file=>{
   const res=await fetch(file);if(!res.ok)throw Error('无法读取 '+file);return res.text()
  })).then(parts=>parts.join('\n')).catch(e=>{bundle=null;throw e});
  const src=await bundle;
  return new Promise((resolve,reject)=>{
   const frame=document.createElement('iframe'),bus=new MessageChannel();
   frame.style.display='none';frame.className='pineSandbox';frame.sandbox='allow-scripts';
   const finish=value=>{
    clearTimeout(timer);bus.port1.close();frame.remove();node.remove();
    if(value?.error)return reject(Error(value.error));
    if(!Array.isArray(value?.lines)||!Array.isArray(value?.names)||value.lines.length>8||!value.lines.length||
       value.names.length!==value.lines.length||!value.names.every(s=>typeof s==='string'&&s.length<=80)||
       !value.lines.every(l=>Array.isArray(l)&&l.length===rows.length&&l.every(v=>v===null||Number.isFinite(v))))
     return reject(Error('输出格式错误'));
    resolve(value)
   };
   const timer=setTimeout(()=>finish({error:'运行超时，已停止'}),4500);
   bus.port1.onmessage=e=>finish(e.data);
   frame.onload=()=>frame.contentWindow.postMessage({src,job:{code,rows,seconds,offset,instrument:S.instrument}},'*',[bus.port2]);
   frame.srcdoc=doc;const node=document.createElement('div');node.hidden=true;node.attachShadow({mode:'closed'}).append(frame);document.body.append(node)
  })
 }
 function schedule(){
  if(running>=2||!pending.length)return;
  const task=pending.shift();
  if(results.get(task.id)!==task){task.done();return schedule()}
  running++;
  run(task.code,task.rows,task.seconds,task.offset).then(out=>{
   if(JSON.stringify(out.names)!==task.names)throw Error('脚本输出已变，请重新应用');
   task.result=out
  }).catch(e=>task.result={error:e.message,lines:[]}).finally(()=>{
   running--;task.rows=null;
   try{if(results.get(task.id)===task)Studies.refreshScripts()}
   finally{task.done();schedule()}
  })
 }
 function project(p,closed){
  if(!closed)return {lines:[],error:'等待收盘'};
  const rows=S.rows.slice(Math.max(0,closed-4000),closed);
  const stamp=[S.chartSeconds,S.offset||0,!!S.review,rows[0][0],rows.length,...rows.at(-1)].join('/');
  let task=results.get(p.id);
  if(!task||task.stamp!==stamp||task.code!==p.code){
   task={id:p.id,code:p.code,stamp,rows,seconds:S.chartSeconds,offset:S.offset||0,names:JSON.stringify(p.outputs)};
   task.ready=new Promise(resolve=>task.done=resolve);
   // Only the newest queued request for a pane/indicator can ever be displayed.
   const stale=pending.findIndex(other=>other.id===p.id);
   if(stale>=0)pending.splice(stale,1)[0].done();
   results.set(p.id,task);
   if(results.size>50){
    const ids=new Set(S.studySet.items.map(i=>i.id));
    for(const key of results.keys())if(!ids.has(key))results.delete(key)
   }
   pending.push(task);schedule()
  }
  if(!task.result)return {lines:[],error:'计算中…',pending:true,ready:task.ready};
  const out=task.result;
  return {...out,lines:out.lines.map(l=>Array(closed-l.length).fill(null).concat(l,S.studyForming?[null]:[]))}
 }
 const sample='//@version=6\nindicator("趋势强度", overlay=false)\nfast = ta.ema(close, 12)\nslow = ta.ema(close, 26)\nvol = ta.atr(14)\nplot(vol > 0 ? (fast - slow) / vol : na, "趋势强度")';
 const key='goldwatch.pine.1';
 let draft;
 function editor(item,initial=null){
  const el=$('studyBody'),saved=JSON.parse(localStorage.getItem(key)||'[]');
  const data=initial||item||draft||{name:'趋势强度',code:sample};
  el.innerHTML='<div class="studyRow"><select id="pinePick"><option value="">我的脚本 · '+saved.length+'</option>'+saved.map((p,i)=>'<option value="'+i+'">'+safe(p.name)+'</option>').join('')+'</select><button id="pineNew">示例</button><button id="pineImport">导入</button><input id="pineFile" hidden type="file" accept=".pine,.txt"><button id="pineExport">导出</button><button id="pineDelete">删除存档</button></div>'+
   '<div class="studyRow"><input id="pineName" maxlength="42" placeholder="脚本名称"><select id="pineWhere"><option value="sub">独立副图</option><option value="main">叠加主图</option></select><button id="pineSave">保存副本</button><button id="pineRun">试算</button><button class="primary" id="pineApply">'+(item?'更新图上脚本':'添加到图表')+'</button></div>'+
   '<textarea id="pineCode" spellcheck="false" maxlength="32000" aria-label="Pine 源码"></textarea><p id="pineResult">PineTS 0.13.1 · 仅运行可信的 v5/v6 指标，最多 8 条数值线。使用最近 4000 根已收盘 K 线，volume 为报价次数。拒绝外部库和提前引用。仅本机保存。</p><p>EMA 和 MACD 的预热期可能与原生指标不同。PineTS 用首段均值初始化 EMA，原生 EMA 用首根价格。</p>';
  const name=$('pineName'),code=$('pineCode'),where=$('pineWhere'),pick=$('pinePick'),status=$('pineResult');
  function fill(v){name.value=v.name;code.value=v.code;where.value=v.main?'main':'sub';remember()}
  function remember(){draft={name:name.value.trim(),code:code.value,main:where.value==='main'}}
  fill(data);
  function msg(text){status.textContent=text}
  code.oninput=name.oninput=where.onchange=remember;
  pick.onchange=()=>{if(pick.value!=='')fill(saved[+pick.value])};
  $('pineNew').onclick=()=>fill({name:'趋势强度',code:sample});
  $('pineImport').onclick=()=>$('pineFile').click();
  $('pineFile').onchange=async e=>{
   const f=e.target.files[0];if(!f)return;
   if(f.size>96000)return msg('脚本超过大小限制');
   const text=await f.text();if(text.length>32000)return msg('脚本超过 32000 字符');fill({name:f.name.replace(/\.\w+$/,''),code:text,main:/overlay\s*=\s*true/.test(text)})
  };
  $('pineExport').onclick=()=>Lab.download(name.value+'.pine',code.value);
  $('pineSave').onclick=()=>{
   remember();if(!draft.name||!draft.code.trim())return msg('请输入名称和源码');
   if(saved.some(p=>p.name===draft.name)&&!confirm('覆盖同名本机存档？'))return;
   try{localStorage.setItem(key,JSON.stringify([draft,...saved.filter(p=>p.name!==draft.name)]));editor(item,draft);$('pineResult').textContent='已保存到我的脚本'}catch{msg('本机保存失败')}
  };
  $('pineDelete').onclick=()=>{
   if(!saved.some(p=>p.name===name.value.trim()))return msg('先选择已保存脚本');
   if(confirm('删除此存档？不影响已添加的图表副本。')){
    localStorage.setItem(key,JSON.stringify(saved.filter(p=>p.name!==name.value.trim())));editor(item)
   }
  };
  async function apply(add){
   remember();const snapshot=draft,series=S.rows.slice(0,S.rows.length-Number(S.studyForming)).slice(-4000);
   if(!snapshot.name)return msg('请输入名称');
   msg('正在试算…');
   try{
    const out=await run(snapshot.code,series,S.chartSeconds,S.offset||0);
    if(!status.isConnected||!$('studyCenter').open||draft!==snapshot)return;
    msg('已计算 '+series.length+' 根　'+out.names.map((s,i)=>s+' '+fmt(out.lines[i].at(-1),4)).join('　'));
    if(!add)return;
    if(item&&JSON.stringify(out.names)!==JSON.stringify(item.outputs)&&S.studySet.rules.some(r=>r.conditions.some(c=>[c.left,c.right].some(k=>k.startsWith(item.id+'_')))))return msg('输出名称变化，请先移除相关预警或另存为新指标');
    Studies.putScript({...snapshot,outputs:out.names},item)
   }catch(e){msg('试算失败 · '+e.message)}
  }
  $('pineRun').onclick=()=>apply(false);$('pineApply').onclick=()=>apply(true)
 }
 return {project,editor}
})();
