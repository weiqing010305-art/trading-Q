'use strict';
const Studies=(()=>{
 const catalog={
  MA:['简单移动平均','趋势','n',20],EMA:['指数移动平均','趋势','n',20],WMA:['加权移动平均','趋势','n',20],
  RMA:['威尔德平滑均线','趋势','n',14],HMA:['赫尔移动平均','趋势','n',20],
  DEMA:['双重指数均线','趋势','n',20],TEMA:['三重指数均线','趋势','n',20],
  ST:['超级趋势 Supertrend','趋势','n mult',10,3],
  BOLL:['布林带 Bollinger','通道','n mult',20,2],DC:['唐奇安 Donchian','通道','n',20],
  KC:['肯特纳 Keltner','通道','n mult',20,1.5],ATRB:['ATR 上下轨','通道','n mult',14,2],
  VWAP:['日内加权均价','量价','weight'],VWMA:['成交量加权均线','量价','n weight',20],
  RVOL:['相对量比','量价','n weight',20],OBV:['能量潮','量价','weight'],CMF:['蔡金资金流','量价','n weight',20],
  MACD:['指数平滑异同','动量','fast slow signal',12,26,9],RSI:['相对强弱','动量','n',14],
  KDJ:['随机指标','动量','n fast signal',9,3,3],SRSI:['随机 RSI · Stoch RSI','动量','n slow fast signal',14,14,3,3],
  CCI:['商品通道','动量','n',20],ROC:['变化率','动量','n',12],ADX:['趋向指数 DMI','动量','n signal',14,14],
  ATR:['平均真实波幅','波动','n smoothing',14],BBW:['布林带宽度 %','波动','n mult',20,2],
  SQZ:['挤压动量 Squeeze','波动','n mult kc',20,2,1.5],CHOP:['震荡指数','波动','n',14],
  ER:['趋势效率','统计','n',20],Z:['标准分 Z-Score','统计','n',20],ATRP:['ATR 百分位','统计','n slow',14,100],
  STD:['标准差','统计','n',20],R2:['回归拟合度 R²','统计','n',20],SLOPE:['线性回归斜率','统计','n',20],
  HV:['历史波动率 · 每根 %','统计','n',20],ENT:['涨平跌信息熵','统计','n',20],
  REGIME:['市场状态面板','统计','']
 };
 const fields={n:'周期',fast:'快线',slow:'慢线',signal:'信号周期',mult:'倍数',kc:'肯特纳倍数'};
 const groupNames=['全部','收藏','最近','趋势','通道','动量','波动','量价','统计'];
 const outputs={MACD:['DIF','DEA','柱'],KDJ:['K','D','J'],SRSI:['K','D'],ADX:['ADX','+DI','−DI'],
  SQZ:['动量','收缩'],REGIME:['ADX','ER','ATR %','Z','R²']};
 const overlays=p=>p.kind==='PINE'?p.main:baseOverlay(p.kind);
 const baseOverlay=k=>['趋势','通道'].includes(catalog[k][1])||k==='VWAP'||k==='VWMA';
 const labels=({kind:k,outputs:names})=>names||outputs[k]||(catalog[k][1]==='通道'?['中轨','上轨','下轨']:[k]);
 const params=k=>catalog[k][2].split(' ').filter(Boolean);
 const names={ST:'Supertrend',ATRP:'ATR %',SRSI:'Stoch RSI',REGIME:'市场状态',SQZ:'Squeeze',DC:'Donchian'};
 const palette=['#448fff','#dd639e','#ad83ea','#17b996','#ef647d','#31b3c9'];
 const key='goldwatch.studies.v1.';
 const load=(k,def)=>{try{return JSON.parse(localStorage.getItem(key+k))??def}catch{return def}};
 function save(k,value){
  try{localStorage.setItem(key+k,JSON.stringify(value))}catch{notify('指标保存失败，请检查本地空间')}
 }
 const enabled=()=>['gold','analysis','pa'].includes(S.page);
 const library=()=>S.studySet;
 const active=()=>enabled()?library()?.items||[]:[];
 const empty=()=>({items:[],rules:[]});
 const number=(v,d=2)=>Number.isFinite(v)?fmt(v,d):'—';
 function title(p){
  if(p.kind==='PINE')return 'π '+p.name;
  const args=params(p.kind).filter(k=>k!=='weight').map(k=>p[k]).join('/');
  return (p.kind!=='PINE'&&params(p.kind).includes('weight')?(p.weight==='real'?'真实量 ':'Tick '):'')+(names[p.kind]||p.kind)+(args?' '+args:'')+(p.minutes?' · '+p.minutes+'m':'')+(p.closed&&!p.minutes?' · 收盘':'')
 }
 function create(kind){
  const c=catalog[kind],p={kind,color:palette[active().length%palette.length],width:1.6,style:'solid',source:['CCI','VWAP'].includes(kind)?'hlc':'4',
   minutes:0,closed:false,weight:'tick',smoothing:'RMA',height:128,div:false,axis:false};
  params(kind).forEach((k,i)=>{if(c[i+3]!=null)p[k]=c[i+3]});
  return {...p,...load('default.'+kind,{}),kind,id:crypto.randomUUID()}
 }
 let mode='library',filter='全部',query='',editing=null,editingRule=null;
 let cache=null,mountKey='',maxId='',dialogEl,stack,overlay,toast;
 const freshRules=new Map();
 let lastReview=0,lastPeriod='';
 function resetAlerts(){
  const review=S.review||0;
  if(!!review!==!!lastReview||review<lastReview||lastPeriod!==S.chartLabel){
   freshRules.clear();
   if(toast)toast.hidden=true;
   if(!!review!==!!lastReview||review<lastReview)
    S.studyLog=(S.studyLog||[]).filter(e=>!e.replay||review&&lastReview&&e.time<=review)
  }
  lastReview=review;lastPeriod=S.chartLabel
 }
 function valid(set){
  return Array.isArray(set?.items)&&Array.isArray(set.rules)&&set.items.every(p=>p&&(Object.hasOwn(catalog,p.kind)||p.kind==='PINE'&&typeof p.code==='string'&&Array.isArray(p.outputs))&&/^[a-z0-9-]+$/i.test(p.id))
 }
 function init(){
  if(stack)return;
  stack=$('studyStack');overlay=$('studyLegend');dialogEl=$('studyCenter');toast=$('studyToast');
  dialogEl.onkeydown=e=>{e.stopPropagation();if(e.key==='Escape'&&(editing||editingRule)){e.preventDefault();back()}};
  dialogEl.onclick=actions;
  dialogEl.oninput=e=>{
   if(e.target.id==='studyQuery'){query=e.target.value;renderList()}
  };
  dialogEl.onchange=e=>{
   if(e.target.matches('.ruleRight'))e.target.nextElementSibling.disabled=e.target.nextElementSibling.hidden=e.target.value!=='number';
   if(e.target.id==='studyWeight')$('weightNote').textContent=weightNote(e.target.value)
  };
  stack.onclick=overlay.onclick=actions;
  stack.onpointerdown=startResize;
  stack.ondblclick=e=>{if(e.target.tagName==='CANVAS')maximize(e.target.closest('[data-item]').dataset.item)};
  stack.addEventListener('wheel',wheel,{passive:false});
  stack.onpointermove=e=>{
   if(e.target.tagName!=='CANVAS'||S.studyDrag)return;
   const rect=e.target.getBoundingClientRect();
   S.studyMouse={x:e.clientX-rect.left,y:e.clientY-rect.top,id:e.target.id};
   if(!S.raf)S.raf=requestAnimationFrame(drawPointer)
  };
  stack.onpointerleave=()=>{S.studyMouse=null;if(pane)parent.linkChartTime(window,null);draw()};
  new ResizeObserver(()=>{if(stack.clientHeight)draw()}).observe(stack);
  toast.onclick=()=>{toast.hidden=true;open('alerts')};
 }
 function controls(){
  init();
  if(!enabled()){stack.hidden=overlay.hidden=true;mountKey='';return}
  if(S.studyPage!==S.page||!valid(S.studySet)){
   const value=load('layout.'+S.page,empty());
   S.studySet=valid(value)?value:empty();S.studyPage=S.page;cache=null;freshRules.clear()
  }
  const btn=document.createElement('button');
  btn.id='studies';btn.title='指标中心 · 指标库、参数、模板与组合预警';
  btn.textContent='ƒx 指标'+(active().length?' '+active().length:'');
  btn.onclick=()=>open('library');
  $('tools').querySelector('[data-c="pen"]').after(btn);
  if(S.page==='gold'){
   const period=document.createElement('button');period.id='studyPeriod';
   period.textContent=S.customMinutes?S.customMinutes+'分 ▾':'周期＋';
   period.setAttribute('aria-pressed',String(!!S.customMinutes));
   period.onclick=()=>open('period');$('tools').querySelector('.timeframes').append(period);
   if(S.customMinutes)$('tools').querySelector('[data-c="'+S.tf+'"]')?.classList.remove('on')
  }
  Lab.controls(btn);mount()
 }
 function persist(){
  save('layout.'+S.page,library());cache=null;mountKey='';freshRules.clear();
  S.studyMouse=null;
  if($('studies'))$('studies').textContent='ƒx 指标'+(active().length?' '+active().length:'');
  mount();$('work').applyLayout?.();draw()
 }
 const action=(act,caption,tip='',cls='')=>'<button type="button" class="'+cls+'" data-do="'+act+'" title="'+safe(tip||caption)+'">'+caption+'</button>';
 const options=(pairs,v)=>pairs.map(([id,name])=>'<option value="'+safe(String(id))+'" '+(String(v)===String(id)?'selected':'')+'>'+safe(name)+'</option>').join('');
 const color=p=>/^#[0-9a-f]{6}$/i.test(p.color)?p.color:palette[0];
 function custom(rows){
  S.chartSeconds=structureSeconds[S.tf];S.chartLabel=S.tf;
  S.studyForming=!!(S.review?S.forming:S.instrument?S.liveBar&&!S.barReplay:S.gold.rows?.length);
  if(S.page!=='gold'||!S.customMinutes){resetAlerts();return rows}
  const size=S.chartSeconds=S.customMinutes*60;
  S.chartLabel=S.customMinutes+'m';resetAlerts();
  if(!rows.length)return rows;
  const out=StudyMath.aggregate(rows,size,S.offset||0);
  const end=rows.at(-1)[0]+(S.studyForming?0:structureSeconds[S.tf]);
  S.studyForming=out.at(-1)[0]+size>end;
  return out
 }
 function period(minutes){
  if(!Number.isInteger(minutes)||minutes<1||minutes>1440)return;
  const base=['D1','H4','H1','M15','M5','M1'].find(tf=>supportedPeriod(S.instrument,tf)&&minutes*60%structureSeconds[tf]===0);
  S.customMinutes=structureSeconds[base]===minutes*60?0:minutes;
  dialogEl.close();switchPeriod(base)
 }
 function open(tab){
  mode=tab;editing=editingRule=null;query='';filter='全部';
  if(S.review)reviewHost()?.pause();
  paintDialog();if(!dialogEl.open)dialogEl.showModal();
  $('studyQuery')?.focus()
 }
 function back(){editing=editingRule=null;paintDialog()}
 function paintDialog(){
  dialogEl.classList.toggle('labWide',mode==='research'||mode==='pine');
  const tabs=[['library','指标库'],['current','图上指标 '+active().length],['templates','模板'],['alerts','组合预警']];
  tabs.push(['context','多周期与 PA'],['pine','Pine 编辑器'],['research','研究中心']);
  if(S.page==='gold')tabs.push(['period','自定义周期']);
  dialogEl.innerHTML='<header><strong>指标中心</strong><span>'+safe(S.gold.symbol||'XAUUSD')+'　·　'+(S.chartLabel||S.tf)+'</span>'+action('close','×','关闭')+'</header>'+
   '<nav>'+tabs.map(([id,label])=>action('tab-'+id,label,'',mode===id?'selected':'')).join('')+'</nav><div id="studyBody"></div><div id="studyMessage" role="status"></div>';
  const body=$('studyBody');
  if(mode==='context')return Lab.settings(body);
  if(mode==='research')return Research.open(body);
  if(mode==='pine')return PineHost.editor(editing);
  if(editing){settings(body);return}
  if(editingRule){ruleForm(body);return}
  if(mode==='library'){
   body.innerHTML='<input type="search" id="studyQuery" placeholder="搜索名称或缩写，如 均线、RSI、布林带" autocomplete="off">'+
    '<div class="catalogGrid"><aside>'+groupNames.map(k=>action('filter-'+k,k,'',filter===k?'selected':'')).join('')+'</aside><div id="studyList"></div></div>';
   $('studyQuery').value=query;renderList()
  }else if(mode==='current'){
   body.innerHTML=active().map((p,i)=>'<div class="studyRow" data-item="'+p.id+'"><i style="background:'+color(p)+'"></i><b>'+safe(title(p))+'</b><small>'+where(p)+'</small>'+
     action('hide',p.hidden?'显示':'隐藏')+action('edit','设置')+action('copy','复制')+action('up','↑','上移')+action('down','↓','下移')+action('remove','×','删除')+'</div>').join('')||
     '<p>还没有添加指标。在指标库中点击「添加」，可重复添加不同参数。</p>'
  }else if(mode==='period'){
   body.innerHTML='<h3>自定义 K 线周期</h3><div class="quickPeriods">'+[2,3,10,30,120,360,720].map(m=>action('period-'+m,m<60?m+' 分钟':m/60+' 小时')).join('')+'</div>'+
    '<div class="studyRow"><input id="periodInput" type="number" min="1" max="1440" step="1" value="'+(S.customMinutes||10)+'"> 分钟 '+action('applyPeriod','切换周期','','primary')+'</div>'+
    '<p>使用已加载的基础 K 线按券商时间聚合，可输入 1 至 1440 分钟。首尾或缺口附近可能不完整。选择工具栏原生周期可退出自定义模式。</p>'
  }else if(mode==='templates')templates(body);
  else alerts(body)
 }
 const where=p=>overlays(p)?'主图':'副图';
 function renderList(){
  const favorites=load('favorites',[]),recent=load('recent',[]);
  const keys=filter==='最近'?recent:Object.keys(catalog);
  $('studyList').innerHTML=keys.filter(k=>{
   const [name,group]=catalog[k];
   return (filter==='全部'||filter==='最近'||group===filter||filter==='收藏'&&favorites.includes(k))&&
    (name+k+group+(names[k]||'')+(k.endsWith('MA')?'均线':'')).toLowerCase().includes(query.toLowerCase().trim())
  }).map(k=>{
   const count=active().filter(p=>p.kind===k).length;
   return '<div class="studyRow" data-kind="'+k+'">'+action('star',favorites.includes(k)?'★':'☆','收藏或取消收藏','star')+
    '<strong>'+k+'</strong><b>'+catalog[k][0]+'</b><small>'+where({kind:k})+(count?' · '+count:'')+'</small>'+action('add','＋ 添加')+'</div>'
  }).join('')||'<p>没有匹配的指标</p>'
 }
 const weightNote=v=>v==='real'?'缺少真实量时留空，不回退到报价次数。':'使用报价次数计算，不代表实际成交量。';
 function settings(body){
  const p=editing,k=p.kind;
  const select=(id,name,pairs)=>'<label>'+name+'<select name="'+id+'" id="study'+id[0].toUpperCase()+id.slice(1)+'">'+options(pairs,p[id])+'</select></label>';
  const check=(id,label)=>'<label class="studyCheck"><input type="checkbox" name="'+id+'" '+(p[id]?'checked':'')+'> '+label+'</label>';
  const sizes={KDJ:{fast:'K 平滑',signal:'D 平滑'},ADX:{n:'DI 周期',signal:'ADX 平滑'},SRSI:{n:'RSI 周期',slow:'随机周期',fast:'K 平滑',signal:'D 平滑'},ATRP:{slow:'排名窗口'}};
  body.innerHTML='<h3>'+k+'　'+catalog[k][0]+'</h3><form id="studyForm"><div class="studyFields">'+
   params(k).map(f=>{
    if(f==='weight')return select(f,'权重',[['tick','Tick 报价次数'],['real','真实成交量']]);
    if(f==='smoothing')return select(f,'平滑方式',['SMA','EMA','RMA','WMA'].map(x=>[x,x]));
    const multiple=['mult','kc'].includes(f);
    return '<label>'+(sizes[k]?.[f]||fields[f])+'<input name="'+f+'" type="number" required min="'+(multiple?'.01':2)+'" max="'+(multiple?50:500)+'" step="'+(multiple?'.01':1)+'" value="'+p[f]+'"></label>'
   }).join('')+
   (!['ST','DC','KDJ','ADX','ATR','CHOP','ATRP','REGIME','CMF','RVOL'].includes(k)?select('source','价格源',[['4','收盘'],['1','开盘'],['2','最高'],['3','最低'],['hl','HL2'],['hlc','HLC3']]):'')+
   '<label>计算周期（分钟）<input type="number" name="minutes" required min="0" max="10080" value="'+p.minutes+'"></label>'+
   (k==='REGIME'?'':'<label>主线颜色<input type="color" name="color" value="'+color(p)+'"></label><label>线宽<input name="width" type="number" min=".5" max="5" step=".1" value="'+p.width+'" required></label>'+
    select('style','线型',[['solid','实线'],['dash','虚线'],['dot','点线']]))+
   select('preview','高周期显示',[['confirmed','已确认'],['live','当前形成'],['both','确认 ＋ 形成']])+check('closed','同周期仅收盘值')+(overlays(p)?check('axis','价格轴标签'):'')+
   (['RSI','MACD','KDJ','CCI','SRSI'].includes(k)?check('div','标记顶底背离'):'')+
   '</div><p>周期 0 跟随图表。高周期须是图表周期的整数倍，使用已加载 K 线，形成值只预览末端，会随报价变化。预警、研究与背离仅用确认值。</p>'+
   (params(k).includes('weight')?'<p id="weightNote">'+weightNote(p.weight)+'</p>':'')+
   (k==='VWAP'?'<p>按北京时间 00:00 重置，首日从已加载的第一根开始。缺量后当日曲线中断。</p>':'')+
   (k==='RVOL'?'<p>当前量除以前 N 根的平均量，1 表示与均值持平。</p>':'')+
   (k==='OBV'?'<p>从已加载的首根开始累加，缺量后从零重新起算。</p>':'')+
   (k==='REGIME'?'<p>展示 ADX14、ER20、ATR14 在近 100 根中的百分位、Z20 和回归 R²20。</p>':'')+
   '<footer>'+action('back','取消')+check('remember','设为该指标默认参数')+'<button class="primary" type="submit">应用设置</button></footer></form>';
  $('studyForm').onsubmit=e=>{
   e.preventDefault();
   const obj={...p};
   for(const el of e.target.elements)if(el.name)obj[el.name]=el.type==='checkbox'?el.checked:el.type==='number'?+el.value:el.value;
   if(k==='MACD'&&obj.fast>=obj.slow)return message('快线周期须小于慢线周期');
   if(obj.minutes*60%S.chartSeconds)return message('请输入当前图表周期的整数倍');
   if(obj.remember){
    const {id,height,hidden,collapsed,zoom,remember,...defaults}=obj;
    save('default.'+k,defaults)
   }
   delete obj.remember;
   const index=active().findIndex(v=>v.id===obj.id);
   if(index<0)library().items.push(obj);else library().items[index]=obj;
   persist();dialogEl.close()
  }
 }
 function message(value){$('studyMessage').textContent=value}

 const presets=[
  ['日内趋势',['EMA','EMA','ADX','ATR']],
  ['动量观察',['BOLL','MACD','RSI']],
  ['波动收缩',['KC','BOLL','SQZ','ATRP']],
  ['量化状态',['ST','REGIME','Z','CHOP']],
  ['量价观察',['VWAP','VWMA','RVOL','CMF']]
 ];
 function templates(body){
  const row=(name,list,id,del)=>'<div class="studyRow"><b>'+safe(name)+'</b><small>'+safe(list)+'</small>'+action('load-'+id,'应用')+(del?action('del-'+id,'删除'):'')+'</div>';
  body.innerHTML='<div class="studyRow"><input placeholder="模板名称" id="templateName" maxlength="36">'+action('saveTemplate','保存当前组合','','primary')+'</div>'+
   '<p>应用会替换本窗口的指标和条件，不改变原有 EMA20、基础副图及画线。</p>'+
   load('templates',[]).map((v,i)=>row(v.name,v.set.items.map(p=>p.kind).join(' · '),i,true)).join('')+
   '<h3>内置组合</h3>'+presets.map(([name,list],i)=>row(name,list.join(' · '),'p'+i,false)).join('')
 }
 function alerts(body){
  const rules=library().rules;
  body.innerHTML='<div class="studyRow"><b>收盘条件</b>'+action('newRule','＋ 新建预警','','primary')+'</div>'+
   '<p>按当前图表已收盘的 K 线判断。条件由不满足转为满足时提醒一次。仅在此窗口加载行情时运行，回放提示与实时分开。</p>'+
   rules.map((r,i)=>'<div class="studyRow"><b>'+safe(r.name)+'</b><small>'+r.conditions.length+' 项 · '+(r.any?'任一':'全部')+'</small>'+
    action('toggleRule-'+i,r.off?'开启':'暂停')+action('editRule-'+i,'编辑')+action('dropRule-'+i,'删除')+'</div>').join('')+
   '<h3>本窗口触发记录</h3>'+((S.studyLog||[]).filter(l=>l.replay===!!S.review&&(!l.replay||l.time<=S.review)).map(l=>
   '<div class="studyRow"><b>'+safe(l.name)+'</b><small>'+dt(l.time).slice(0,19)+'</small></div>').join('')||'<p>暂无记录</p>')
 }
 function ruleForm(body){
  const r=editingRule;
  body.innerHTML='<form id="studyRule"><div class="studyRow"><input name="ruleName" required maxlength="36" placeholder="预警名称" value="'+safe(r.name)+'">'+
   '<select id="logic">'+options([['all','全部满足 AND'],['any','任一满足 OR']],r.any?'any':'all')+'</select></div>'+
   '<div id="ruleRows"></div>'+action('addCond','＋ 条件')+'<p>先在指标库添加所需指标。隐藏的指标仍参与计算。高周期使用最近已收盘值。</p>'+
   '<footer>'+action('back','取消')+'<button class="primary">保存预警</button></footer></form>';
  r.conditions.forEach(condRow);
  $('studyRule').onsubmit=e=>{
   e.preventDefault();
   const conditions=Array.from($('ruleRows').children,row=>{
    const [left,op,right,value]=Array.from(row.querySelectorAll('select,input'),el=>el.value);
    return {left,op,right,value:+value}
   });
   if(!conditions.length)return message('请至少设置一个条件');
   const item={name:e.target.elements.ruleName.value.trim(),any:$('logic').value==='any',id:r.id,conditions};
   if(!item.name)return message('请输入预警名称');
   const rules=library().rules,i=rules.findIndex(t=>t.id===item.id);
   if(i>=0)rules[i]=item;else rules.push(item);
   persist();back()
  }
 }
 function condRow(c={}){
  const pairs=[['close','收盘价'],...active().flatMap((p,i)=>labels(p).map((l,j)=>[p.id+'_'+j,(i+1)+' · '+title(p)+(l===p.kind?'':' '+l)]))];
  const row=document.createElement('div');row.className='ruleLine';
  row.innerHTML='<select aria-label="左值">'+options(pairs,c.left)+'</select><select aria-label="比较">'+
   options([['gt','大于'],['lt','小于'],['up','上穿'],['down','下穿']],c.op)+'</select><select class="ruleRight" aria-label="右值">'+
   options([['number','固定数值'],...pairs],c.right)+'</select><input aria-label="阈值" type="number" step="any" required value="'+(c.value??0)+'" '+(c.right&&c.right!=='number'?'hidden disabled':'')+'>'+action('removeCond','×','删除条件');
  $('ruleRows').append(row)
 }
 function actions(e){
  const el=e.target.closest('[data-do]');
  if(!el)return;
  e.stopPropagation();
  const [act,arg]=el.dataset.do.split('-'),items=active(),id=el.closest('[data-item]')?.dataset.item;
  const idx=items.findIndex(t=>t.id===id),p=items[idx],kind=el.closest('[data-kind]')?.dataset.kind;
  const rules=library().rules;
  if(act==='close'){dialogEl.close();return}
  if(act==='tab'){open(arg);return}
  if(act==='back'){back();return}
  if(act==='filter'){filter=arg;paintDialog();return}
  if(act==='star'){
   const fav=load('favorites',[]);
   save('favorites',fav.includes(kind)?fav.filter(k=>k!==kind):[kind,...fav]);
   const top=$('studyList').scrollTop;renderList();$('studyList').scrollTop=top;return
  }
  if(act==='add'){
   items.push(create(kind));save('recent',[kind,...load('recent',[]).filter(k=>k!==kind)].slice(0,12));
   persist();const top=$('studyList').scrollTop;renderList();$('studyList').scrollTop=top;
   dialogEl.querySelector('[data-do=tab-current]').textContent='图上指标 '+items.length;
   message('已添加 '+title(items.at(-1))+'　·　可在「图上指标」调整参数');return
  }
  if(act==='period'){period(+arg);return}
  if(act==='applyPeriod'){
   if($('periodInput').reportValidity())period(+$('periodInput').value);return
  }
  if(act==='saveTemplate'){
   const name=$('templateName').value.trim(),all=load('templates',[]);
   if(!name)return message('请填写名称');
   if(all.some(v=>v.name===name)&&!confirm('覆盖同名模板？'))return;
   save('templates',[{name,set:library()},...all.filter(v=>v.name!==name)]);paintDialog();return
  }
  if(act==='del'){
   const all=load('templates',[]);all.splice(+arg,1);save('templates',all);paintDialog();return
  }
  if(act==='load'){
   if(arg.startsWith('p')){
    const values=presets[+arg.slice(1)][1].map((k,i)=>({...create(k),color:palette[i]}));
    if(arg==='p0'){values[0].n=10;values[1].n=50}
    S.studySet={items:values,rules:[]}
   }else S.studySet=load('templates',[])[+arg].set;
   persist();dialogEl.close();return
  }
  if(act==='newRule'||act==='editRule'){
   editingRule=arg?rules[+arg]:{id:crypto.randomUUID(),name:'',conditions:[{}]};
   paintDialog();return
  }
  if(act==='addCond'){condRow();return}
  if(act==='removeCond'){el.parentNode.remove();return}
  if(act==='toggleRule'||act==='dropRule'){
   if(act==='toggleRule')rules[+arg].off=!rules[+arg].off;else rules.splice(+arg,1);
   persist();paintDialog();return
  }
  if(!p)return;
  if(act==='edit'){
   editing=p;mode=p.kind==='PINE'?'pine':'current';paintDialog();if(!dialogEl.open)dialogEl.showModal();return
  }
  if(act==='max'){maximize(id);return}
  if(act==='remove'){
   const depends=r=>r.conditions.some(c=>[c.left,c.right].some(v=>v.startsWith(p.id+'_')));
   if(rules.some(depends)&&!confirm('同时删除引用该指标的预警？'))return;
   library().rules=rules.filter(r=>!depends(r));items.splice(idx,1)
  }
  if(act==='hide')p.hidden=!p.hidden;
  if(act==='fold')p.collapsed=!p.collapsed;
  if(act==='copy')items.splice(idx+1,0,{...p,id:crypto.randomUUID(),color:palette[items.length%palette.length]});
  if(act==='up'&&idx>0)items.splice(idx-1,0,...items.splice(idx,1));
  if(act==='down'&&idx<items.length-1)items.splice(idx+1,0,...items.splice(idx,1));
  persist();if(dialogEl.open)paintDialog()
 }
 function maximize(id){
  maxId=maxId===id?'':id;mountKey='';mount();$('work').applyLayout?.();draw()
 }
 function mount(){
  const items=active().filter(p=>!p.hidden);
  const lower=items.filter(p=>!overlays(p));
  if(!lower.some(p=>p.id===maxId))maxId='';
  const signature=JSON.stringify([items,maxId,S.page]);
  if(signature===mountKey)return;
  mountKey=signature;
  const tools=p=>action('edit','⚙','参数与样式')+action('hide','◉','隐藏')+action('remove','×','移除');
  overlay.innerHTML=items.filter(p=>overlays(p)).map(p=>
   '<div data-item="'+p.id+'"><button data-do="edit" title="设置" style="color:'+color(p)+'">'+safe(title(p))+'</button><span></span>'+tools(p)+'</div>').join('');
  overlay.hidden=!overlay.childElementCount;
  stack.classList.toggle('studyMax',!!maxId);
  stack.innerHTML=lower.filter(p=>!maxId||p.id===maxId).map(p=>
   '<section data-item="'+p.id+'" class="'+(p.collapsed&&!maxId?'folded':'')+'" style="height:'+p.height+'px">'+
   '<canvas id="plot-'+p.id+'"></canvas><div class="studyGrip" title="拖动调整高度"></div><div class="studyHead">'+
   '<button data-do="edit">'+safe(title(p))+'</button><span></span><div>'+action('up','↑','上移')+action('down','↓','下移')+
   action('fold',p.collapsed?'＋':'−','折叠或展开')+action('max',maxId?'↙':'↗','放大或还原')+tools(p)+'</div></div></section>').join('');
  stack.hidden=!lower.length
 }
 function legendHeight(bottom){
  if(!overlay||overlay.hidden)return 0;
  const limit=Math.floor(bottom*.2)+'px';
  if(overlay.style.maxHeight!==limit)overlay.style.maxHeight=limit;
  return overlay.offsetHeight
 }
 function height(){
  if(!stack||stack.hidden||maxId)return '';
  const want=[...stack.children].reduce((n,el)=>n+(el.classList.contains('folded')?28:parseFloat(el.style.height)),0);
  return ' min('+want+'px, '+((S.lowerPA||document.body.classList.contains('paView')?36:53)-($('labBand').hidden?0:13))+'%)'
 }
 function startResize(e){
  if(e.button!==0)return;
  if(e.target.matches('canvas')&&S.axis&&e.offsetX<S.axis.right){
   const canvas=e.target,x=e.clientX,initial=S.pan,dx=S.axis.dx;
   S.studyDrag=true;canvas.setPointerCapture(e.pointerId);
   canvas.onpointermove=ev=>{
    const max=Math.max(0,S.rows.length-S.visibleCount);
    S.pan=clamp(initial+Math.round((ev.clientX-x)/dx),0,max);
    if(ev.clientX>x&&max-S.pan<200)earlierBars();
    S.studyMouse=null;
    if(!S.raf)S.raf=requestAnimationFrame(drawPointer)
   };
   canvas.onlostpointercapture=()=>{S.studyDrag=false;canvas.onpointermove=null};
   return
  }
  if(!e.target.matches('.studyGrip')||maxId)return;
  const el=e.target.parentElement,p=active().find(p=>p.id===el.dataset.item);
  const h=p.height,y=e.clientY;
  S.studyDrag=true;
  const grip=e.target;grip.setPointerCapture(e.pointerId);
  grip.onpointermove=ev=>{
   p.height=clamp(h+y-ev.clientY,85,460);el.style.height=p.height+'px';$('work').applyLayout?.();draw()
  };
  grip.onlostpointercapture=()=>{S.studyDrag=false;grip.onpointermove=null;save('layout.'+S.page,library())}
 }
 function wheel(e){
  if(!S.axis||!e.target.matches('canvas'))return;
  if(e.offsetX>S.axis.right){
   e.preventDefault();
   const p=active().find(t=>t.id===e.target.parentElement.dataset.item);
   p.zoom=clamp((p.zoom||1)*(e.deltaY<0?1.12:.89),.25,5);
   save('layout.'+S.page,library());draw()
  }else if(e.shiftKey||stack.scrollHeight<=stack.clientHeight){
   e.preventDefault();zoomCandles(e.offsetX,e.deltaY>0?1.18:.84);drawPointer()
  }
 }

 const dependsOn=(rule,id)=>rule.conditions.some(c=>[c.left,c.right].some(x=>x.startsWith(id+'_')));
 function waitForAlerts(){
  if(!enabled()||!library()?.rules?.length)return;
  const tasks=compute().filter(d=>d.ready&&library().rules.some(r=>!r.off&&dependsOn(r,d.p.id)));
  if(tasks.length)return Promise.all(tasks.map(d=>d.ready))
 }
 function evaluateAlerts(data,closed){
  if(!library().rules.length||!closed||S.barReplay||(!S.review&&!(S.instrument?S.online:onlineGold())))return;
  const values={close:S.rows.map(r=>r[4])};
  for(const {p,lines} of data)lines.forEach((a,j)=>values[p.id+'_'+j]=a);
  const end=closed-1,stamp=S.rows[end][0],replay=!!S.review;
  for(const rule of library().rules){
   if(rule.off)continue;
   const key=rule.id+'-'+S.chartSeconds+'-'+replay;
   const last=freshRules.get(key);
   if(data.some(d=>d.p.kind==='PINE'&&(d.pending||d.error)&&dependsOn(rule,d.p.id))){
    if(last==null)freshRules.set(key,stamp);
    continue
   }
   freshRules.set(key,stamp);
   if(last==null||stamp<=last)continue;
   let start=end;
   while(start>0&&S.rows[start-1][0]>last)start--;
   for(let i=start;i<=end;i++){
    if(!StudyMath.matches(rule,values,i)||StudyMath.matches(rule,values,i-1))continue;
    const time=S.rows[i][0]+S.chartSeconds;
    S.studyLog??=[];S.studyLog.unshift({name:rule.name,time,replay});S.studyLog.length=Math.min(100,S.studyLog.length);
    toast.hidden=false;toast.textContent=(replay?'回放':'实时')+' · '+tm(time)+'　'+rule.name+'　查看记录';
    clearTimeout(toast.timer);toast.timer=setTimeout(()=>toast.hidden=true,8000)
   }
  }
 }
 function compute(){
  if(!enabled()||!S.rows.length||(!active().length&&!library()?.rules?.length))return [];
  if(cache?.rows===S.rows)return cache.data;
  const closed=S.rows.length-(S.studyForming?1:0);
  const data=active().map(p=>{
   if(p.kind==='PINE')return {p,div:[],...PineHost.project(p,closed)};
   const result=StudyMath.project(S.rows,p,S.chartSeconds,S.offset||0,S.studyForming);
   const div=p.div&&result.lines.length?StudyMath.divergences(S.rows,result.lines[0],closed):[];
   return {p,div,...result}
  });
  evaluateAlerts(data,closed);
  cache={rows:S.rows,data};return data
 }
 const lineColor=(p,i,light)=>i===0?color(p):i===1?(light?'#cb7100':'#f3b552'):(light?'#994bc2':'#b290fa');
 function curve(ctx,axis,y,values,p,j){
  const {c}=ctx;
  c.save();c.strokeStyle=lineColor(p,j,ctx.light);c.lineWidth=p.width;
  c.setLineDash(p.style==='dash'?[6,3]:p.style==='dot'?[2,3]:[]);
  c.beginPath();
  let last=null;
  for(let i=axis.start;i<axis.end;i++){
   const v=values[i];
   if(!Number.isFinite(v)){last=null;continue}
   const x=axis.x(i-axis.start);
   const newDay=p.kind==='VWAP'&&i>0&&StudyMath.day(S.rows[i])!==StudyMath.day(S.rows[i-1]);
   if(last===null||newDay)c.moveTo(x,y(v));
   else{
    if(p.minutes)c.lineTo(x,y(last));
    c.lineTo(x,y(v))
   }
   last=v
  }
  c.stroke();c.restore()
 }
 function plotCurve(ctx,axis,y,a,{p,preview},j){
  const live=preview?.[j],end=S.rows.length-1;
  curve(ctx,axis,y,live&&p.preview==='live'?live:a,p,j);
  if(live&&axis.end===end+1&&Number.isFinite(live[end])){
   const v=live[end],x=axis.x(axis.count-1),col=lineColor(p,j,ctx.light);
   if(p.preview==='both'&&Number.isFinite(a[end-1]))ctx.line(axis.x(axis.count-2),y(a[end-1]),x,y(v),col,1,[3,2]);
   ctx.box(x-2,y(v)-2,5,5,col)
  }
 }
 function legend(el,{p,lines,preview,error},index){
  const previous=p.kind==='PINE'&&index===S.rows.length-1&&S.studyForming;
  if(previous)index--;
  const live=preview&&index===S.rows.length-1;
  if(live&&p.preview==='live')lines=preview;
  const span=el.querySelector('span');
  const value=(previous?'已确认 ':'')+(live&&p.preview==='live'?'形成 ':'')+(error||(p.closed&&S.studyForming&&index===S.rows.length-1&&!lines.some(a=>Number.isFinite(a[index]))?'待收盘':!lines.some(a=>Number.isFinite(a[index]))?(p.kind!=='PINE'&&params(p.kind).includes('weight')?'权重数据不足':'等待数据'):
   lines.map((a,i)=>(lines.length===1?'':labels(p)[i]+' ')+(p.kind==='SQZ'&&i===1?(a[index]?'是':'否'):number(a[index],p.kind==='ER'||p.kind==='R2'?3:2))).join('　')))+(live&&p.preview==='both'?'　形成 '+preview.map(a=>number(a[index])).join(' / '):'');
  if(span.textContent!==value){span.textContent=value;span.title=value}
 }
 function main(ctx,axis,y){
  if(!enabled()||(!active().length&&!library()?.rules?.length))return;
  const index=axis.start+(axis.hover??axis.count-1);
  overlay.classList.toggle('paperLight',ctx.light);
  const seen=[];
  for(const data of compute()){
   const {p,lines}=data;
   if(p.hidden||!overlays(p))continue;
   const el=overlay.querySelector('[data-item="'+p.id+'"]');
   if(!el)continue;
   legend(el,data,index);
   ctx.c.save();ctx.c.beginPath();ctx.c.rect(0,axis.top,axis.right,axis.bottom-axis.top);ctx.c.clip();
   lines.forEach((a,j)=>plotCurve(ctx,axis,y,a,data,j));ctx.c.restore();
   const v=lines[0]?.[axis.end-1];
   if(p.axis&&Number.isFinite(v)){
    const py=y(v);
    if(py>axis.top+9&&py<axis.bottom-9&&Math.abs(py-y(S.rows[axis.end-1][4]))>21&&!seen.some(t=>Math.abs(py-t)<18)){
     seen.push(py);ctx.box(axis.right,py-9,74,18,color(p));ctx.text(px(v),ctx.W-6,py,'white','right',11)
    }
   }
  }
 }
 function regime(ctx,lines,index){
  const {W,H,box,text,light}=ctx;
  const vals=lines.map(a=>a[index]),names=['ADX 14','效率 ER','ATR 百分位','Z-Score','R² 20'];
  const col=W/5,ink=light?'#283751':'#dbe7f5';
  vals.forEach((v,i)=>{
   const x=col*i+10,w=col-20;
   text(names[i],x,40,INK,'left',11);
   text(number(v,i===1||i===4?3:2)+(i===2?'%':''),x,(H+40)/2,ink,'left',Math.min(17,col/5));
   box(x,H-12,w,4,light?'#d7e1eb':'#2c3a4c');
   if(Number.isFinite(v))box(x,H-12,w*clamp(Math.abs(v)/[100,1,100,3,1][i],0,1),4,i===3&&v<0?'#ed6676':'#269fcd')
  })
 }
 function panels(axis){
  if(!stack||stack.hidden)return;
  const data=axis?compute():[];
  for(const el of stack.children){
   const ctx=surface(el.querySelector('canvas').id);
   if(!ctx)continue;
   const model=data.find(item=>item.p.id===el.dataset.item);
   if(!model){el.querySelector('span').textContent='';continue}
   const {p,lines,div}=model,{W,H,box,line,text,light}=ctx;
   el.classList.toggle('paperLight',light);
   const idx=axis.start+(axis.hover??axis.count-1);
   legend(el,model,idx);
   if(!lines.length||H<40)continue;
   if(p.kind==='REGIME'){regime(ctx,lines,idx);continue}
   const hist=p.kind==='MACD'?2:p.kind==='SQZ'?0:-1;
   const guides=({RSI:[30,50,70],KDJ:[20,50,80],SRSI:[20,50,80],ADX:[20,40],CCI:[-100,0,100],
    RVOL:[1,2],CMF:[-.2,0,.2],CHOP:[38.2,61.8],Z:[-2,0,2],ER:[0,.5,1],R2:[0,.5,1]})[p.kind]||[0];
   const display=model.preview&&p.preview==='live'?model.preview:lines;
   const plots=p.kind==='SQZ'?[display[0]]:display;
   const vals=plots.concat(model.preview||[]).flatMap(a=>a.slice(axis.start,axis.end)).filter(Number.isFinite);
   if(!vals.length){text(p.kind!=='PINE'&&params(p.kind).includes('weight')?'当前区间缺少有效权重或 K 线不足':'已加载的 K 线不足',16,H/2,INK);continue}
   const zero=hist>=0||['ROC','SLOPE','Z','CCI','CMF','RVOL'].includes(p.kind);
   const range=['RSI','SRSI','KDJ','ATRP','CHOP'].includes(p.kind)?[0,100]:['R2','ER'].includes(p.kind)?[0,1]:zero?[0]:[];
   let lo=Math.min(...vals,...range),hi=Math.max(...vals,...range);
   const mid=(lo+hi)/2,gap=((hi-lo)||1)*.56/(p.zoom||1);
   lo=mid-gap;hi=mid+gap;
   const top=28,bot=H-9,y=v=>bot-(v-lo)/(hi-lo)*(bot-top);
   const marks=guides.filter(v=>v>=lo&&v<=hi);
   if(marks.length<2)for(const val of [hi,lo])if(marks.every(v=>Math.abs(y(v)-y(val))>14))marks.push(val);
   for(const v of marks){
    line(0,y(v),axis.right,y(v),v===0?'#637187':GRID,.8,v===0?[]:[4,4]);
    text(number(v,Math.abs(v)<1?3:2),W-6,y(v),INK,'right',10)
   }
   line(axis.right,top,axis.right,H,GRID);
   ctx.c.save();ctx.c.beginPath();ctx.c.rect(0,top,axis.right,bot-top);ctx.c.clip();
   axis.ticks.forEach(t=>line(t.xx,top,t.xx,bot,GRID,.6));
   if(hist>=0){
    const w=Math.max(1,axis.dx*.72);
    for(let i=axis.start;i<axis.end;i++){
     const v=display[hist][i],x=axis.x(i-axis.start);
     if(!Number.isFinite(v))continue;
     box(x-w/2,y(0),w,y(v)-y(0),v>=0?'#14b996bb':'#ed5565bb');
     if(p.kind==='SQZ')box(x-2,y(0)-2,4,4,lines[1][i]?'#f1b54a':'#8292a6')
    }
   }
   plots.forEach((a,j)=>{if(j!==hist)plotCurve(ctx,axis,y,a,model,j)});
   for(const d of div)if(d.confirmed<axis.end&&d.to>=axis.start){
    const x=k=>axis.x(k-axis.start),col=d.dir>0?'#0eba8d':'#f65c70',v=y(lines[0][d.to]);
    line(x(d.from),y(lines[0][d.from]),x(d.to),v,col,2,[4,2]);
    text(d.dir>0?'底背离':'顶背离',x(d.confirmed),clamp(v+d.dir*10,top+6,bot-6),col,'center',11)
   }
   if(axis.hover!=null)line(axis.x(axis.hover),top,axis.x(axis.hover),bot,'#8497b0',1,[4,3]);
   if(S.studyMouse?.id===el.querySelector('canvas').id)line(0,S.studyMouse.y,axis.right,S.studyMouse.y,'#8497b0',1,[4,3]);
   ctx.c.restore()
  }
 }
 function putScript(script,item){
  const p=item||{kind:'PINE',id:crypto.randomUUID(),width:1.6,color:palette[active().length%palette.length],height:136};
  Object.assign(p,script);
  if(!item)active().push(p);
  persist();dialogEl.close()
 }
 function refreshScripts(){cache=null;compute();draw()}
 return {controls,custom,height,legendHeight,panels,main,open,compute,title,labels,putScript,refreshScripts,waitForAlerts}
})();
