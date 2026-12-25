'use strict';
const PA={key:'',revision:0,data:null,zones:true,breaks:true,geometry:false,replay:false,highlight:0};
const usingPA=()=>S.page==='pa';
const paDir={bullish:'偏多',bearish:'偏空',neutral:'中性'};
const paType={inside:'内包线',outside_bull:'外包阳线',outside_bear:'外包阴线',flat:'平线',doji:'十字星',trend_bull:'趋势阳线',trend_bear:'趋势阴线',other:'普通 K 线'};
const paQuality={none:'暂无突破',wick_probe:'影线试探',close_breakout:'收盘突破',failed:'假突破',testing:'回测中',surviving:'突破保持'};
const paEvent={failed:'假突破',breakout:'突破',test:'回测'};
const paTone=d=>d==='bullish'?'up':d==='bearish'?'down':'muted';
const paPct=x=>x==null?'—':fmt(x*100,1)+'%';
const paTime=t=>dt(t-PA.offset).slice(0,16);
function resetPA(message='等待读取已收盘 K 线'){
 clearTimeout(PA.timer);PA.revision++;PA.data=null;PA.key='';PA.highlight=0;
 $('paPanel').innerHTML='<div class="empty">'+message+'</div>';$('paDesk').replaceChildren()
}
function syncPA(confirmed){
 const row=S.rows[confirmed-1];
 if(!row){resetPA();return}
 const mt=!S.review&&!!S.gold.rows?.length,source=S.instrument?'market':S.review?'replay':mt?'mt5':'archive';
 const offset=mt?S.offset||0:0,stamp=row[0]+offset;
 const key=[S.page,S.tf,source,stamp,offset,...row.slice(1,5)].join('/');
 if(key===PA.key)return;
 resetPA('正在计算 PA 结构…');PA.key=key;PA.offset=offset;
 const revision=PA.revision,tf=S.tf;
 PA.timer=setTimeout(async()=>{
  try{
   const result=await get(S.instrument?'market-pa?'+new URLSearchParams({...S.instrument,feed:S.instrument.source,tf,stamp}):'pa?tf='+tf+'&source='+source+'&stamp='+stamp);
   if(revision!==PA.revision)return;
   if(result.stamp!==stamp||result.source!==source)throw Error('snapshot mismatch');
   const d=result.selected;
   if(!d){$('paPanel').innerHTML='<div class="empty">该时点没有足够的已收盘数据，至少需要 40 根。</div>';return}
   if(d.summary.tf!==tf||d.summary.stamp!==stamp||d.summary.close!==row[4])throw Error('bar mismatch');
   PA.data=result;paPanel();paDesk();draw()
  }catch(e){
   if(revision!==PA.revision)return;
   PA.data=null;
   $('paPanel').innerHTML='<div class="empty">诊断暂不可用 <button data-action="retry">重试</button></div>';
   console.warn(e)
  }
 },S.drag?130:0)
}
function candleTags(g){
 return [g.ioi_pattern?'IOI':'',g.inside_sequence==='none'?'':g.inside_sequence.toUpperCase(),
  ({MDB:'微型双底',MDT:'微型双顶'})[g.micro_double],
  ({bull_gap:'均线上方缺口',bear_gap:'均线下方缺口'})[g.gap_bar]].filter(Boolean).join(' · ')
}
function paPanel(){
 const {selected:d,source,commit}=PA.data,m=d.market,a=d.summary,g=d.candles[0],e=d.evidence;
 const fact=(label,v,style='')=>'<div><small>'+label+'</small><b class="'+style+'">'+v+'</b></div>';
 const dir=x=>fact('近端方向',paDir[x],paTone(x));
 const heading=(label,extra)=>'<h3>'+label+'<small>'+extra+'</small></h3>';
 const prices=(label,list,color)=>'<div class="paLevels"><span class="'+color+'">'+label+'</span>'+[0,1,2].map(i=>'<b>'+px(list[i])+'</b>').join('')+'</div>';
 const origins=S.instrument?safe(S.instrument.symbol):S.review?'历史回放':source==='mt5'?'MT5 快照':'历史文件';
 const hl=[m.hl_count.bull_candidate,m.hl_count.bear_candidate].filter(v=>v!=='none').join(' / ').toUpperCase();
 const events=m.breakout_events.map(ev=>{
  const date=paTime(d.candles[ev.trigger_seq-1].stamp);
  return '<button class="paEvent" data-seq="'+ev.trigger_seq+'" title="'+date+' · '+safe(ev.note)+'"><small>'+date.slice(5)+'</small><span class="'+(ev.event==='failed'?'gold':ev.level_kind==='range_high'?'up':'down')+'">'+paEvent[ev.event]+'</span><span>'+(ev.level_kind==='range_high'?'上沿':'下沿')+'</span><b>'+px(ev.level_price)+'</b></button>'
 }).join('');
 const summary=a.conflict?'近端和背景方向相反。':a.direction==='neutral'?'近端方向投票为中性。':a.direction===a.background?'近端与背景方向一致。':'背景方向尚未明确。';
 const nearest=[['支撑',m.supports[0]],['阻力',m.resistances[0]]].filter(x=>x[1]!=null).sort((x,y)=>Math.abs(x[1]-a.close)-Math.abs(y[1]-a.close))[0];
 const gap=nearest?'距最近'+nearest[0]+' '+px(Math.abs(a.close-nearest[1]))+'。':'';
 const position='末根收于 '+px(a.close)+'，'+(gap||'区间位置 '+paPct(m.price_position)+'。');
 const momentum=({'是':'强','否':'弱','中性':'中性'})[d.momentum]||'—';
 PA.copy=[(S.gold.symbol||'XAUUSD')+' · '+a.tf+' · '+origins+' · PA_Agent '+commit.slice(0,7),'末根开盘 '+paTime(a.stamp)+'。'+a.state+'，近端'+paDir[a.direction]+'，背景'+paDir[a.background]+'，惯性'+momentum+'。',position,'支撑 '+(m.supports.map(px).join(' / ')||'—')+'，阻力 '+(m.resistances.map(px).join(' / ')||'—')+'。',...m.breakout_events.map(ev=>paTime(d.candles[ev.trigger_seq-1].stamp)+' '+ev.note+' · '+px(ev.level_price))].join('\n');
 $('paPanel').innerHTML=heading('PA_Agent · '+a.tf,origins+' · 已收盘')+
 '<div class="section paIntro"><div class="flex"><strong class="gold">'+a.state+'</strong>'+space+'<button data-action="why">判断依据 ↗</button></div>'+
 '<div class="facts">'+dir(a.direction)+fact('背景方向',paDir[a.background],paTone(a.background))+fact('近端惯性',momentum)+'</div>'+
 '<p>'+summary+position+'近 40 根走势效率 '+paPct(e.efficiency)+'，近 10 根重叠率 '+paPct(e.overlap)+'。</p>'+
 '<small>末根开盘 '+paTime(a.stamp)+' · 样本 '+a.count+' 根</small></div>'+
 heading('关键价位','近 40 根 · 由近到远')+'<div class="section">'+prices('阻力',m.resistances,'down')+prices('支撑',m.supports,'up')+
 '<div class="paRange"><i style="left:'+clamp(100*(m.price_position??.5),0,100)+'%"></i></div>'+
 '<div class="flex"><small>'+px(m.range_low)+'</small>'+space+'<small>收盘位置 '+paPct(m.price_position)+'</small>'+space+'<small>'+px(m.range_high)+'</small></div></div>'+
 heading('末根形态','K1 · '+paTime(a.stamp).slice(11))+
 '<div class="section"><div class="flex"><b>'+paType[g.bar_type]+'</b>'+space+'<small>'+candleTags(g)+'</small></div>'+
 '<div class="facts">'+fact('上影线',paPct(g.upper_wick_ratio))+fact('实体',paPct(g.body_ratio))+fact('下影线',paPct(g.lower_wick_ratio))+'</div>'+
 '<p>振幅 '+fmt(g.range_atr_ratio,2)+' ATR · 回撤计数候选 '+(hl||'暂无')+'</p></div>'+
 heading('突破与回测',(a.eventSeq>12?'较早事件 · ':'')+(paQuality[a.quality]||a.quality))+(events||'<div class="empty">近 40 根没有识别到突破事件</div>')+
 '<div class="paSource">本地规则 · '+commit.slice(0,7)+' · <button data-action="source">算法与来源</button> · <button data-action="copy">复制诊断</button></div>'
}
function paDesk(){
 const {frames,selected:d}=PA.data;
 if(PA.geometry){
  $('paDesk').innerHTML='<div class="paBars">'+d.candles.slice(0,12).reverse().map(g=>{
   const kind=paType[g.bar_type],col=g.bar_type.endsWith('bull')?UP:g.bar_type.endsWith('bear')?DN:GOLD;
   const [wick,body]=[g.upper_wick_ratio||0,g.body_ratio||0];
   return '<button data-seq="'+g.seq+'" title="'+paTime(g.stamp)+' '+candleTags(g)+'"><small>K'+g.seq+'</small><svg viewBox="0 0 28 48"><path d="M14 2V46" stroke="'+col+'"/><rect x="8" y="'+(2+44*wick)+'" width="12" height="'+Math.max(1,body*44)+'" fill="'+col+'"/></svg><span>'+kind+'</span><small>实体 '+paPct(g.body_ratio)+'</small></button>'
  }).join('')+'</div>';
  return
 }
 $('paDesk').innerHTML='<div class="paFrames">'+frames.map(a=>{
  if(a.unavailable)return '<div class="empty">'+a.tf+' · 数据不足</div>';
  return '<button data-frame="'+a.tf+'" class="'+(a.tf===S.tf?'current':'')+'" title="查看 '+a.tf+' 最新结构"><div class="flex"><b>'+a.tf+'</b>'+space+'<span class="'+paTone(a.direction)+'">'+paDir[a.direction]+'</span></div>'+
   '<strong>'+a.state+'</strong><span>'+(a.eventSeq>12?'较早 · ':'')+(paQuality[a.quality]||a.quality)+'</span><small>开盘 '+paTime(a.stamp).slice(5)+'</small></button>'
 }).join('')+'</div>'
}
function paintPA(ctx,confirmed,x,y,right,top,bot){
 syncPA(confirmed);
 if(!PA.data?.selected)return;
 const {market:m}=PA.data.selected,{c,line,text,box}=ctx;
 c.save();c.beginPath();c.rect(0,top,right,bot-top);c.clip();
 if(PA.zones){
  const start=Math.max(2,x(40)),used=[];
  for(const [list,col,prefix] of [[m.supports,UP,'S'],[m.resistances,DN,'R']]){
   for(const [i,p] of list.entries()){
    const h=y(p);
    if(h<top||h>bot)continue;
    line(start,h,right,h,col+'b0',1,[4,4]);
    let pos=h;
    while(used.some(other=>Math.abs(pos-other)<16))pos+=prefix==='S'?16:-16;
    if(pos<top+7||pos>bot-7)continue;
    used.push(pos);
    const xx=Math.max(3,start-96);
    if(xx+80<start)line(xx+80,pos,start,h,col+'99',1);
    box(xx,pos-8,80,16,'#0d1823ef');
    text(prefix+(i+1)+' '+px(p),xx+4,pos,col,'left',11)
   }
  }
 }
 if(PA.breaks){
  const seen=[];
  for(const ev of m.breakout_events){
   const xx=x(ev.trigger_seq),p=y(ev.level_price),upper=ev.level_kind==='range_high';
   const col=ev.event==='failed'?GOLD:upper?UP:DN;
   const r=S.rows[confirmed-ev.trigger_seq];if(!r||xx<0||xx>right)continue;
   let yy=clamp(y(r[upper?2:3])+(upper?-18:18),top+10,bot-10);
   const tx=clamp(xx,25,right-25);
   while(seen.some(([a,b])=>Math.abs(a-tx)<49&&Math.abs(b-yy)<19))yy+=upper?20:-20;
   seen.push([tx,yy]);line(xx,p,tx,yy,col,1,[2,2]);box(xx-2,p-2,4,4,col);
   box(tx-23,yy-9,46,18,'#101c28');text(paEvent[ev.event],tx,yy,col,'center',11)
  }
 }
 if(PA.highlight){
  const xx=x(PA.highlight);box(xx-S.dx/2,top,S.dx,bot-top,'#f6ce7538');line(xx,top,xx,bot,GOLD,1,[3,4])
 }
 c.restore()
}
function paClick(e){
 const b=e.target.closest('button');if(!b)return;
 if(b.dataset.action==='retry'){resetPA();draw();return}
 if(!PA.data?.selected)return;
 const {selected:d,commit,version}=PA.data;
 if(b.dataset.frame){
  if(S.pan){S.pan=0;draw()}
  document.querySelector('#tools [data-c="'+b.dataset.frame+'"]').click()
 }else if(b.dataset.seq){
  const seq=+b.dataset.seq,g=d.candles[seq-1];if(!g)return;
  PA.highlight=seq;draw();
  const notes=d.market.breakout_events.filter(v=>v.trigger_seq===seq).map(v=>v.note+' · '+px(v.level_price));
  dialog('K'+seq+' · '+paType[g.bar_type],'<p>'+paTime(g.stamp)+' 开盘 · '+d.summary.tf+'</p><p>上影 '+paPct(g.upper_wick_ratio)+'，实体 '+paPct(g.body_ratio)+'，下影 '+paPct(g.lower_wick_ratio)+'。振幅 '+fmt(g.range_atr_ratio,2)+' ATR。</p><p>'+safe([candleTags(g),...notes].filter(Boolean).join('。'))+'</p>');
  $('modal').addEventListener('close',()=>{PA.highlight=0;draw()},{once:true})
 }else if(b.dataset.action==='copy'){
  const content=PA.copy;
  const fallback=()=>dialog('PA 诊断','<p style="white-space:pre-wrap">'+safe(content)+'</p>');
  if(navigator.clipboard)navigator.clipboard.writeText(content).then(()=>notify('已复制 PA 诊断'),fallback);else fallback()
 }else if(b.dataset.action==='why'){
  const a=d.summary,m=d.market;
  dialog('PA_Agent · '+a.tf+' 判断依据','<p>按最近 40 根计算为 '+a.state+'。区间宽度 '+fmt(m.range_width_atr,2)+' ATR，EMA20 为 '+px(d.ema)+'，ATR14 为 '+px(d.atr)+'。</p><b>方向投票 · '+paDir[a.direction]+'</b><p>'+safe(d.vote)+'</p><b>惯性评估</b><p>'+safe(d.momentumReason)+'</p><p>以上是原版程序规则的判断，未进行大模型复核。</p>')
 }else if(b.dataset.action==='source'){
  dialog('算法与来源','<p><a class="gold" href="https://github.com/rosemarycox5334-debug/PA_Agent/tree/'+commit+'" target="_blank" rel="noreferrer">PA_Agent · '+commit.slice(0,7)+' ↗</a> · AGPL-3.0</p><p>周期分类 '+version+'。方向来自五信号投票，背景来自趋势模块。形态、突破事件与支撑阻力由上游 K 线和市场特征模块计算。价位虚线只标记当前快照的参考价，S 为支撑，R 为阻力。</p><p>每周期最多 200 根已收盘 K 线。K1 为最新收盘，发生假突破的时间取收回区间的确认棒。候选价位可随新 K 线变化。报价次数不作为成交量。未生成交易指令。</p><p>多周期以选中棒的周期结束时间为界。切换周期会回到该周期最新位置。结构分析页和黄金简报沿用独立的 V3 规则。</p>')
 }
}
$('paPanel').onclick=$('paDesk').onclick=paClick;
