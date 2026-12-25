'use strict';
// One instrument per dashboard frame. Never fall through to the XAUUSD archive.
const instrumentCache=new Map();
function instrumentBars(tf){
 if(!supportedPeriod(S.instrument,tf))return Promise.reject(Error('该市场不提供 H4'));
 const hit=instrumentCache.get(tf);
 if(hit&&Date.now()<hit.until)return hit.promise;
 const params={...S.instrument,tf};
 const promise=fetch('/api/market?'+new URLSearchParams(params),{cache:'no-store',signal:AbortSignal.timeout(18000)})
 .then(async r=>{
  const data=await r.json();
  if(!r.ok)throw Error(data.detail||'行情读取失败');
  if(Object.keys(params).some(k=>data[k]!==params[k])||!data.rows?.length)throw Error('未取得匹配的行情');
  return data
 }).catch(e=>{instrumentCache.delete(tf);throw e});
 instrumentCache.set(tf,{until:Date.now()+25000,promise});
 return promise
}
async function instrumentArchive(path){
 const query=new URLSearchParams(path.split('?')[1]),tf=query.get('tf');
 const {rows}=await instrumentBars(tf);
 const until=Number(query.get('until'))||Infinity;
 return {rows:rows.filter(r=>r[0]<=until).slice(-Number(query.get('size'))),last:rows.at(-1)[0]}
}
async function liveInstrument(){
 const m=S.instrument,tf=S.tf,revision=S.liveRevision;
 const crypto=['okx','swap'].includes(m.source);
 const ready=()=>!document.hidden&&!S.review&&!S.barReplay&&!S.drag&&!S.pan&&!S.sheet&&S.page!=='flow'&&
  !window.frameElement?.closest('[hidden],.blockedFrame')&&S.history.length&&revision===S.liveRevision;
 let delay=800;
 if(ready()){
  try{
   const info=await get('live?'+new URLSearchParams({feed:m.source,symbol:m.symbol,tf,exchange:m.exchange||''}));
   if(!ready()||tf!==S.tf)return;
   if(info.tf!==tf||info.symbol!==m.symbol||info.feed!==m.source)throw Error('标的不匹配');
   const prev=S.history.at(-1)[0];
   const tail=info.closed.filter(row=>row[0]>prev);
   if(tail.length)S.history=S.history.concat(tail).slice(-800);
   S.liveInfo=info;S.liveFailed=false;S.now=info.now;
   S.liveBar=info.forming?.[0]>S.history.at(-1)[0]?info.forming:null;
   delay=info.stream?400:crypto||m.source==='mt5'?950:m.source==='tv'?6000:S.liveBar||info.quote?2000:12000
  }catch{
   if(ready()){S.liveBar=null;S.liveFailed=true}
   delay=5000
  }finally{
   setTimeout(liveInstrument,delay)
  }
  if(ready())render();
  return
 }
 setTimeout(liveInstrument,delay)
}
async function refreshInstrument(){
 const tf=S.tf,id=++S.serial;
 try{
  const data=await instrumentBars(tf);
  if(id!==S.serial||tf!==S.tf||S.barReplay)return;
  if(!S.history.length||data.rows.at(-1)[0]>=S.history.at(-1)[0])S.history=data.rows;
  if(S.liveBar?.[0]<=S.history.at(-1)[0])S.liveBar=null;
  S.online=!data.stale;S.provider=data.provider;
  S.marketError=data.stale?'行情获取失败 · 正在显示本地缓存':'';
  const last=data.rows.at(-1)[4];
  S.precision=['okx','swap'].includes(data.source)?(last<0.1?8:last<10?5:last<100?3:2):['sina','hk'].includes(data.source)?3:2;
  S.now=Date.now()/1000;
  render()
 }catch(e){
  if(id!==S.serial)return;
  S.online=false;
  S.marketError=(S.history.length?'保留上次行情 · ':'')+e.message;
  if(!S.history.length)$('hint').textContent=S.marketError
 }
}
function startInstrument(){
 S.replayBars=instrumentReplay;S.marketSource=S.instrument.source;S.gold={symbol:S.instrument.symbol};S.serial=0;
 if(!supportedPeriod(S.instrument,S.tf))S.tf='H1';
 S.liveRevision=0;
 setTimeout(liveInstrument,400);
 setInterval(()=>{
  if(!document.hidden&&!S.barReplay&&!S.pan&&!S.drag&&!window.frameElement?.closest('[hidden],.blockedFrame'))refreshInstrument()
 },30000)
}
function instrumentReplay(at){
 if(S.barReplay){$('barExit').click();return}
 if(S.sheet||S.page==='flow')switchPage('gold');
 S.liveRevision++;S.liveBar=null;
 if(S.customMinutes){notify('请先切换到原生周期再逐根回放');return}
 const all=S.history;
 if(all.length<3){notify('请等待行情加载完成');return}
 const box=document.createElement('div');box.id='barReplay';
 box.innerHTML='<button id="barBack">上根</button><input type="range" aria-label="回放进度" min="1" max="'+all.length+'"><button id="barStep">下根</button><button id="barPlay">播放</button><small></small><button id="barExit">退出回放</button>';
 $('chart').append(box);
 let timer;
 const input=box.querySelector('input');
 input.value=at?Math.max(1,all.filter(r=>r[0]<=at).length):Math.max(2,all.length-40,Math.floor(all.length*.7));
 function seek(){
  S.barReplay=true;S.pan=0;S.history=all.slice(0,+input.value);
  box.querySelector('small').textContent=dt(S.history.at(-1)[0]).slice(0,16);
  resetPA();render();
  if(input.value===input.max)pause()
 }
 function pause(){clearInterval(timer);timer=null;$('barPlay').textContent='播放'}
 input.oninput=seek;
 $('barBack').onclick=()=>{input.stepDown();seek()};
 $('barStep').onclick=()=>{input.stepUp();seek()};
 $('barPlay').onclick=()=>{
  if(timer){pause();return}
  if(input.value===input.max)input.value=1;
  $('barPlay').textContent='暂停';timer=setInterval(()=>$('barStep').click(),800)
 };
 $('barExit').onclick=()=>{pause();box.remove();S.barReplay=false;S.history=all;S.pan=0;render();refreshInstrument()};
 seek()
}
function closeInstrumentSheet(){
 clearTimeout(S.sheetTimer);S.sheet=null;$('instrumentSheet')?.remove();
 document.body.classList.remove('instrumentSheet')
}
function showInstrumentSheet(page){
 closeInstrumentSheet();
 if(S.barReplay){notify('请先退出逐根回放');return}
 S.sheet=page;
 for(const b of $('nav').children)b.classList.toggle('on',b.dataset.v===page);
 const box=document.createElement('section');box.id='instrumentSheet';
 if(page==='flow')box.onclick=e=>{if(e.target.id==='backToFlow'){closeInstrumentSheet();layout()}};
 document.querySelector('main').append(box);document.body.classList.add('instrumentSheet');
 const {source,symbol}=S.instrument;
 const table=(titles,rows)=>'<table><thead><tr>'+titles.map(t=>'<th>'+safe(t)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+safe(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
 const header=(page==='flow'?'<button id="backToFlow">← 返回图表</button>':'')+'<h2>'+safe(symbol)+' · '+(page==='brief'?'标的简报':'盘口明细')+'</h2>';
 async function refresh(){
  if(!box.isConnected)return;
  const rows=S.history;
  if(!rows.length){box.textContent=S.marketError||'正在读取行情…';S.sheetTimer=setTimeout(refresh,1500);return}
  const recent=rows.slice(-20),last=rows.at(-1);
  const volume=table(['开盘时间 · 北京','开','高','低','收','量'],recent.slice().reverse().map(([t,o,h,l,c,v])=>[dt(t).slice(0,16),...[o,h,l,c].map(px),fmt(v,2)]));
  if(page==='brief'){
   const high=Math.max(...recent.map(r=>r[2])),low=Math.min(...recent.map(r=>r[3]));
   box.innerHTML=header+'<p>'+S.tf+' · '+groups[source]+' · 最近 '+recent.length+' 根已收盘 K 线</p>'+
    table(['最新收盘','区间涨跌幅','区间最高','区间最低'],[[px(last[4]),fmt((last[4]/recent[0][1]-1)*100)+'%',px(high),px(low)]])+volume;
  }else if(['cn','okx','swap'].includes(source)){
   try{
    const book=await get('book?'+new URLSearchParams({feed:source,symbol}));
    const stamp=book.time?dt(book.time).slice(0,19):book.stamp;
    const depth=Array.from({length:Math.max(book.bids.length,book.asks.length)},(_,i)=>[i+1,...(book.bids[i]||['—','—']),...(book.asks[i]||['—','—'])]);
    box.innerHTML=header+'<p>盘口快照 · '+safe(stamp)+' · 数量单位 '+(source==='cn'?'手':source==='swap'?'张':'基础币')+'</p>'+
     table(['档位','买价','买量','卖价','卖量'],depth)+(book.tape.length?'<p>最近成交</p>'+table(['时间','主动方向','价格','数量'],book.tape.map(([t,d,p,v])=>[tm(t),d==='buy'?'买':'卖',p,v])):'<p>该源没有逐笔成交足迹。</p>')+'<p>最近 K 线 · '+S.tf+'</p>'+volume
   }catch{box.innerHTML=header+'<p>盘口暂不可用 · 仅展示本标的量价</p>'+volume}
  }else box.innerHTML=header+'<p>当前行情源未接入逐笔足迹与盘口，以下是 '+S.tf+' 量价记录。</p>'+volume;
  if(box.isConnected)S.sheetTimer=setTimeout(refresh,page==='flow'?2000:30000)
 }
 box.textContent='正在读取 '+symbol+'…';refresh()
}
