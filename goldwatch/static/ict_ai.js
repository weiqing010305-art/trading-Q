'use strict';
const researchModes={pa:'PA 分析',ict:'ICT 解盘',dual:'双体系验证'};
const researchCost={pa:2,ict:1,dual:3};

// Match the chart's 1500-bar closed prefix. Never inspect the right side of a replay.
function ictFacts(rows,seconds){
 const n=rows.length,last=rows.at(-1);
 if(n<40)throw Error('ICT 需要至少 40 根已收盘 K 线。');
 const m=inspectStructure(rows,false),view=ictView(rows,m,false,seconds,null);
 const zones=[...m.gaps,...m.blocks];
 for(const name of ['IFVG','BB','Unicorn']){
  zones.push(...[...view.extra,...view.unicorns].filter(z=>z.name===name&&z.ended===null).slice(-2))
 }
 const tag=r=>({name:r.name,age:n-1-r.index,up:r.up});
 return {time:last[0],ohlc:last.slice(1,5),count:n,bias:m.bias,
  events:m.events.slice(-8).map(e=>({...tag(e),price:e.price})),
  zones:zones.sort((a,b)=>a.index-b.index).map(z=>({...tag(z),top:z.top,bottom:z.bottom})),
  range:view.range?[view.range.begin,view.range.end].sort((a,b)=>a-b):null,
  levels:view.groups.map(({name,price})=>({name,price}))}
}
function currentStructure(t){
 const snap=aiSnapshot();
 if(!snap.target||snap.target.tf!==t.tf||snap.target.stamp!==t.stamp||snap.target.source!==t.source||snap.target.close!==t.close)
  throw Error('图表已变化，请等待快照更新。');
 return ictFacts(snap.state.rows.slice(Math.max(0,snap.end-1500),snap.end),structureSeconds[t.tf])
}
function ictPreview(){
 if(ai.mode==='pa'||(aiSame(ai.job)&&ai.job.structure))return '';
 try{
  const f=currentStructure(aiTarget());
  if(f.range){
   const [lo,hi]=f.range,mid=(lo+hi)/2,p=f.ohlc[3];
   f.range={mid,location:p<lo||p>hi?'区间外':p>mid?'溢价':p<mid?'折价':'均衡'}
  }
  return '<div class="ictPreview">'+ictFactsView(f,true)+'</div>'
 }catch(e){return '<small>'+safe(e.message)+'</small>'}
}
function researchIcon(name){
 const paths={
  book:'M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1v14',
  find:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  arrow:'M5 12h14m-6-6 6 6-6 6',
  close:'M6 6l12 12M6 18 18 6',
  local:'M5 4h14a2 2 0 0 1 2 2v10H3V6a2 2 0 0 1 2-2ZM2 20h20',
  compare:'M3 7h17l-4-4M21 17H4l4 4',
  lines:'M4 5h16M4 12h10M4 19h14',
  chart:'M3 19V5M3 19h18M6 14l5-6 4 3 6-7',
  tune:'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z'
 };
 return '<svg class="researchIcon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="'+paths[name]+'"/></svg>'
}
function ictFactsView(f,preview=false){
 const dir=({1:'bullish',0:'neutral','-1':'bearish'})[f.bias];
 const tag=e=>'<span class="'+(e.up?'up':'down')+'">'+safe(e.name)+(e.up?' ↑':' ↓')+'</span>';
 const row=(key,val,stamp='')=>'<div class="factRow"><span>'+key+'</span><small>'+stamp+'</small><span>'+val+'</span></div>';
 const events=f.events.slice().reverse().map(e=>row(tag(e),px(e.price),'K'+(e.age+1)));
 const zones=f.zones.slice().reverse().map(z=>row(tag(z),px(z.bottom)+' – '+px(z.top),'K'+(z.age+1)));
 const prices=f.levels.map(l=>row(safe(l.name),px(l.price)));
 const section=(title,rows)=>'<div class="factGroup"><b>'+title+'</b><small>'+(rows.length||'暂无')+'</small></div>'+rows.join('');
 return '<details class="ictFacts"><summary><span>主结构 <strong class="'+paTone(dir)+'">'+paDir[dir]+'</strong></span><small>'+
  (preview?'本地 · ':'')+f.count+' 根已收盘</small></summary>'+
  '<div class="factBody"><small>K1 为最新收盘，序号越大越早。</small>'+
  (f.range?row(safe(f.range.location),px(f.range.mid),'均衡价'):'<p>尚无确认区间</p>')+
  section('最近事件',events)+section('有效区域',zones)+section('流动性',prices)+'</div></details>'
}
function ictReport(j,items){
 const v=j.ict,c=j.cross;
 let html='';
 if(c){
  const direction=k=>'<th scope="col">'+k.toUpperCase()+' <span class="'+paTone(c[k])+'">'+paDir[c[k]]+'</span></th>';
  const pair=(title,render)=>'<tr><th scope="row">'+title+'</th><td>'+render('pa')+'</td><td>'+render('ict')+'</td></tr>';
  html+='<section class="crossReport"><h4>'+researchIcon('compare')+'交叉验证<span>'+safe(c.verdict)+'</span></h4>'+
   '<table aria-label="同周期 PA 与 ICT 交叉验证"><thead><tr><th scope="col">近端</th>'+direction('pa')+direction('ict')+'</tr></thead><tbody>'+
   pair('等待',k=>c.watch[k].map(s=>'<p>'+safe(s)+'</p>').join('')||'未提供')+
   pair('失效',k=>safe(c.invalidation[k]))+'</tbody></table>'+
   (c.gate!=='proceed'?'<p class="gold">PA 尚未通过确认条件，继续观察。</p>':'')+
   '<small>同一模型独立解读，方向一致不代表胜率提高。</small></section>'
 }
 if(v){
  html+='<h4>ICT 解盘　'+paDir[v.direction]+'</h4><p>'+safe(v.reasoning)+'</p>'+items(v.evidence)+
   (!c?'<b>等待条件</b>'+items(v.watch_points)+'<p>失效　'+safe(v.invalidation)+'</p>':'')+
   '<p class="gold">反证与风险　'+safe(v.risk)+'</p>'
 }
 if(j.structure){
  html+=ictFactsView(j.structure)+'<details><summary>本地参考 · OpenMobius</summary>'+
   j.references.map(r=>'<button data-ai="knowledge" data-term="'+safe(r.name)+'">'+safe(r.name)+'</button>').join('')+'</details>'
 }
 return html
}

function kbExcerpt({answer,cards}){
 // The offline service prefixes each excerpt with its canonical term.
 let rest=answer;
 const paragraphs=[];
 for(const [i,card] of cards.entries()){
  const prefix=card.name+'　';
  if(!rest.startsWith(prefix))return '<p>'+safe(answer)+'</p>';
  rest=rest.slice(prefix.length);
  const end=i+1===cards.length?rest.length:rest.indexOf('\n\n'+cards[i+1].name+'　');
  if(end<0)return '<p>'+safe(answer)+'</p>';
  const value=rest.slice(0,end);
  paragraphs.push('<p class="kbExcerpt"><strong>'+safe(card.name)+'</strong>'+
   safe(value.startsWith(card.name)?value.slice(card.name.length):'　'+value)+'</p>');
  rest=rest.slice(end+2)
 }
 return paragraphs.join('')||'<p>'+safe(answer)+'</p>'
}
function knowledgeDialog(term=''){
 if(reviewHost()?.time)reviewHost().pause();
 ai.view='knowledge';
 const examples=[['compare','结构对比','BOS 与 CHoCH 有何区别'],['chart','识别条件','IFVG 如何确认'],['lines','常见误区','订单块有哪些常见误区'],['find','概念解释','什么是扫流动性']];
 aiShell(researchIcon('book')+'ICT 专项问答',`<form id="kbForm">
  <div class="kbSearch">${researchIcon('find')}<input id="kbInput" type="search" autocomplete="off" aria-label="ICT 问题" maxlength="600" placeholder="输入问题或术语，如 FVG" required>
  <button class="on" type="submit">本地问答</button></div>
  <div class="kbInfo">${researchIcon('local')}本机检索 · 无需密钥<span class="push"></span><button type="button" id="kbReset" hidden>返回示例</button></div>
  <div id="kbStart"><h4>试试这些问题</h4>
  <div class="kbExamples">${examples.map(([icon,topic,q])=>'<button type="button" data-question="'+q+'"><span>'+researchIcon(icon)+topic+'</span><b>'+q+'</b>'+researchIcon('arrow')+'</button>').join('')}</div></div>
  <section id="kbAnswer" aria-live="polite"></section>
  <div class="kbFooter">知识来源 · OpenMobius<span class="push"></span>ICT / SMC</div></form>`);
 const form=$('kbForm'),input=$('kbInput'),box=$('kbAnswer'),start=$('kbStart'),reset=$('kbReset');
 modelDialog.querySelector('[data-ai="close"]').innerHTML=researchIcon('close');
 let seq=0;
 async function ask(explain=false){
  const question=input.value.trim(),c=ai.config;
  if(!question){input.focus();return}
  const ticket=++seq,body={question};
  start.hidden=true;reset.hidden=false;
  $('aiBody').scrollTop=0;
  if(explain){
   Object.assign(body,{explain:true,provider:c.provider,model:c.model,base:c.base});
   for(const el of form.elements)el.disabled=true
  }
  $('aiError').textContent='';
  if(explain)box.insertAdjacentHTML('afterbegin','<p class="gold" id="kbPending">正在生成解释…</p>');
  else box.textContent='正在查本地库…';
  try{
   const data=await aiPost('knowledge',body);
   if(ticket!==seq||!form.isConnected)return;
   const cards=data.cards.map(r=>'<details><summary><span>'+safe(r.school)+'</span>'+safe(r.name)+'</summary><p>'+safe(r.definition)+'</p>'+
    ['rules','mistakes'].map((k,i)=>'<b>'+['识别条件','常见误区'][i]+'</b><ul>'+r[k].map(x=>'<li>'+safe(x)+'</li>').join('')+'</ul>').join('')+
    '<p class="aiMeta">OpenMobius / '+safe(r.id)+'<br>'+safe(r.sources.join(' · '))+'</p></details>').join('');
   box.innerHTML='<h4>'+safe(question)+'</h4>'+
    (data.explanation?'<p class="gold">AI 解释 · '+safe(c.model)+'</p><p>'+safe(data.explanation)+'</p>':'')+
    '<div class="aiMeta">本地摘录 · 命中 '+data.cards.length+' 张，共 '+data.count+' 张</div>'+kbExcerpt(data)+
    data.cards.filter(c=>c.chart_rule).map(c=>'<p class="kbRule"><b>图表口径 · '+safe(c.name)+'</b><br>'+safe(c.chart_rule)+'</p>').join('')+
    (cards?'<div class="kbSources">查看知识卡与来源</div>'+cards:'')+
    (cards&&!explain&&c?.configured?'<div class="kbPaid"><span>仅发送问题和卡片摘录至 '+safe(c.base)+'，不含行情。</span><button type="button" id="kbExplain">AI 解释 · 付费 1 次</button></div>':'');
   const more=box.querySelector('#kbExplain');
   if(more)more.onclick=()=>{input.value=question;ask(true)}
  }catch(e){if(ticket===seq&&form.isConnected){if(!explain)box.textContent='';$('aiError').textContent=e.message}}
  finally{if(explain){box.querySelector('#kbPending')?.remove();for(const el of form.elements)el.disabled=false}}
 }
 form.onsubmit=e=>{e.preventDefault();ask()};
 reset.onclick=()=>{seq++;box.replaceChildren();input.value='';$('aiError').textContent='';start.hidden=false;reset.hidden=true;$('aiBody').scrollTop=0;input.focus()};
 for(const btn of form.querySelectorAll('.kbExamples button'))btn.onclick=()=>{input.value=btn.dataset.question;ask()};
 input.focus();
 if(term){input.value=term;ask()}
}
