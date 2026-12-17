'use strict';
const S={page:'gold',tf:'M15',now:Date.now()/1000,gold:{},depth:[],tape:[],seconds:[],bins:[],moves:[],cursor:0,light:true,lowerPA:"er",smc:true,internal:false,channel:true,fvg:true,ob:true,
 rows:[],history:[],replay:[],pos:0,pan:0,count:0,depthSeconds:60,flowZoom:null,
 footCount:60,
 ema:true,vol:true,bubbles:true,bands:true,profile:true,mark:null,draw:false,online:false,alarm:null,levels:false,
 date:'',minDate:'',maxDate:''};
const historyModes={dim:'历史淡显',detail:'历史详显',recent:'仅看近期'};
S.historyMode='dim';
S.layers={pools:true,previous:false,fib:false,sessions:false,
 swings:true,breaks:true,sweeps:true,ifvg:true,breaker:true,
 premium:false,liquidity:true,fvg:true,ob:true};
try{
 S.light=localStorage.getItem('goldwatch.light')!=='false';
 const mode=localStorage.getItem('goldwatch.structureHistory');
 if(Object.hasOwn(historyModes,mode))S.historyMode=mode;
 const saved=JSON.parse(localStorage.getItem('goldwatch.smcLayers'));
 for(const k of Object.keys(S.layers))if(typeof saved?.[k]==='boolean')S.layers[k]=saved[k]
}catch{}
const smcMenu=$('smcMenu');
S.fvg=S.layers.fvg;S.ob=S.layers.ob;
for(const input of smcMenu.querySelectorAll('input'))input.checked=S.layers[input.value];
function setLayer(key,enabled){
 S.layers[key]=enabled;
 if(key==='fvg'||key==='ob'){
  S[key]=enabled;
  smcMenu.querySelector('[value="'+key+'"]').checked=enabled;
  document.querySelector('#tools [data-c="'+key+'"]')?.classList.toggle('on',enabled)
 }
 try{localStorage.setItem('goldwatch.smcLayers',JSON.stringify(S.layers))}catch{}
 draw()
}
smcMenu.onchange=e=>setLayer(e.target.value,e.target.checked);
const icons={
 alarm:'<path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
 settings:'<path d="M10 2h4l.6 2.4 2 .9 2.2-1.1 2.5 3.6-1.8 1.9.3 2.3-.3 2.3 1.8 1.9-2.5 3.6-2.2-1.1-2 .9L14 22h-4l-.6-2.4-2-.9-2.2 1.1-2.5-3.6 1.8-1.9-.3-2.3.3-2.3-1.8-1.9 2.5-3.6 2.2 1.1 2-.9Z"/><circle cx="12" cy="12" r="3.5"/>',
 reset:'<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6"/>',
 expand:'<path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/>',
 pen:'<path d="M4 17 17 4l3 3L7 20H4zm10-10 3 3M3 21h18"/>',
 bars:'<path d="M3 20h18M6 16v-5m6 5V4m6 12V8"/>',
 heat:'<path d="M3 4h9m4 0h5M4 9h15M3 14h4m4 0h10M6 19h12" stroke-width="3"/>'
};
function icon(name){return '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.7">'+icons[name]+'</svg>'}
$('alarm').innerHTML=icon('alarm');$('settings').innerHTML=icon('settings');
function onlineGold(){return S.online&&S.gold.live}
const dot=ok=>'<i class="dot '+(ok?'good':'warn')+'"></i>';
const safe=x=>String(x).replace(/[&<>"']/g,v=>'&#'+v.charCodeAt(0)+';');
function notify(msg){
 $('notice').textContent=msg;clearTimeout(S.msgid);
 S.msgid=setTimeout(()=>{$('notice').textContent='';S.msgid=null},8000)
}
function updateMarketStatus(){
 const replay=S.page==='replay',g=S.gold,live=!S.cursor&&!replay&&onlineGold();
 const tag=S.page==='flow'?(S.cursor?'深度回放':live?'实时报价':'最后记录'):
  replay?'历史回放':live?'MT5 报价':g.rows?.length?'报价停滞':'本地历史';
 $('badge').textContent=S.online||replay?tag:'服务断开';$('badge').className=live?'live':'';
 $('mtstatus').innerHTML=dot(live)+(replay?'仅历史数据':live?'MT5 · '+safe(g.symbol):safe(g.msg||'等待 MT5')+' · '+(g.tick?'最后报价':'本地历史'));
 $('depthstatus').innerHTML=replay?'':S.cursor?'深度回放 · '+tm(S.cursor):dot(live&&g.book?.length)+(g.book?.length?'经纪商深度':'暂无深度');
 $('save').textContent=replay?'':g.recordError&&!S.cursor?'记录异常':(S.depth.length?'快照接收 '+tm(S.depth.at(-1)[0]):'无深度快照')+(S.tape.length?' · 逐笔报价 '+tm(S.tape[0][0]/1000):'');
 if(S.cursor)$('mtstatus').textContent='仅历史记录'
}
function btn(k,label,on=false,title=''){
 return '<button type="button" data-c="'+k+'" class="'+(on?'on':'')+'" title="'+title+'" aria-label="'+(title||label.replace(/<[^>]+>/g,''))+'">'+label+'</button>'
}
const space='<span class="push"></span>',sep='<span class="sep"></span>';
function controls(){
 const flow=S.page==='flow', replay=S.page==='replay';
 const periods=Object.keys(structureSeconds).map(v=>btn(v,v,S.tf===v)).join('');
 const panel=panelControl();
 const spans=flow?flowControls():'';
 const charts=spans+sep+
  btn('zoomOut','−',false,'缩小')+btn('zoomIn','＋',false,'放大看足迹')+btn('zoomReset',icon('reset'),false,'还原缩放');
 const history='<select id="structureHistory" aria-label="历史标记" title="历史标记 · 悬停 K 线查看事件和区域详情">'+
  Object.entries(historyModes).map(([key,name])=>'<option value="'+key+'" '+(S.historyMode===key?'selected':'')+'>'+name+'</option>').join('')+'</select>';
 const layers=btn('smc','结构',S.smc)+btn('internal',S.internal?'内部结构':'主结构',S.internal,S.internal?'切换到主结构（左右各 4 根）':'切换到内部结构（左右各 2 根）')+history+
 '<button type="button" popovertarget="smcMenu">结构图层 ▾</button>'+btn('channel','通道',S.channel)+btn('fvg','FVG',S.fvg)+btn('ob','OB',S.ob);
 const paTools=(replay?btn('paReplay','PA 诊断',PA.replay):'')+(usingPA()?btn('paZones','支撑阻力',PA.zones)+btn('paBreak','突破标记',PA.breaks):'');
 $('tools').innerHTML=(flow?charts+sep+btn('bands','密集带',S.bands,'分段累计盘口量最高的价位区间，连接首次和末次出现')+btn('bubble','气泡',S.bubbles)+btn('profile','报价分布',S.profile)+btn('latest','最近记录',false,'跳到最新保存的盘口快照'):
 periods+sep+btn('theme',S.light?'白底':'深底',false,'切换黑白 K 线 / 深色 K 线')+paTools+(S.page==='analysis'||(replay&&!usingPA())?layers:'')+btn('ema','EMA 20',S.ema)+(S.page==='analysis'?btn('similar','历史相似形态'):'')+(S.gold.daily?.length===2&&!replay?btn('levels','日内价位',S.levels,'今日开盘、昨日高低'):'')+btn('pen',icon('pen')+'水平线',S.draw,'点击图表放置水平线，右键清除'))+
 space+(flow?'':btn('reset',icon('reset'),false,'恢复视图'))+(S.page==='gold'?'':btn('full',icon('expand'),false,'切换大图 · Esc 退出'));
 const anchor=$('tools').querySelector(flow?'#depthSeconds':'[data-c="D1"]');
 (flow?anchor.parentElement:anchor).after(panel);setupLayout();
 if(S.page==='pa'){
  PA.geometry=S.panel==='candles';
  if(PA.data?.selected&&['frames','candles'].includes(S.panel))paDesk()
 }
 if(replay){
  $('subhead').innerHTML='<b>历史回放</b><input aria-label="回放日期" id="date" type="date" value="'+S.date+'" min="'+S.minDate+'" max="'+S.maxDate+'">'+btn('load','跳转')+sep+btn('prev','上一步')+btn('play',S.timer?'暂停':'播放',true)+btn('next','下一步')+'<select aria-label="播放速度" id="speed">'+[1,2,5,10].map(n=>'<option '+(n===S.speed?'selected':'')+' value="'+n+'">'+n+'×</option>').join('')+'</select>'+space+'<small id="replayTime"></small>';
 }else{
  $('subhead').innerHTML=
    flow?'<b>深度回放</b>'+btn('lag','− 30 秒')+btn('advance','+ 30 秒')+'<input type="datetime-local" step="1" id="at" aria-label="快照时间" value="'+dt(S.cursor||S.now).slice(0,19).replace(' ','T')+'">'+btn('seek','跳转')+(S.cursor?btn('runDepth',S.playDepth?'暂停':'播放',!!S.playDepth):'')+btn('resume','回到实时',!S.cursor)+space+btn('csv','导出逐笔','', '导出最近 150 条原始报价 CSV'):
    '';
 }
}
let paging={};
function resetPaging(){
 paging={};
 S.drag=null
}
async function earlierBars(){
 const state=paging,tf=S.tf,replay=S.page==='replay';
 const live=!replay&&!!S.gold.rows?.length,offset=live?S.offset||0:0;
 const first=S.rows[0]?.[0];
 if(!first||state.loading||state.end===first)return;
 state.loading=true;
 try{
  const path=live?'older?tf='+tf+'&before='+(first+offset):'bars?tf='+tf+'&size=1500&until='+(first-1);
  const data=await get(path);
  if(state!==paging||S.rows[0]?.[0]!==first)return;
  const prefix=data.rows.filter(b=>b[0]<first+offset);
  for(const b of prefix)b[0]-=offset;
  if(!prefix.length){state.end=first;notify('已到最早可用行情');return}
  if(replay){
   S.replay=prefix.concat(S.replay);
   S.pos+=prefix.length
  }else if(live){
   S.gold.rows=prefix.concat(S.gold.rows)
  }else S.history=prefix.concat(S.history);
  if(data.first===prefix[0][0]+offset)state.end=prefix[0][0];
  render()
 }catch{
  if(state===paging)notify('更早行情暂不可用，请稍后再拖动')
 }finally{state.loading=false}
}
function render(){
 const g=S.gold;
 S.patterns=S.page==='analysis'||S.page==='replay';
 if(S.page==='replay'){
  S.rows=S.replay.slice(0,S.pos);
  if($('replayTime'))$('replayTime').textContent=S.rows.length?dt(S.rows.at(-1)[0]).slice(0,16)+' · '+S.pos+'/'+S.replay.length:''
 }else{
  S.rows=g.rows?.length?g.rows:S.history;
 }
 updateMarketStatus();if(S.page==='brief')updateBriefStatus();else draw()
}
const get=async path=>{
 if(pane&&parent.chartRequest&&/^(state|micro|bars)\?/.test(path))return parent.chartRequest(path);
 const response=await fetch('/api/'+path,{cache:'no-store',signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw Error(response.status);return response.json()
};
async function loadHistory(replay=false,date=''){
 let tf=S.tf,serial=S.serial=(S.serial||0)+1;
 const until=date?Math.floor(Date.parse(date+'T00:00:00+08:00')/1000):0;
 try{
  const shift=structureSeconds[tf];
  const query='bars?tf='+tf+'&size=1500';
  let data=await get(query+(until?'&until='+(until+shift*1000):''));
  if(tf!==S.tf||serial!==S.serial)return;
  if(!data.total){
   if(replay)notify(tf+' 暂无本地回放数据');
   return
  }
  if(replay&&until&&(until+86400<=data.first||until>data.last)){
   notify(tf+' 暂无该日期的数据，已切换到最新的回放片段');
   return loadHistory(true)
  }
  if(replay&&until&&until<=data.first){
   data=await get(query+'&until='+(data.first+shift*1499));
   if(tf!==S.tf||serial!==S.serial)return
  }
  S.minDate=dt(data.first).slice(0,10);S.maxDate=dt(data.last).slice(0,10);
  if(replay){
   stop();resetPaging();S.replay=data.rows;
   let idx=until?data.rows.findIndex(b=>b[0]>=until):data.rows.length-120;
   S.pos=clamp(idx<0?data.rows.length:idx+1,1,data.rows.length);
   S.date=dt(S.replay[S.pos-1][0]).slice(0,10);S.pan=0;controls()
  }else S.history=data.rows;
  render()
 }catch(e){notify('本地历史读取失败');console.error(e)}
}
function stop(){clearInterval(S.timer);S.timer=0}
function step(n){
 S.pos=clamp(S.pos+n,1,S.replay.length);S.pan=0;
 if(S.pos===S.replay.length){stop();controls();notify('已到本段末尾')}
 render()
}
function play(){
 if(S.timer)stop();
 else{if(S.pos===S.replay.length)S.pos=Math.min(60,S.replay.length);S.timer=setInterval(()=>step(1),1000/S.speed)}
 controls()
}
function layout(){
 document.body.classList.toggle('flowView',S.page==='flow');
 document.body.classList.toggle('brief',S.page==='brief');

 document.body.classList.toggle('withPA',usingPA());
 if(!usingPA())resetPA();
 document.body.classList.toggle('analysis',S.page==='analysis');
 document.body.classList.toggle('full',!!S.full);
 controls();render()
}
function switchPage(page){
 resetPaging();
 if(page!==S.page&&typeof stopAutoAI==='function')stopAutoAI()
 clearTimeout(B.timer);B.request++;
 if(S.cursor)seek(0);
 S.openLatest=page==='flow';S.flowZoom=null;S.drag=null;
 S.mark=null;
 stop();S.full=false;S.page=page;S.mouse=S.submouse=null;S.draw=false;S.pan=0;
 $('tip').hidden=$('subtip').hidden=true;
 for(const b of $('nav').children)b.classList.toggle('on',b.dataset.v===page);
 if(page==='replay'){S.replay=[];S.pos=0;loadHistory(true)}
 else if(page==='brief')loadBrief();
 else if(!S.history.length)loadHistory()
 layout()
}
S.speed=1;
$('nav').onclick=e=>{if(e.target.dataset.v)switchPage(e.target.dataset.v)};
function toggle(e){
 const v=e.target.closest('button')?.dataset.c;
 if(!v)return;
 if(Object.hasOwn(structureSeconds,v)){
  if(v===S.tf)return;
  if(typeof stopAutoAI==='function')stopAutoAI();
  stop();resetPaging();S.tf=v;S.gold={};S.pan=0;S.history=[];S.replay=[];
  loadHistory(S.page==='replay',S.page==='replay'?S.date:'')
 }else if(v==='paReplay')PA.replay=!PA.replay;
 else if(v==='paZones')PA.zones=!PA.zones;
 else if(v==='paBreak')PA.breaks=!PA.breaks;
 else if(v==='followFoot'){
  if(S.cursor){seek(0);return}
  if(S.flowZoom)S.flowZoom.first=null;
  loadFootHistory()
 }
 else if(v==='zoomReset'||v==='zoomIn'||v==='zoomOut'){
  zoomFlow(v==='zoomReset'?'reset':v==='zoomIn'?1.45:1/1.45);return
 }
 else if(v==='ob'||v==='fvg'){setLayer(v,!S[v]);return}
 else if(['smc','internal','channel'].includes(v))S[v]=!S[v];
 else if(v==='similar'){similarHistory();return}
 else if(v==='csv'){
  if(!S.tape.length){notify('暂无可导出的报价');return}
  const csv=['time_utc8,bid,ask,spread',...S.tape.slice().reverse().map(([t,b,a])=>[dt(t/1000).slice(0,23),b,a,(a-b).toFixed(4)].join(','))];
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([csv.join('\r\n')],{type:'text/csv'}));
  link.download='XAUUSD_'+S.tape[0][0]+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);return
 }
 else if(v==='runDepth'){S.playDepth=!S.playDepth;controls();return}
 else if(v==='seek'){const t=Date.parse($('at').value+'+08:00')/1000;if(t>0)seek(t);return}
 else if(v==='resume'){seek(0);return}
 else if(v==='lag'||v==='advance'){seek((S.cursor||S.now)+(v==='lag'?-30:30));return}
 else if(['ema','full','profile','levels','bands'].includes(v))S[v]=!S[v];
 else if(v==='pen'){S.draw=!S.draw;if(S.draw)notify('单击设线，右键清除')}
 else if(v==='reset'){S.pan=S.count=0;S.mark=null;S.draw=false}
 else if(v==='theme'){
  S.light=!S.light;
  try{localStorage.setItem('goldwatch.light',String(S.light))}catch{}
 }
 else if(v==='latest'){
  if(S.latest)seek(S.latest+1);else notify('本地暂无深度快照');
  return
 }
 else if(v==='bubble')S.bubbles=!S.bubbles;
 else if(v==='load'){if($('date').value)loadHistory(true,$('date').value);return}
 else if(v==='next'||v==='prev'){stop();step(v==='next'?1:-1);controls();return}
 else if(v==='play'){play();return}
 layout()
}
$('tools').onclick=$('subhead').onclick=toggle;
smcMenu.onbeforetoggle=e=>{
 if(e.newState!=='open')return;
 const rect=document.querySelector('[popovertarget="smcMenu"]').getBoundingClientRect();
 smcMenu.style.top=rect.bottom+6+'px';
 smcMenu.style.left=Math.max(4,Math.min(rect.left,innerWidth-628))+'px';
 smcMenu.style.maxHeight=Math.max(120,innerHeight-rect.bottom-14)+'px'
};
smcMenu.ontoggle=e=>{
 if(e.newState==='open'){
  $('smcLayerState').textContent='等待图表';
  draw()
 }
};
$('tools').onchange=e=>{
 const field=e.target.id;
 if(field==='depthSeconds'){
  S.depthSeconds=Number(e.target.value);S.flowZoom=null;S.drag=null;S.fill=null;
  S.mouse=S.submouse=null;$('tip').hidden=$('subtip').hidden=true;
  scheduleFootHistory();layout();return
 }
 if(field!=='structureHistory')return;
 S.historyMode=e.target.value;
 try{localStorage.setItem('goldwatch.structureHistory',S.historyMode)}catch{}
 draw()
};
$('subhead').onchange=e=>{
 if(e.target.id==='speed'){S.speed=+e.target.value;if(S.timer){stop();play()}}
 if(e.target.id==='date')S.date=e.target.value
};
function dragPoint(e){
 return {x:e.offsetX,y:e.offsetY,w:e.target.clientWidth,h:e.target.clientHeight}
}
for(const [id,name,tip] of [['price','mouse','tip'],['delta','submouse','subtip']]){
 const el=$(id);
 el.onpointermove=e=>{
  S[name]=dragPoint(e);
  if(S.drag&&S.drag.id===id){
   const {grid,x}=S.drag;
   if(grid){
    const distance=clamp((x-e.clientX)/grid.dx,(grid.earliest-grid.first)/grid.seconds,(grid.latest-grid.first)/grid.seconds);
    const shift=Math.floor(distance);
    S.drag.offset=(shift-distance)*grid.dx;
    S.flowZoom=flowWindow(grid,grid.count,grid.first+shift*grid.seconds);
    scheduleFootHistory()
   }else{
    const max=Math.max(0,S.rows.length-S.visibleCount);
    S.pan=clamp(S.drag.pan+Math.round((e.clientX-x)/S.dx),0,max);
    if(e.clientX>x&&max-S.pan<200){
     if(paging.end===S.rows[0]?.[0]&&S.pan===max)notify('已到最早可用行情');
     else earlierBars()
    }
   }
  }
  if(!S.raf)S.raf=requestAnimationFrame(()=>{S.raf=0;draw()})
 };
 el.onpointerleave=()=>{S[name]=null;$(tip).hidden=true;draw()}
}
for(const id of ['price','delta']){
 const el=$(id);
 let scroll=0,lastWheel=0;
 const linked=()=>S.page!=='flow'&&(id==='price'||S.patterns||S.lowerPA);
 el.onpointerdown=e=>{
  if(e.button!==0)return;
  if(S.page==='flow'){
   S.drag={id,x:e.clientX,grid:flowLayout(el.clientWidth)};
   el.setPointerCapture(e.pointerId);return
  }
  if(!linked()||!S.rows.length)return;
  if(id==='price'&&S.draw&&!S.volumeOnly){S.mark=S.valueAt(e.offsetY);S.draw=false;controls();draw();return}
  S.drag={id,x:e.clientX,pan:S.pan};el.setPointerCapture(e.pointerId)
 };
 el.onpointerup=el.onpointercancel=el.onlostpointercapture=()=>{
  const drag=S.drag;S.drag=null;
  if(!drag?.grid)return;
  const g=drag.grid;
  if(drag.offset<-g.dx/2){
   const first=flowLayout(el.clientWidth).first;
   S.flowZoom=flowWindow(g,g.count,first+g.seconds)
  }
  scheduleFootHistory();
  draw()
 };
 el.ondblclick=e=>{
  if(S.page==='flow')zoomFlow('toggle')
 };
 el.onwheel=e=>{
  if(S.page==='flow'){
   if(!e.deltaY||e.ctrlKey||e.metaKey)return;
   e.preventDefault();
   const pixels=e.deltaY*(e.deltaMode===1?32:e.deltaMode===2?100:1);
   // Accumulate small touchpad deltas before rounding to whole columns.
   if(e.timeStamp-lastWheel>250||pixels*scroll<0)scroll=0;
   lastWheel=e.timeStamp;scroll+=pixels;
   if(Math.abs(scroll)<38)return;
   const factor=Math.pow(1.45,-clamp(scroll,-120,120)/100);
   scroll=0;zoomFlow(factor);return
  }
  if(!linked())return;
  e.preventDefault();
  S.count=clamp(Math.round((S.count||Math.floor((el.clientWidth-74)/9))*(e.deltaY>0?1.18:.84)),18,350);
  draw()
 }
}
$('price').oncontextmenu=e=>{e.preventDefault();S.mark=null;draw()};
document.onkeydown=e=>{
 if($('modal').open||$('modelDialog').open||document.body.classList.contains('desktop'))return;
 if(e.key==='Escape'){S.full=false;layout()}
 if(S.page==='replay'&&['ArrowRight','ArrowLeft'].includes(e.key)){stop();step(e.key==='ArrowRight'?1:-1);controls()}
};
function dialog(title,html){
 $('modal').innerHTML='<div class="flex"><h3>'+title+'</h3>'+space+'<button aria-label="关闭" id="close">✕</button></div>'+html;
 $('close').onclick=()=>$('modal').close();$('modal').showModal()
}
$('settings').onclick=()=>showAI('display');
function displaySettings(){
 settingsShell('<form id="marketSettings"></form><div class="line"><label>MT5 · '+safe(S.gold.symbol||'XAUUSD')+'</label>'+safe(S.gold.msg||'等待连接')+'</div>'+
 '<p>历史文件沿用 MT5 原始时间。实时图按报价与接收时间差估算整刻钟偏移，目前为 '+(S.offset||0)/3600+' 小时，显示为北京时间。跨季历史可能受夏令时影响。</p><p>快照按本机接收时间记录，逐笔沿用经纪商报价时间，两者可能相差数秒。</p>'+
 '<p>盘口为本机 MT5 的分层报价，逐笔为 Bid / Ask 变动。深度约每秒采样，保留 7 天。默认黄金看盘使用 MT5。切换其他品种会在当前标签页打开多市场图表。</p><p>结构分析使用已收盘 K 线。主结构摆动点需要右侧四根确认，内部结构需要两根。可切换历史标记密度，悬停 K 线查看事件和区域状态。</p><p>滚轮缩放，拖动平移，右键清除水平线。</p>');
 setupMarket();
};
$('alarm').onclick=()=>{
 dialog('本地价格提醒','<p>触及目标时在当前看板弹出一次提醒。仅实况有效，关闭页面后清除。</p>'+
 '<div class="line"><label>监测项</label><select id="market"><option value="gold">XAUUSD · Bid</option><option value="spread">XAUUSD · 点差</option></select></div>'+
 '<div class="line"><select id="direction"><option value="1">达到或高于</option><option value="-1">达到或低于</option></select>'+space+'<input id="target" type="number" min="0.01" step="0.01"></div><div class="line"><label for="desktop">同时发送浏览器桌面通知</label><input type="checkbox" id="desktop"></div><p id="alarmNote"></p><div class="flex"><button id="clear">清除</button>'+space+'<button class="on" id="enable">设置提醒</button></div>');
 $('desktop').disabled=!('Notification' in window);
 $('desktop').checked=!!S.alarm?.desktop;
 $('market').value=S.alarm?.m||'gold';
 $('direction').value=S.alarm?.s||1;
 $('target').value=S.alarm?.price||'';
 $('alarmNote').textContent=S.alarm?'已设置 XAUUSD '+(S.alarm.m==='spread'?'点差 ':'买价 ')+px(S.alarm.price):'';
 $('clear').onclick=()=>{S.alarm=null;$('alarm').classList.remove('gold');$('modal').close()};
 $('enable').onclick=async()=>{
  const price=+$('target').value;
  if(!(price>0)){$('alarmNote').textContent='请输入有效的正数价格';return}
  const alarm={m:$('market').value,s:+$('direction').value,price};
  if($('desktop').checked){
   try{alarm.desktop=(await Notification.requestPermission())==='granted'}catch{}
   if(!alarm.desktop)notify('桌面通知不可用，将使用页内提醒')
  }
  S.alarm=alarm;$('alarm').classList.add('gold');$('modal').close()
 }
};
function checkAlert(){
 let a=S.alarm;
 if(S.cursor||!a||S.page==='replay'||$('modal').open||$('modelDialog').open||!S.online)return;
 let p=onlineGold()?(a.m==='spread'?+(S.gold.tick.ask-S.gold.tick.bid).toFixed(4):S.gold.tick.bid):null;
 if(p&&a.s*(p-a.price)>=0){
  dialog('价格提醒','<p>MT5 · XAUUSD '+(a.m==='spread'?'点差':'Bid')+' 已触及 '+px(a.price)+'</p><h2>'+px(p)+'</h2><p>'+dt(S.now).slice(0,19)+'</p>');
  if(a.desktop)try{new Notification('XAUUSD · 价格提醒',{body:(a.m==='spread'?'点差 ':'Bid ')+px(p)+' · 阈值 '+px(a.price)})}catch{}
  S.alarm=null;$('alarm').classList.remove('gold')
 }
}
async function poll(){
 if(pane&&frameElement.parentElement.hidden){setTimeout(poll,950);return}
 try{
  const tf=S.tf,r=await get('state?tf='+tf);
  S.online=true;S.now=r.now;
  if(tf===S.tf){
   const old=S.gold.daily?.length,prior=S.gold.rows,oldOffset=S.offset||0;
   S.gold=r.gold;
   if(S.gold.tick){
    const skew=S.gold.tick.stamp/1000-S.gold.tick.received;
    S.offset=Math.round(skew/900)*900;
    if(Math.abs(skew-S.offset)>45||Math.abs(S.offset)>14*3600){S.gold.live=false;S.offset=0}
   }
   if(S.gold.rows?.length){
    for(const row of S.gold.rows)row[0]-=S.offset||0;
    const fresh=S.gold.rows;
    if(prior?.length&&oldOffset===(S.offset||0)&&prior.at(-1)[0]>=fresh[0][0]){
     const overlap=prior.findLastIndex(b=>b[0]<fresh[0][0])+1;
     if(overlap&&(prior.length>600||S.pan)){
      S.gold.rows=prior.slice(0,overlap).concat(fresh);
      if(S.pan&&S.page!=='replay'){
       const shift=S.gold.rows.length-prior.length;
       S.pan=Math.max(0,S.pan+shift);
       if(S.drag)S.drag.pan+=shift
      }
     }
    }
    if(S.gold.live){
     const row=S.gold.rows.at(-1),bid=S.gold.tick.bid;
     row[2]=Math.max(row[2],bid);row[3]=Math.min(row[3],bid);row[4]=bid
    }
   }
   if(old!==S.gold.daily?.length&&['gold','analysis','pa'].includes(S.page))controls()
  }
  if(S.page!=='replay'){render();checkAlert()}
 }catch(e){S.online=false;if(S.page!=='replay')render()}
 finally{setTimeout(poll,950)}
}

let requestNo=0;
async function refreshDepth(force=false){
 const windowSize=3600;
 const id=++requestNo,end=S.cursor?S.cursor-1:0;
 const after=force||windowSize>S.loadedWindow?0:Math.max(0,(S.last||0)-30);
 try{
  const data=await get('micro?after='+after+'&end='+end+'&window='+windowSize);
  if(id!==requestNo)return;
  for(const k of ['depth','seconds','bins','moves']){
   S[k]=(after?S[k].filter(row=>row[0]<=after&&row[0]>data.end-windowSize):[]).concat(data[k]||[])
  }
  S.latest=data.latest;S.tape=data.tape;S.last=data.end;S.loadedWindow=windowSize;
  loadFootHistory();
  if(S.page==='flow'&&S.openLatest&&S.online){
   S.openLatest=false;
   if(!S.cursor&&!onlineGold()&&S.latest&&S.latest<data.end-300){
    seek(S.latest+1,true);return
   }
  }
  if(S.page!=='replay')render()
 }catch(e){if(S.page==='flow')notify('读取本地报价记录失败')}
}
function seek(t,keepZoom=false){
 S.flowZoom=keepZoom&&S.flowZoom?{...S.flowZoom,first:null}:null;S.openLatest=false;
 S.playDepth=false;
 S.cursor=t>=S.now-1?0:Math.max(0,Math.floor(t));
 S.tape=[];S.seconds=[];S.depth=[];S.bins=[];S.moves=[];S.last=0;S.footHistory=null;
 controls();render();refreshDepth()
}
async function monitor(){
 if(pane&&frameElement.parentElement.hidden){setTimeout(monitor,1000);return}
 if(S.playDepth&&S.cursor&&S.page==='flow'&&S.last){
  if(S.cursor+1>=S.now-1)seek(0);
  else{
   S.cursor++;
   if(document.activeElement!==$('at'))$('at').value=dt(S.cursor).slice(0,19).replace(' ','T');
   await refreshDepth()
  }
 }else if(!S.cursor&&S.page!=='replay')await refreshDepth();
 if(S.page==='flow'&&!S.drag)checkFootFill();
 setTimeout(monitor,1000)
}
const pane=window.frameElement?.classList.contains('chartFrame');
const params=new URLSearchParams(location.search);
const initialPage=Array.from($('nav').children).find(b=>b.dataset.v===location.hash.slice(1))?.dataset.v||'gold';
if(!pane)setInterval(()=>$('clock').textContent=tm(Date.now()/1000),500);
if(window===top&&innerWidth>810&&!params.has('single')){
 startDesktop(initialPage)
}else{
 window.chartState=S;
 if(pane){
  document.body.classList.add('inWindow');
  for(const el of [$('tools'),$('subhead')]){
   el.addEventListener('wheel',e=>{
    if(!e.deltaX&&el.scrollWidth>el.clientWidth){
     el.scrollLeft+=e.deltaY;e.preventDefault()
    }
   },{passive:false})
  }
  if(Object.hasOwn(structureSeconds,params.get('tf')))S.tf=params.get('tf')
 }
 new ResizeObserver(draw).observe($('chart'));
 switchPage(initialPage);poll();monitor()
}
