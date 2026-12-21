'use strict';
const B={request:0, period:30, series:'real', data:null, summary:'', events:[]};
const providers={
 ny:['纽约联储 · 就业与物价','https://www.newyorkfed.org/research/calendars/nationalecon_cal'],
 fed:['美联储 · FOMC','https://www.federalreserve.gov/newsevents/calendar.htm'],
 bea:['美国经济分析局 · GDP / PCE','https://www.bea.gov/news/schedule'],
 real:['财政部 · 实际收益率','https://home.treasury.gov/treasury-daily-interest-rate-xml-feed'],
 nominal:['财政部 · 名义收益率','https://home.treasury.gov/treasury-daily-interest-rate-xml-feed'],
 cot:['CFTC · 黄金期货','https://www.cftc.gov/MarketReports/CommitmentsofTraders/HistoricalCompressed/index.htm']
};
const signed=(v,n=2)=>(v>0?'+':'')+fmt(v,n);
const tone=v=>v>0?'up':v<0?'down':'muted';
function curve(values,color,large=false){
 const lo=Math.min(...values),hi=Math.max(...values),w=large?420:125,h=large?88:30;
 const points=values.map((v,i)=>[w*i/Math.max(values.length-1,1),hi===lo?h/2:4+(h-8)*(hi-v)/(hi-lo)]);
 const path=points.map(p=>p.join(',')).join(' ');
 return '<svg aria-hidden="true" viewBox="0 0 '+w+' '+h+'" preserveAspectRatio="none">'+
 (large?[.1,.5,.9].map(k=>'<path stroke="#25323f" stroke-dasharray="3 4" d="M0 '+h*k+'h'+w+'"/>').join(''):'')+
 '<polygon points="0,'+h+' '+path+' '+w+','+h+'" fill="'+color+'" opacity=".085"/>'+
 '<polyline points="'+path+'" stroke="'+color+'" fill="none" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>'
}
function updateBriefStatus(){
 const live=onlineGold();
 if(B.data?.live&&live&&B.offset!==S.offset){
  B.offset=S.offset;
  paintBrief();return
 }
 if(B.data&&(!S.online||B.data.live!==!!live||Math.abs(Date.now()/1000-B.data.now)>60)){
  $('frameLabel').textContent='上次读取 · '+tm(B.data.now);
 }
}
function frameTable(data){
 const states={};
 $('frames').innerHTML=Object.entries(data.frames).map(([tf,rows])=>{
  if(rows.length<40)return '<div class="matrix"><b>'+tf+'</b><small>数据不足</small></div>';
  const m=inspectStructure(rows),bar=rows.at(-1),delta=100*(bar[4]/rows.at(-2)[4]-1);
  const title=(m.state==='交易区间'||m.state==='极端震荡'?'':m.up?'上行 · ':'下行 · ')+m.state;
  states[tf]=title;
  const close=rows.slice(-40).map(r=>r[4]);
  const open=dt(bar[0]-(data.live?S.offset||0:0)).slice(0,16);
  return '<button data-frame="'+tf+'" class="matrix" title="末根开盘 '+open+' · '+rows.length+' 根"><b>'+tf+'</b>'+
   curve(close,close.at(-1)>=close[0]?UP:DN)+'<span>'+px(bar[4])+'</span><span class="'+tone(delta)+'">'+signed(delta)+'%</span>'+
   '<span>'+title+'</span><span>'+px(m.atr)+'</span><span>'+fmt(m.er,3)+'</span></button>'
 }).join('');
 $('frameLabel').textContent=(data.live?'MT5 已收盘':'本地历史')+' · V3 规则 · '+tm(data.now);
 const groups=new Map();
 for(const tf of ['M15','H1','H4']){
  const state=states[tf];
  if(state)groups.set(state,[...(groups.get(state)||[]),tf])
 }
 const summary=Array.from(groups,([state,tfs])=>tfs.join('、')+(tfs.length>1?' 均为':' 为')+state).join('，');
 const last=data.frames.M15.at(-1);
 return (data.live?'':'本地历史 · ')+(last?dt(last[0]-(data.live?S.offset||0:0)).slice(0,16)+' 开盘的 M15 收于 '+px(last[4])+'。':'')+(summary?summary+'。':'已收盘数据不足。')
}
function plot(key){
 const cot=key==='cot',node=$(cot?'cotPlot':'yieldPlot'),item=B.data.sources[key],rows=item.rows;
 if(!rows.length){
  node.innerHTML='<p class="empty">'+(item.busy?'正在同步官方数据…':'暂无数据 · 可查看数据与口径')+'</p>';
  return ''
 }
 const last=rows.at(-1),[day,v,long,short]=last,diff=rows.length>1?v-rows.at(-2)[1]:null;
 const unit=cot?' 手':'%', val=x=>fmt(x,cot?0:2)+unit;
 const chg=diff===null?'—':(cot?'周变动 '+signed(diff,0)+' 手':'日变动 '+signed(100*diff,0)+' bp');
 const older=(B.data.now-Date.parse(day)/1000)>(cot?12:5)*86400;
 const status=item.error?' · 缓存':older?' · 较早数据':'';
 node.innerHTML='<div class="reading"><strong>'+val(v)+'</strong><span class="'+tone(diff)+'">'+chg+'</span><small>'+day+status+'</small></div>'+
 '<div class="trend">'+curve(rows.map(r=>r[1]),cot?GOLD:'#74bafa',true)+'<i hidden></i></div>'+
 '<div class="plotNote"><span>'+rows[0][0]+'</span><span>'+(cot?'多 '+fmt(long,0)+' · 空 '+fmt(short,0):'美国财政部 · '+rows.length+' 个观测日')+'</span></div>';
 const graph=node.querySelector('.trend'),tip=graph.querySelector('i');
 graph.onpointermove=e=>{
  const rect=graph.getBoundingClientRect(),f=clamp((e.clientX-rect.left)/rect.width,0,1);
  const r=rows[Math.round(f*(rows.length-1))];
  tip.hidden=false;tip.textContent=r[0]+'  '+val(r[1]);tip.style.left=clamp(f*rect.width,0,Math.max(0,rect.width-tip.offsetWidth))+'px'
 };
 graph.onpointerleave=()=>tip.hidden=true;
 return day+' '+(cot?'黄金期货管理基金净仓':key==='real'?'10 年实际收益率':'10 年名义收益率')+' '+val(v)+'，'+chg+status+'。'
}
function agenda(){
 const now=Date.now()/1000;
 const events=B.events.filter(([t])=>B.period>0?t>now&&t<=now+B.period*86400:t<=now&&t>=now+B.period*86400);
 if(B.period<0)events.reverse();
 let previous='';
 $('events').innerHTML=events.map(([t,name,source])=>{
  const date=dt(t).slice(0,10),head=previous===date?'':'<div class="evDate">'+date.slice(5)+'  周'+'日一二三四五六'[new Date((t+28800)*1000).getUTCDay()]+'</div>';
  previous=date;
  return head+'<div class="evRow"><b>'+hh(t)+'</b><span>'+safe(name)+'</span><small>'+({ny:'纽约联储',fed:'美联储',bea:'BEA'})[source]+'</small></div>'
 }).join('')||'<div class="empty">本段暂无已收录的日程</div>';
 const next=B.events.find(([t])=>t>now);
 if(!next){$('upNext').textContent='暂无后续排期';return ''}
 const [t,name]=next,mins=Math.ceil((t-now)/60);
 const left=(mins>=1440?Math.floor(mins/1440)+' 天 ':'')+Math.floor(mins%1440/60)+' 小时 '+mins%60+' 分';
 $('upNext').innerHTML='<small>下一项 · '+dt(t).slice(5,16)+'</small><strong>'+safe(name)+'</strong><span>距计划发布 '+left+'</span>';
 return '下一项日程为 '+dt(t).slice(0,16)+' '+name+'（北京时间）。'
}
function briefBias(frames,offset){
 const rows=frames.M15,bar=rows.at(-1);
 if(rows.length<40)return {html:'<div class="empty">日内偏向 · M15 数据不足</div>',text:''};
 const day=Math.floor(bar[0]/daySeconds)*daySeconds;
 const snapshot=dailySnapshot(frames.D1,day);
 const prior=priorLevels(snapshot?.closed||[],rows,0);
 // 简报源时间为经纪商时间，时段和纽约零点使用与主图相同的校正。
 const bars=rows.map(([t,...values])=>[t-offset,...values]);
 const view=ictView(bars,inspectStructure(bars),false,900,prior);
 return biasPanel(snapshot,prior,view,bar,nyMidnightOpen(bars,bar[0]-offset),'M15')
}
function paintBrief(){
 const data=B.data;
 B.events=['ny','fed','bea'].flatMap(k=>data.sources[k].rows.map(r=>[...r,k])).sort((a,b)=>a[0]-b[0]);
 const summary=frameTable(data),next=agenda();
 const bias=briefBias(data.frames,data.live?S.offset||0:0);
 $('briefBias').innerHTML=bias.html;
 $('briefText').textContent=summary;
 B.summary='XAUUSD · '+dt(data.now).slice(0,19)+' 北京时间\n'+[summary,bias.text,next,plot(B.series),plot('cot')].filter(Boolean).join('\n');
 const items=Object.values(data.sources),ok=items.filter(s=>s.rows.length&&!s.error).length;
 $('quality').innerHTML=dot(ok===items.length)+(items.some(s=>s.busy)?'同步中':ok+' / 6 来源可用')+' · 日程按已公布排期收录，可能调整';
 $('explain').hidden=!data.model;
 updateBriefStatus()
}
async function loadBrief(){
 const req=++B.request;
 let delay=15000;
 try{
  const data=await get('brief');
  if(req!==B.request)return;
  B.data=data;B.offset=S.offset;paintBrief();
  if(Object.values(data.sources).some(s=>s.busy))delay=2500
 }catch(e){
  if(req!==B.request)return;
  $('quality').textContent='简报服务不可用 · 暂停更新';
  $('frameLabel').textContent='刷新失败';
  if(!B.data)$('briefText').textContent='暂时无法读取简报，请检查本机服务。';
  console.warn(e)
 }
 B.timer=setTimeout(loadBrief,delay)
}
$('brief').onclick=e=>{
 const b=e.target.closest('button');
 if(!b||!B.data)return;
 const {frame,series,period}=b.dataset;
 if(frame){
  switchPage('analysis');
  if(frame!==S.tf)document.querySelector('#tools [data-c="'+frame+'"]').click()
 }else if(series||period){
  if(series)B.series=series;else B.period=+period;
  for(const el of b.parentElement.querySelectorAll('button'))el.classList.toggle('selected',el===b);
  paintBrief()
 }
};
$('copy').onclick=async()=>{
 if(!B.summary)return;
 const tick=S.gold.tick;
 const quote=onlineGold()?'\n'+dt(tick.received).slice(0,19)+' 收到 Bid '+px(tick.bid)+'，Ask '+px(tick.ask)+'，点差 '+px(tick.ask-tick.bid)+'。':'\n实时行情暂不可用。';
 const content=B.summary+quote;
 try{await navigator.clipboard.writeText(content);notify('黄金简报已复制')}
 catch{dialog('黄金简报','<p style="white-space:pre-wrap">'+safe(content)+'</p>')}
};
$('details').onclick=()=>{
 if(!B.data)return;
 const rows=Object.entries(providers).map(([k,[label,url]])=>{
  const s=B.data.sources[k];
  return '<div class="line"><a class="gold" target="_blank" rel="noreferrer" href="'+url+'">'+label+' ↗</a>'+space+
   '<small>'+(s.busy?'同步中':s.error?'同步失败 · '+safe(s.error):s.rows.length+' 条')+' · '+(s.at?dt(s.at).slice(5,16):'无缓存')+'</small></div>'
 }).join('');
 dialog('黄金简报 · V4',rows+'<p>以上为本机同步时间。日程按美国东部时间换算为北京时间，过去的排期不代表已实际发布。日历只覆盖已收录项目。</p>'+
 '<p>收益率以观测日为准，1 bp 为 0.01 个百分点。CFTC 按报告持仓日展示 COMEX 黄金 088691 期货，管理基金净仓为多头减空头。日线和周报均有发布延迟。</p>'+
 '<p>日内偏向以已收盘 D1 的最近一次主结构突破定向。昨日越界比较前两个交易日的高低点，昨收位置从昨低向昨高计算。纽约零点取纽约当地 00:00 开盘价，缺棒显示横线。历史文件沿用原时间轴。</p>'+
 '<p>未扫水平和独角兽以最近 200 根 M15 主结构为准。结构分析页可读更长历史，较早的区域可能只在该页出现。</p>'+
 '<p>六周期沿用 V3 的 40 根通道和状态规则，最多读取 200 根已收盘 K 线。宏观数据不参与历史回放。简报按本地规则生成。</p>')
};
$('explain').onclick=async()=>{
 if(!B.summary)return;
 const stamp=dt(B.data.now).slice(0,19);
 $('explain').disabled=true;$('explain').textContent='解读中…';
 try{
  const r=await fetch('/api/explain',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({summary:B.summary}),signal:AbortSignal.timeout(68000)});
  const {text}=await r.json();
  if(S.page==='brief'&&!$('modal').open)dialog('本地模型解读','<p>'+stamp+' · 生成内容请核对原始数值</p><p>'+safe(text||'本地模型不可用，仍可查看规则简报。')+'</p>')
 }catch{notify('本地模型不可用')}
 finally{$('explain').disabled=false;$('explain').textContent='本地模型解读'}
};
