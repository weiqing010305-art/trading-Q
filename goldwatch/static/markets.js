const S={page:'markets',tf:'M15',rows:[],gold:{},patterns:true,smc:true,ema:true,channel:false,light:false,
 fvg:true,ob:true,historyMode:'dim',lowerPA:'er',pan:0,count:0,layers:{confirm:true,pools:true,fib:false}};
window.chartState=S;
if(window.frameElement?.classList.contains('chartFrame'))document.body.classList.add('marketWindow');
const usingPA=()=>false,smcMenu=$('smcMenu');
const query=new URLSearchParams(location.search);
const selected={source:query.get('source'),symbol:query.get('symbol'),exchange:query.get('exchange')||''};
S.marketSource=selected.source;
if(Object.hasOwn(structureSeconds,query.get('tf')))S.tf=query.get('tf');
$('settings').onclick=()=>{setupMarket(selected);$('feedDialog').showModal()};
$('closeFeed').onclick=()=>$('feedDialog').close();
let revision=0,busy=false,drag=null;
const addButton=(parent,label,active,action)=>{
 const b=document.createElement('button');b.textContent=label;b.classList.toggle('on',active);
 b.onclick=action;parent.append(b);return b
};
function controls(){
 const tools=$('tools');tools.replaceChildren();

 const noH4=['sina','yahoo','cn','hk','us'].includes(selected.source);
 if(noH4&&S.tf==='H4')S.tf='H1';
 for(const tf of Object.keys(structureSeconds)){
  if(tf==='H4'&&noH4)continue;
  addButton(tools,tf,tf===S.tf,()=>{S.tf=tf;load()})
 }
 tools.append(panelControl());setupLayout();
 for(const [key,label] of Object.entries({smc:'结构',internal:'内部结构',pools:'等高低',fib:'回撤',ob:'OB',fvg:'FVG',ema:'EMA 20',channel:'通道',light:'白底'})){
  const obj=key in S.layers?S.layers:S;
  addButton(tools,label,!!obj[key],()=>{obj[key]=!obj[key];controls();draw()})
 }
}
function clearView(){
 S.rows=[];S.gold={};S.pan=0;S.mouse=null;S.structure=null;structureCache=null;drag=null;
 $('tip').hidden=true;
 for(const id of ['priceNow','stamp','paResult','identity'])$(id).textContent='';
 draw()
}
async function load(refresh=false){
 if(refresh&&(busy||document.hidden||S.pan||drag||window.frameElement?.closest('[hidden],.blockedFrame')))return;
 const id=++revision;
 busy=true;
 if(!refresh)clearView();
 controls();
 const args={...selected,tf:S.tf};
 const preset=presets.find(([src,code])=>src===args.source&&code===args.symbol);
 const name=[sources[args.source],args.exchange,preset?.[2],args.symbol,S.tf].filter(Boolean).join(' · ');
 $('marketName').textContent=args.symbol+' · '+sources[args.source];
 document.title='金衡 · '+name;
 $('identity').textContent=name;
 if(!refresh)$('hint').textContent='正在获取 '+args.symbol+' 行情…';
 $('state').textContent='正在获取 '+name;
 try{
  const res=await fetch('/api/market?'+new URLSearchParams(args),{cache:'no-store',signal:AbortSignal.timeout(15000)});
  const data=await res.json();
  if(id!==revision)return;
  if(!res.ok)throw Error(typeof data.detail==='string'?data.detail:'行情读取失败');
  if(Object.keys(args).some(k=>data[k]!==args[k]))throw Error('品种校验失败');
  if(refresh&&(S.pan||drag)){ $('state').textContent='查看历史中';return }
  S.rows=data.rows;
  $('identity').textContent=[name,data.provider].filter(Boolean).join(' · ');
  const last=S.rows.at(-1),a=data.summary;
  S.precision=last[4]<0.1?8:last[4]<10?5:last[4]<1000?3:2;
  $('priceNow').textContent=px(last[4]);
  $('stamp').textContent='末根开盘 '+dt(last[0]).slice(0,16)+' · '+S.rows.length+' 根';
  const dir={bullish:'偏多',bearish:'偏空',neutral:'中性'};
  $('paResult').textContent=a?'PA · '+a.state+'　近端'+dir[a.direction]+' / 背景'+dir[a.background]:'PA · 当前样本不足';
  $('state').textContent=(data.provider?data.provider+' · ':'')+'获取于 '+tm(Date.now()/1000)+' · 末根起点 '+dt(last[0]).slice(0,16)+' · 行情可能延迟';
  draw()
 }catch(e){
  if(id!==revision)return;
  const message=e.name==='TimeoutError'?'连接超时，请切换数据源':e.message;
  $('state').textContent=(S.rows.length?'更新失败，保留上次快照 · ':'')+message;
  if(!S.rows.length)$('hint').textContent=message
 }finally{if(id===revision)busy=false}
}
$('load').onclick=()=>{S.pan=0;load(!!S.rows.length)};
$('tools').addEventListener('wheel',e=>{
 if(!e.deltaX&&e.currentTarget.scrollWidth>e.currentTarget.clientWidth){
  e.preventDefault();e.currentTarget.scrollLeft+=e.deltaY
 }
},{passive:false});
const el=$('price');
el.onpointerdown=e=>{drag={x:e.clientX,pan:S.pan};el.setPointerCapture(e.pointerId)};
el.onlostpointercapture=el.onpointerup=()=>drag=null;
el.onpointermove=e=>{
 if(!S.rows.length)return;
 if(drag)S.pan=clamp(drag.pan+Math.round((e.clientX-drag.x)/S.dx),0,S.rows.length-S.visibleCount);
 S.mouse={x:e.offsetX,y:e.offsetY,w:el.clientWidth,h:el.clientHeight};draw()
 if(!drag&&S.axis?.hover!=null){
  const [t,o,h,l,c,v]=S.rows[S.axis.start+S.axis.hover];
  tooltip('tip',S.mouse,[dt(t).slice(0,16),'开 '+px(o)+'   高 '+px(h),'低 '+px(l)+'   收 '+px(c),
   (selected.source==='swap'?'成交张数 ':selected.source==='mt5'?'Tick 量 ':'成交量 ')+fmt(v,Number.isInteger(v)?0:4)])
 }
};
el.onpointerleave=()=>{S.mouse=null;$('tip').hidden=true;if(S.rows.length)draw()};
el.ondblclick=()=>{S.pan=S.count=0;draw()};
el.onwheel=e=>{
 if(!S.rows.length)return;
 e.preventDefault();S.count=clamp(Math.round(S.visibleCount*(e.deltaY>0?1.2:.83)),18,350);draw()
};
new ResizeObserver(()=>{if(S.rows.length)draw()}).observe(el);
setInterval(()=>{if($('auto').checked)load(true)},30000);
if(!Object.hasOwn(sources,selected.source)||!selected.symbol||(selected.source==='mt5'&&selected.symbol==='XAUUSD'))location.replace('/?v=feed1');
else{controls();load()}
