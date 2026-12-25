'use strict';
const Research=(()=>{
 const percent=v=>Number.isFinite(v)?fmt(v*100,1)+'%':'—';
 const signed=v=>Number.isFinite(v)?'<span class="'+(v>=0?'labUp':'labDown')+'">'+(v>0?'+':'')+fmt(v,3)+'</span>':'—';
 const stamp=t=>dt(t).slice(0,16);
 const table=(head,body)=>'<div class="rTable"><table><thead><tr>'+head.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+body.map(row=>'<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
 const cards=items=>'<div class="rCards">'+items.map(([name,x])=>'<div><small>'+name+'</small><b>'+x+'</b></div>').join('')+'</div>';
 const options=items=>items.map(([k,v])=>'<option value="'+safe(k)+'">'+safe(v)+'</option>').join('');
 function spark(data,color='#54b6ff',h=74){
  if(data.length<2)return '';
  const lo=Math.min(...data),hi=Math.max(...data);
  const pts=data.map((v,i)=>[500*i/(data.length-1),h-5-(h-10)*(v-lo)/(hi-lo||1)].map(x=>x.toFixed(2)).join(',')).join(' ');
  return '<svg class="rCurve" viewBox="0 0 500 '+h+'" preserveAspectRatio="none" style="height:'+h+'px"><polyline points="'+pts+'" fill="none" stroke="'+color+'" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>'
 }
 function open(body,started=performance.now()){
  if(Studies.compute().some(d=>d.pending)&&performance.now()-started<5500){
   body.innerHTML='<p>正在等待 Pine 脚本输出，完成后自动载入…</p>';
   setTimeout(()=>{if(body.isConnected&&$('studyCenter').open)open(body,started)},80);
   return
  }
  const end=Math.min(S.rows.length-Number(S.studyForming),S.axis?.end??S.rows.length);
  const rows=S.rows.slice(0,end);
  const outputs=Studies.compute(),values={close:rows.map(r=>r[4]),rsi:LabMath.line(rows,'RSI'),er:LabMath.line(rows,'ER',20),z:LabMath.line(rows,'Z',20)};
  const fields=[['rsi','RSI 14'],['er','ER 20'],['z','Z 分数 20'],['close','收盘价']];
  const rules=S.studySet.rules;
  let pending=false;
  for(const {p,lines,error} of outputs){
   if(error){pending=true;continue}
   lines.forEach((line,i)=>{
    const id=p.id+'_'+i;values[id]=line.slice(0,end);
    fields.push([id,Studies.title(p)+' · '+Studies.labels(p)[i]])
   })
  }
  const validRules=rules.filter(r=>r.conditions.every(c=>Array.isArray(values[c.left])&&(c.right==='number'||Array.isArray(values[c.right]))));
  const tabs=['历史信号','因子分析','策略回测','参数优化','相似走势','复盘教练'];
  let tab=0,exportRows=[];
  const input=(id,label,v,min,max,step='any')=>'<label>'+label+'<input id="r'+id+'" type="number" value="'+v+'" min="'+min+'" max="'+max+'" step="'+step+'" required></label>';
  const select=(id,label,list)=>'<label>'+label+'<select id="r'+id+'">'+options(list)+'</select></label>';
  body.innerHTML='<div class="rTabs">'+tabs.map((t,i)=>'<button data-research="'+i+'">'+t+'</button>').join('')+'</div>'+
   '<p>已冻结 '+rows.length+' 根收盘数据　'+(rows.length?stamp(rows[0][0])+' — '+stamp(rows.at(-1)[0])+' 开盘':'等待数据')+
   (pending?'　部分指标正在计算或不可用，稍后重新进入。':'')+'</p>'+
   '<form id="rForm"><div class="rFields">'+
   select('Rule','信号来源',[['','单线条件'],...validRules.map(r=>[r.id,r.name])])+select('Factor','因子 / 指标线',fields)+
   select('Op','条件',[['up','上穿'],['down','下穿'],['gt','大于'],['lt','小于']])+input('Value','阈值',50,-1e10,1e10)+
   select('Dir','方向',[[1,'多'],[-1,'空']])+input('H','观察 / 持有根数',10,1,250,1)+
   input('SL','止损价差',0,0,1e5)+input('TP','止盈价差',0,0,1e5)+input('Cost','往返总成本',.5,0,1000)+
   select('Tune','搜索参数',[['value','信号阈值'],['hold','持有根数']])+input('Min','最小值',30,-1e8,1e8)+input('Max','最大值',70,-1e8,1e8)+input('Step','步长',5,.000001,1e8)+input('Train','训练段 %',70,40,90,1)+input('Samples','最少训练交易',5,1,10000,1)+input('N','匹配长度',30,8,150,1)+
   '<button id="rGo" class="primary">计算</button><button type="button" id="rExport">导出 CSV</button></div></form><div id="rOut"></div>';
  const out=$('rOut');
  const val=k=>$('r'+k).value,num=k=>+val(k);
  function visibility(){
   const rule=!!val('Rule')&&[0,2,3].includes(tab);
   if(rule)$('rTune').value='hold';
   $('rTune').disabled=rule;
   const keys=[['Rule','Factor','Op','Value','Dir','H'],['Factor','H'],['Rule','Factor','Op','Value','Dir','H','SL','TP','Cost'],['Rule','Factor','Op','Value','Dir','H','SL','TP','Cost','Tune','Min','Max','Step','Train','Samples'],['N','H'],[]][tab];
   for(const el of body.querySelectorAll('.rFields input, .rFields select')){
    const k=el.id.slice(1);
    const hide=!keys.includes(k)||rule&&['Factor','Op','Value'].includes(k)||tab===3&&(val('Tune')==='hold'?k==='H':k==='Value');
    el.parentElement.hidden=hide;el.disabled=hide||rule&&k==='Tune'
   }
   $('rGo').hidden=tab===5;
   $('rExport').hidden=!exportRows.length
  }
  function report(result){
   const orders=result.orders;
   exportRows=[['信号棒开盘','入场时间','开仓价','离场棒开盘','平仓价','原因','净价差'],...orders.map(t=>[stamp(rows[t.signal][0]),stamp(rows[t.i][0]),t.entry,stamp(rows[t.exit][0]),t.price,t.reason,t.pnl.toFixed(4)])];
   return cards([['交易数',orders.length],['净价差',signed(result.net)],['平仓回撤',fmt(result.dd)],['胜率',percent(result.win)],['平均收益',signed(result.avg)]])+
    spark(result.curve)+
    '<p>单仓 · 信号收盘后下一根开盘执行 · 每单位标的价差，往返总成本每笔扣一次。止损和止盈填 0 关闭。同棒双触按止损，跳空按开盘价，段末平仓。下表显示最近 100 笔。</p>'+
    table(exportRows[0],exportRows.slice(1).reverse().slice(0,100))
  }
  function render(){
   exportRows=[];visibility();
   for(const b of body.querySelectorAll('[data-research]'))b.classList.toggle('selected',+b.dataset.research===tab);
   if(tab===5){coach(out,rows);return}
   if(!rows.length||!$('rForm').checkValidity()){out.textContent='请检查输入范围和图表数据';return}
   const h=num('H'),factor=values[val('Factor')],dir=num('Dir'),op=val('Op');
   const rule=validRules.find(r=>r.id===val('Rule'));
   const events=rule?LabMath.signals(rule,values,rows.length):LabMath.crossings(factor,op,num('Value'));
   const opt={dir,h,op,events,sl:num('SL'),tp:num('TP'),cost:num('Cost')};
   if(tab===0){
    const f=LabMath.forward(rows,events,h,dir);
    exportRows=[['信号棒开盘','收盘价',h+' 根涨跌 %（按方向）','最大有利价差','最大不利价差'],...f.obs.map(o=>[stamp(rows[o.i][0]),rows[o.i][4],fmt(o.ret,4),px(o.mfe),px(o.mae)])];
    out.innerHTML=cards([['信号数',events.length],['已观察',f.obs.length],['正向占比',percent(f.win)],['均变动 %',signed(f.avg)],['MFE / MAE',fmt(f.mfe)+' / '+fmt(f.mae)]])+
     '<p>按条件首次成立统计，后续不足 '+h+' 根暂不计。按信号收盘价衡量，不扣成本，窗口可重叠。下表为最近 100 条。</p>'+table(exportRows[0],exportRows.slice(1).reverse().slice(0,100))
   }else if(tab===1){
    const f=LabMath.factor(rows,factor,h),valid=factor.filter(Number.isFinite),last=factor.at(-1);
    const decay=[...new Set([1,3,5,10,20,h])].sort((a,b)=>a-b).map(n=>[n,LabMath.factor(rows,factor,n)]);
    exportRows=[['五分组','最小','最大','样本','平均变动 %','上涨占比'],...f.bands.map((b,i)=>[i+1,fmt(b.lo,4),fmt(b.hi,4),b.n,signed(b.ret),percent(b.positive)])];
    out.innerHTML=cards([['最新值',fmt(last,4)],['历史百分位',percent(Number.isFinite(last)?valid.filter(v=>v<=last).length/valid.length:null)],['有效样本',f.n],['时间序列 IC',signed(f.ic)]])+
     '<p>按指标值排序后等数量分组，同值可跨组。IC 为指标值与后续 '+h+' 根收盘收益的 Pearson 相关系数。窗口可重叠。</p>'+table(exportRows[0],exportRows.slice(1))+
     '<h3>相关性随观察周期变化</h3>'+table(decay.map(([n])=>n+' 根'),[decay.map(([,d])=>signed(d.ic))])
   }else if(tab===2){
    out.innerHTML=report(LabMath.backtest(rows,events,opt))
   }else if(tab===3){
    const params={...opt,tune:val('Tune'),min:num('Min'),max:num('Max'),step:num('Step'),train:num('Train'),samples:num('Samples')};
    if(params.min>params.max||(params.max-params.min)/params.step>=100||params.tune==='hold'&&(params.min<1||params.max>250||![params.min,params.max,params.step].every(Number.isInteger))){
     out.textContent='搜索范围须递增且不超过 100 组。持有根数需为 1 至 250 的整数。';return
    }
    const {rank,test,split}=LabMath.optimize(rows,factor,params);
    if(!test){out.textContent='没有参数满足最低训练交易数，请增加历史或调整范围。';return}
    out.innerHTML='<h3>样本外验证　'+stamp(rows[split][0])+' 起 · '+(params.tune==='hold'?'持有根数':'阈值')+' '+rank[0].x+'</h3>'+
     '<p>仅按前 '+params.train+'% 训练段的净价差减平仓回撤选择参数。后段独立空仓开始，沿用已有指标预热，CSV 导出样本外交易。</p>'+
     table(['训练参数','训练交易','训练净差','训练回撤','评分'],rank.slice(0,5).map(r=>[r.x,r.n,signed(r.net),fmt(r.dd),signed(r.score)]))+report(test)
   }else{
    const n=num('N'),matches=LabMath.similar(rows,n,h),path=r=>r.map(b=>b[4]);
    exportRows=[['起始','结束棒','相关系数','后续变动 %'],...matches.map(m=>[stamp(rows[m.i-n+1][0]),stamp(rows[m.i][0]),fmt(m.score,4),signed(m.ret)])];
    out.innerHTML='<p>当前 '+n+' 根收盘路径 · 只在其之前搜索，历史样本及后续 '+h+' 根区间互不重叠。排序不使用后续收益。曲线各自缩放。</p>'+spark(path(rows.slice(-n)))+
     (matches.length?table([...exportRows[0],'匹配走势'],matches.map((m,i)=>[...exportRows[i+1],spark(path(rows.slice(m.i-n+1,m.i+1)),'#eab567',34)])):'无可匹配的历史窗口')
   }
   visibility()
  }
  $('rExport').onclick=()=>{
   const cell=x=>'"'+String(x).replace(/<[^>]*>/g,'').replaceAll('"','""')+'"';
   Lab.download((S.gold.symbol||'XAUUSD')+'-'+tabs[tab]+'.csv','\ufeff'+exportRows.map(r=>r.map(cell).join(',')).join('\r\n'))
  };
  $('rForm').oninput=()=>{exportRows=[];visibility();out.textContent='参数有变化，请重新计算'};
  $('rForm').onsubmit=e=>{e.preventDefault();render()};
  body.querySelector('.rTabs').onclick=e=>{if(e.target.dataset.research!=null){tab=+e.target.dataset.research;render()}};
  render()
 }
 function coach(out,rows){
  const trades=reviewHost()?.paper?.reviewTrades?.()||[];
  const cutoff=S.review&&!S.pan?S.review:(rows.at(-1)?.[0]??0)+S.chartSeconds;
  const closed=trades.filter(r=>r.closed<=cutoff).reverse();
  if(!closed.length){
   out.innerHTML='<h3>复盘教练 · 模拟交易</h3><p>回放中有结清订单后，可在这里查看入场前的价格行为、初始风险、交易结果和训练建议。仅显示本轮在回放或历史视图截止点之前结清的订单。</p>';
   return
  }
  out.innerHTML='<div class="studyRow"><select id="rTicket">'+options(closed.map((t,i)=>[i,'#'+t.id+'　'+stamp(t.opened)+'　'+(t.dir===1?'买':'卖')+'　'+fmt(t.profit)+' USD']))+'</select></div><div id="rReview"></div>';
  function paint(){
   const t=closed[+$('rTicket').value],prior=rows.filter(r=>r[0]+S.chartSeconds<=t.opened).slice(-120);
   const pa=LabMath.action(prior),stage=pa.segments.at(-1);
   const event=pa.events.findLast(e=>e.i>=prior.length-5);
   const initial=t.initialSL?Math.abs(t.entry-t.initialSL):null;
   const risk=initial?t.profit/(t.qty*(initial+(t.slip||0))):null;
   const facts={period:S.chartLabel,direction:t.dir===1?'模拟买入':'模拟卖出',price:t.entry,initialSL:t.initialSL||null,
    duration:Math.max(0,t.closed-t.opened),pnl:+t.profit.toFixed(2),R:risk,stage:stage?.state||'历史不足',
    signal:event?(event.signal>0?'上破':'下破')+' · '+event.state:'最近五根无确认信号',bars:prior.slice(-24).map(r=>r.slice(1,5))};
   const notes=[!prior.length?'入场点早于加载历史，请加载更早 K 线。':'按入场之前的 '+prior.length+' 根收盘 K 线复原。',
    initial?'初始止损距离 '+px(initial):'缺少初始止损，无法计算 R 倍数。',
    stage?.dir&&stage.dir!==t.dir?'入场方向与当时 12 根走势相反，复查依据。':'',
    event&&!event.follow?'当时尚无跟进确认，可在盲盘比较等待确认的结果。':''];
   const panel=$('rReview');
   panel.innerHTML=cards([['入场前阶段',safe(facts.stage)],['突破状态',safe(facts.signal)],['持有分钟',fmt(facts.duration/60,1)],['模拟损益 USD',signed(facts.pnl)],['R 倍数',signed(risk)]])+
    spark(prior.map(r=>r[4]))+'<p>'+notes.filter(Boolean).join(' ')+'</p><p>AI 复盘只发送本笔方向、入场价、初始止损、时长、盈亏和 R、阶段与突破摘要以及入场前最多 24 根 OHLC。不会发送账户、笔记或脚本。</p>'+
    '<button id="rAsk" class="primary">请求一次付费 AI 复盘</button><div id="rAnswer"></div>';
   $('rAsk').onclick=async e=>{
    const button=e.target,answer=$('rAnswer');button.disabled=true;
    try{
     const {config}=await get('ai');if(!config?.configured)throw Error('请先在设置中配置模型 API。');
     if(!answer.isConnected||!$('studyCenter').open||!confirm('确认向 '+config.name+' · '+config.model+'（'+config.base+'）发送以上复盘数据？将调用一次付费模型。'))return;
     answer.textContent='分析中…';
     const result=await aiPost('coach',{facts,provider:config.provider,base:config.base,model:config.model,explain:true});
     answer.textContent=result.explanation
    }catch(err){answer.textContent=err.message}finally{button.disabled=false}
   }
  }
  $('rTicket').onchange=paint;paint()
 }
 return {open}
})();
