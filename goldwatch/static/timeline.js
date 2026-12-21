'use strict';
function reviewHost(){return pane?parent.workspaceReplay:window.workspaceReplay}
function setupTimeline(list,focused){
 const bar=$('timeline'),input=$('replayStart'),step=$('replayStep'),play=$('replayPlay');
 const format=t=>calendarTime(t).slice(0,19).replace(' ','T');
 const now=()=>Math.floor(Date.now()/1000);
 let timer=0,version=0,moving=false;
 const controller=window.workspaceReplay={time:0,open,pause,sync,move,go};
 const paper=controller.paper=setupPractice(controller,list);
 const track=coverageTrack(controller,input);
 function blind(on){
  controller.blind=on;
  document.body.classList.toggle('blindReplay',on);
  $('train').textContent=on?'揭晓日期':'盲盘训练';
  track.load(controller.time||now());update();paper.render();window.refreshPanes?.();
  for(const w of list())if(w.page==='flow')w.frame?.contentWindow.draw?.()
 }
 controller.locate=async r=>{
  pause();
  if(paper.order||controller.blind){notify('请先结束训练并平仓或撤单');return}
  controller.marker=r;$('locateExit').hidden=false;
  input.value=format(r.opened);track.load(r.opened);
  await go(r.opened);
  window.refreshPanes?.()
 };
 $('locateExit').onclick=()=>controller.marker&&go(controller.marker.closed);
 async function train(retry){
  pause();
  if(paper.order){notify('请先平仓或撤单');return}
  $('train').disabled=$('retryTrain').disabled=true;
  try{
   let start=controller.challenge;
   if(!retry){
    const {firstTick,latestTick}=await get('micro?after='+now()+'&end=0');
    if(!firstTick||latestTick-firstTick<600)throw Error();
    start=0;
    for(let i=0;i<10&&!start;i++){
     const at=Math.floor(firstTick+Math.random()*(latestTick-firstTick-300));
     const {time}=await get('replay-step?at='+at+'&direction=1&skip=false');
     if(!time||time>latestTick-300)continue;
     const check=await get('replay-tape?start='+(time+295)+'&end='+(time+300));
     if(check.rows.length)start=time
    }
   }
   if(!start||paper.order)throw Error();
   controller.preparing=true;
   document.body.classList.add('preparingReplay');
   controller.marker=null;$('locateExit').hidden=true;
   await go(start);
   if(controller.time!==start||paper.order)throw Error();
   controller.challenge=start;$('retryTrain').hidden=false;
   controller.preparing=false;
   controller.trainingBook=createNotebook(null);
   paper.restart();blind(true);paper.training();
  }catch{notify('没有找到可训练的连续报价，请检查逐笔记录')}
  finally{
   controller.preparing=false;
   document.body.classList.remove('preparingReplay');
   $('train').disabled=$('retryTrain').disabled=false}
 }
 $('train').onclick=()=>controller.blind?blind(false):train(false);
 $('retryTrain').onclick=()=>train(true);
 controller.refreshPartial=()=>{
  for(const w of list()){
   const view=w.frame?.contentWindow||window,s=view.chartState;
   if(s&&s.review===controller.time&&s.review&&s.reviewAsOf<s.review&&['gold','analysis','pa'].includes(s.page))
    view.applyReview(s.review)
  }
 };
 function open(){
  bar.hidden=false;
  document.body.classList.add('timelineOpen');
  $('replayMode').setAttribute('aria-expanded','true');
  input.max=format(now());
  if(!controller.time){
   const s=focused();
   step.value=String(s?.page==='flow'?60:structureSeconds[s?.tf]||900);
   input.value=format(Math.floor((now()-3600)/60)*60)
  }
  track.load(controller.time||Date.parse(input.value+'+08:00')/1000);
  update()
 }
 function update(){
  const t=controller.time;
  $('replayGo').textContent=t?'跳转':'开始回放';
  $('replayClock').textContent=controller.blind?'盲盘 · '+tm(t)+' 北京时间':t?dt(t).slice(0,t%1?23:19)+' 北京时间':'北京时间';
  $('replayExit').textContent=t?'回到实时':'取消';
  $('replayPlay').textContent=timer?'暂停':'播放';
  for(const id of ['replayPrev','replayNext','replayPlay'])$(id).disabled=!t;
  $('replayMode').textContent=t?'回放中':'回放';
  document.body.classList.toggle('replaying',!!t);
  if(t)track.position(t);
  if(controller.blind)$('trainingHint').textContent='已练习 '+Math.floor(Math.max(0,t-controller.challenge)/60)+' 分钟　·　日期已隐藏　·　再练一次会保存已平仓记录，从相同报价和初始资金重新开始';
  $('resumeReplay').disabled=!paper.last();
  $('practice').title=!t&&paper.order?'继续上次未完成的模拟单':'设置模拟账户或打开交易面板';
  if(!t)paper.show(false)
 }
 function pause(){clearTimeout(timer);timer=0;update()}
 async function sync(w){
  const t=controller.time;
  const view=w.frame?.contentWindow||window;
  const excluded=['brief','markets'].includes(w.page);
  if(w.box){
   w.box.classList.toggle('blockedFrame',!!t&&(excluded||!w.state));
   w.box.dataset.message=excluded?'回放期间隐藏实时内容':'正在载入回放…'
  }
  if(w.frame&&(!w.state||excluded||w.state.review===t))return;
  await view.applyReview(t)
  if(t&&view.chartState?.reviewLoadedAt===t)await view.waitForStudyAlerts?.()
 }
 async function go(t){
  const current=++version;
  t=t?clamp(t,1,now()):0;
  const reached=await paper.advance(t,()=>current===version);
  if(reached===false||current!==version){pause();return}
  if(typeof reached==='number')t=reached;
  if(!t)notebooks.delete("goldwatch.practice.drawings");
  window.clearChartLink?.();
  controller.time=t;
  update();
  await Promise.all(list().map(sync));
  if(current!==version)return;
  if(!controller.preparing)paper.render();
  if(controller.time>=now())pause();
  if(timer&&step.value!=='tick'&&!$('skipGap').checked){
   const next=t+Number(step.value);
   for(const w of list()){
    const view=w.frame?.contentWindow||window;
    view.preloadCandle?.(next)
   }
  }
 }
 async function move(direction){
  if(moving||!controller.time)return;
  moving=true;
  const current=version,at=controller.time;
  try{
   let next=Math.floor(at)+direction*Number(step.value);
   if(step.value==='tick'||direction>0&&$('skipGap').checked){
    const skip=step.value!=='tick';
    const result=await get('replay-step?at='+(skip?next:at)+'&direction='+direction+'&skip='+skip);
    if(version!==current)return;
    if(!result.time){pause();notify('这个方向没有更多本机逐笔记录');return}
    next=result.time
   }
   await go(next)
  }catch{pause();notify('回放推进失败，请检查数据连接')}
  finally{moving=false}
 }
 async function tick(){
  const id=timer,started=performance.now();
  await move(1);
  if(id&&timer===id)timer=setTimeout(tick,Math.max(0,1000/Number($('replaySpeed').value)-(performance.now()-started)))
 }
 function exit(){
  pause();
  if(controller.time&&paper.order){paper.show(true);notify('请先平仓或撤单');return}
  if(controller.blind)blind(false);
  controller.trainingBook=null;
  controller.marker=null;$('locateExit').hidden=true;
  if(controller.time){paper.save();go(0)}
  bar.hidden=true;document.body.classList.remove('timelineOpen');
  $('replayMode').setAttribute('aria-expanded','false')
 }
 $('replayMode').onclick=()=>bar.hidden?open():controller.time?input.focus():exit();
 $('replayExit').onclick=exit;
 $('replayRecent').onclick=async()=>{
  pause();
  let data;
  try{data=await get('micro?after='+now()+'&end=0')}
  catch{notify('读取最近盘口失败');return}
  if(!bar.hidden&&data.latest){input.value=format(data.latest+1);track.load(data.latest+1)}
  else if(!bar.hidden)notify('暂无本机盘口记录')
 };
 $('replayGo').onclick=()=>{
  pause();input.max=format(now());
  if(input.reportValidity())go(Date.parse(input.value+'+08:00')/1000)
 };
 input.onfocus=pause;
 input.onchange=()=>{if(input.value)track.load(Date.parse(input.value+'+08:00')/1000)};
 $('resumeReplay').onclick=()=>{pause();const at=paper.last();if(at){input.value=format(at);go(at)}};
 $('practice').onclick=()=>{
  pause();input.max=format(now());
  if(!controller.time&&!paper.order&&!input.reportValidity())return;
  paper.toggle(controller.time||Date.parse(input.value+'+08:00')/1000)
 };
 controller.select=t=>{pause();if(bar.hidden)open();input.value=format(t);go(t)};
 controller.shortcut=e=>{
  if(!controller.time||e.target.closest('input,textarea,select,dialog,[contenteditable]'))return;
  if(e.code==='Space'){e.preventDefault();if(!e.repeat)play.click()}
  if(!pane&&e.view===window&&document.body.classList.contains('desktop')&&['ArrowLeft','ArrowRight'].includes(e.key)){
   e.preventDefault();pause();move(e.key==='ArrowLeft'?-1:1)
  }
 };
 document.addEventListener('keydown',controller.shortcut);
 input.onkeydown=e=>{if(e.key==='Enter')$('replayGo').click()};
 play.onclick=()=>{
  if(timer){pause();return}
  timer=setTimeout(tick,1000/Number($('replaySpeed').value));update()
 };
 for(const [id,d] of [['replayPrev',-1],['replayNext',1]])$(id).onclick=()=>{pause();move(d)};
 return controller
}

function deltaSize(tf,t){
 const d=t-S.reviewLoadedAt;
 return S.reviewLoadedAt&&S.loadedTF===tf&&S.history.length&&d>0&&d<=structureSeconds[tf]*8?
  Math.ceil(d/structureSeconds[tf])+2:1500
}
function preloadCandle(t){
 if(!S.review||S.page==='flow'||!S.reviewLoadedAt||S.review>=t)return;
 const size=deltaSize(S.tf,t);
 if(size<1500)S.nextCandle={t,tf:S.tf,size,promise:reviewCandles(S.tf,t,size).catch(()=>null)}
}
// history holds closed candles only. The last, partial candle is for display.
function reviewCandles(tf,t,size=1500){
 return get('replay?tf='+tf+'&end='+t+'&size='+size)
}
async function applyReview(t){
 const previous=S.review,tf=S.tf,size=deltaSize(S.tf,t),pending=S.nextCandle;
 S.nextCandle=null;
 if(!t&&!previous)return;
 const generation=S.serial=(S.serial||0)+1;
 ++requestNo;
 if(t!==previous&&$('studyCenter')?.open)$('studyCenter').close();
 S.reviewLoadedAt=null;S.review=t;S.cursor=t;finishDrawing();S.linkTime=null;
 document.body.classList.toggle('replaying',!!t);
 if(!previous||!t){
  resetPaging();S.pan=0;S.flowZoom=null;
  S.gold={};S.offset=0;S.history=[];S.rows=[];S.reviewMT=false;S.forming=null;S.reviewAsOf=null;
  if(typeof stopAutoAI==='function')stopAutoAI();
  resetPA();
  if(S.page==='brief'){switchPage('gold');return}
 }
 if(!t){
  clearDepth();layout();loadHistory();refreshDepth();return
 }
 if(S.page==='flow'){
  if(!previous||t<previous||t-previous>=3600){
   clearDepth()
  }
  if(!S.last)layout();
  if(S.flowZoom)S.flowZoom.first=null;
  await refreshDepth(!S.last);
  return
 }
 S.reviewMessage='';S.pan=0;
 if(!previous||t<previous||!S.history.length){
  S.history=[];S.forming=null;S.reviewAsOf=null;resetPA();layout()
 }
 try{
  const cached=pending?.tf===tf&&pending.t===t&&pending.size===size?await pending.promise:null;
  let data=cached||await reviewCandles(tf,t,size);
  if(generation!==S.serial)return;
  if(size<1500){
   const first=data.rows[0]?.[0];
   if(S.loadedSource!==data.source||data.offset!==S.offset||!first||!S.history.some(r=>r[0]===first))
    data=await reviewCandles(tf,t);
   else data.rows=S.history.filter(r=>r[0]<first).concat(data.rows).slice(-Math.max(1500,S.history.length))
  }
  const {rows,forming,asof,source,offset}=data;
  if(generation!==S.serial)return;
  S.loadedTF=tf;S.loadedSource=source;
  S.reviewMT=source==='mt5';S.offset=offset;S.history=rows;
  S.forming=forming;S.reviewAsOf=asof;S.reviewLoadedAt=t;
  if(!rows.length&&!forming)S.reviewMessage='该时点没有可用的 '+tf+' 行情'
 }catch{
  if(generation!==S.serial)return;
  S.history=[];S.forming=null;S.reviewAsOf=null;S.reviewMessage='历史行情读取失败，请重新跳转'
 }
 render()
}
window.applyReview=applyReview;
