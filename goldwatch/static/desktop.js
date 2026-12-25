'use strict';
function coverageTrack(ctrl,input){
 const scrub=$('scrub'),span=$('coverSpan'),tracks=$('tracks');
 let start=0,end=0,current=0,data,drag=false;
 const label=t=>dt(t).slice(5,16);
 const fmtInput=t=>calendarTime(t).slice(0,19).replace(' ','T');
 async function load(t,from){
  if(!Number.isFinite(t))return;
  const id=++current,len=+span.value;
  start=from??(Math.floor((t+28800)/len)*len-28800);
  end=start+len;
  scrub.min=start;scrub.max=end;scrub.value=t;
  $('coverStart').textContent=label(start);$('coverEnd').textContent=label(end);
  data=null;
  const lanes=tracks.querySelectorAll('i');
  lanes.forEach(l=>l.replaceChildren());
  $('coverInfo').textContent='读取中';
  try{
   const result=await get('coverage?start='+start+'&span='+len);
   if(id!==current)return;
   data=result;
   $('coverInfo').textContent='数据 · UTC'+(data.offset>=0?'+':'')+data.offset/3600+(data.measured?'':' 估');
   lanes.forEach((lane,k)=>{
    let first=-1;
    [...data.flags,0].forEach((v,i)=>{
     if(v&(1<<k)){if(first<0)first=i}
     else if(first>=0){
      const bar=document.createElement('b');
      bar.style.left=100*first/data.flags.length+'%';
      bar.style.width=100*(i-first)/data.flags.length+'%';
      lane.append(bar);first=-1
     }
    })
   })
  }catch{if(id===current)$('coverInfo').textContent='数据 · 重试'}
 }
 function position(t){
  if(drag)return;
  if(t<start||t>end)load(t);
  else scrub.value=t
 }
 span.onchange=()=>load(ctrl.time||+scrub.value);
 for(const [name,dir] of [['coverLeft',-1],['coverRight',1]])$(name).onclick=()=>{
  ctrl.pause();const from=start+dir*Number(span.value);
  load(from,from)
 };
 function tip(t){
  const index=clamp(Math.floor((t-start)/(end-start)*144),0,143);
  const names=['K 线','逐笔','盘口'].filter((_,j)=>data?.flags[index]&(1<<j));
  return dt(t).slice(0,19)+' · 本格有记录的类型 '+(names.join(' / ')||'无')
 }
 scrub.onpointermove=e=>{scrub.title=tip(start+(end-start)*e.offsetX/scrub.clientWidth)};
 scrub.oninput=()=>{drag=true;ctrl.pause();input.value=fmtInput(+scrub.value);$('replayClock').textContent=tip(+scrub.value)};
 scrub.onchange=()=>{drag=false;ctrl.select(+scrub.value)};
 $('coverInfo').onclick=()=>{
  ctrl.pause();
  if(!data){load(+scrub.value);return}
  dialog('回放数据 · 北京时间','<p>时间轴从上至下为 K 线、逐笔报价和盘口快照。每格 '+(+span.value/144)+' 秒，有记录即着色，格内可能有间断。空白表示本次未检出数据。</p>'+
   '<p>券商时间相对 UTC 偏移 '+data.offset/3600+' 小时（范围中点，'+(data.measured?'当天测得':'按最近校准值估算，跨季可能偏差')+'）。伦敦和纽约时段按当地夏令时调整。</p>'+
   '<p>本机行情库 '+data.mb+' MB · 逐笔保留 30 天。延长盘口保存期限会增加磁盘占用，无法补回已丢失的记录。</p>'+
   '<div class="line">盘口保存期限 <select id="keepBook">'+[7,30,90].map(n=>'<option value="'+n+'">'+n+' 天</option>').join('')+'</select><button id="keepSave" class="on">保存</button></div>');
  $('keepBook').value=data.days;
  $('keepSave').onclick=async()=>{
   const days=+$('keepBook').value;
   if(days<data.days&&!confirm('缩短期限后，下次清理将永久删除更早的盘口记录。确认缩短？'))return;
   try{
    const r=await fetch('/api/depth-days?days='+days,{method:'POST'});
    if(!r.ok)throw Error();
    $('modal').close();notify('已保存盘口期限');load(+scrub.value)
   }catch{notify('保存失败')}
  }
 };
 return {load,position}
}
function chartContext(e){
 if(S.draw||S.measure){finishDrawing();draw();return}
 const p=dragPoint(e),a=S.axis,host=pane?parent:window;
 if(!a||p.x>a.right||p.y<a.top||p.y>a.bottom)return;
 const point={time:S.rows[a.start+a.indexAt(p.x)][0],price:+S.valueAt(p.y).toFixed(2)};
 const hit=hitDrawing(p),item=notebook().items[hit?.index],menu=$('drawingMenu');
 const editable=item&&!item.locked;
 const button=(id,name)=>'<button data-act="'+id+'">'+name+'</button>';
 menu.innerHTML='<strong>'+dt(point.time).slice(5,16)+'　'+px(point.price)+'</strong>'+
 (item?button('lock',item.locked?'解锁标记':'锁定标记')+button('hide','隐藏此标记')+
 (editable?'<div class="penStyle"><input type="color" id="lineColor" aria-label="线条颜色"><select id="lineWidth" aria-label="线宽">'+[1,2,3,4].map(n=>'<option value="'+n+'">'+n+' px</option>').join('')+'</select></div>'+button('remove','删除标记'):''):'')+
 (S.review&&reviewHost().paper.ready?button('buyAt','模拟买入挂单…')+button('sellAt','模拟卖出挂单…'):'')+
 button('level','添加水平线')+button('replay','从这根 K 线回放')+
 (S.review?button('note','添加复盘笔记'):button('alarm',S.instrument?'设置收盘价预警':'设置到价提醒'))+
 button('copy','复制价格')+button('help','快捷键');
 function patch(changes){
  editDrawing('edit',notebook().items.map((o,i)=>i===hit.index?{...o,...changes}:o))
 }
 if(editable){
  $('lineColor').value=item.color||'#e6af59';$('lineWidth').value=item.width||2;
  $('lineColor').onchange=()=>patch({color:$('lineColor').value});
  $('lineWidth').onchange=()=>patch({width:+$('lineWidth').value})
 }
 menu.onclick=async ev=>{
  const act=ev.target.dataset.act;
  if(!act)return;
  menu.hidePopover();
  if(act==='buyAt'||act==='sellAt')reviewHost().paper.draft(point.price,act==='buyAt'?1:-1);
  if(act==='level')editDrawing('add',[...notebook().items,{a:point,b:point,kind:'level',cutoff:S.review||0}]);
  if(act==='replay')S.instrument?instrumentReplay(point.time):reviewHost().select(point.time);
  if(act==='note')reviewHost().paper.note(point.time,point.price);
  if(act==='alarm'){
   host.document.getElementById(S.instrument?'openWatch':'alarm').click();
   const input=host.document.querySelector(S.instrument?'#watchAdd input[name=price]':'#target');
   if(input)input.value=point.price
  }
  if(act==='copy')try{await navigator.clipboard.writeText(point.price.toFixed(2));notify('已复制价格')}catch{notify('无法访问剪贴板')}
  if(act==='help')dialog('图表快捷键','<p>空格　播放或暂停回放<br>← / →　上一步 / 下一步<br>Ctrl + Z　撤销画线<br>Ctrl + Shift + Z　重做<br>Esc　取消绘图或拖动<br>双击标题栏　最大化或还原<br>Shift + 点击模块　新开同类窗口</p>');
  if(act==='lock')patch({locked:!item.locked});
  if(act==='hide')patch({hidden:true});
  if(act==='remove'&&editable)editDrawing('remove',notebook().items.filter((_,i)=>i!==hit.index))
 };
 menu.style.cssText='left:'+clamp(e.clientX,4,innerWidth-220)+'px;top:4px;max-height:'+(innerHeight-8)+'px;overflow:auto';
 menu.showPopover();
 menu.style.top=clamp(e.clientY,4,innerHeight-menu.offsetHeight-4)+'px'
}
function startEdit(e){
 const p=dragPoint(e),paper=reviewHost()?.paper;
 if(S.review&&paper?.order){
  const target=orderHandle(p);
  if(target){
   reviewHost().pause();S.edit={ticket:paper.order.id,fromEntry:target.field==='entry',field:target.field,startPrice:target.price,startY:p.y};e.target.setPointerCapture(e.pointerId);return true
  }
 }
 const hit=hitDrawing(p),item=notebook().items[hit?.index];
 if(!item||item.locked)return false;
 if(S.review)reviewHost().pause();
 const a=S.axis,bar=barForTime(S.rows,item.a.time,(S.chartSeconds||structureSeconds[S.tf])),last=barForTime(S.rows,item.b?.time||item.a.time,(S.chartSeconds||structureSeconds[S.tf]));
 const near=(i,v)=>Math.hypot(p.x-a.x(i-a.start),p.y-(a.top+(a.max-v.price)/(a.max-a.min)*(a.bottom-a.top)))<11;
 const end=item.kind==='level'?null:near(bar,item.a)?'a':near(last,item.b)?'b':null;
 S.edit={index:hit.index,item,bar,last,end,p};e.target.setPointerCapture(e.pointerId);return true
}
function moveEdit(e){
 const edit=S.edit,p=dragPoint(e);
 if(edit.field){
  // Drag from the actual price, even when its label was displaced to avoid a neighbour.
  const price=edit.startPrice+(S.valueAt(p.y)-S.valueAt(edit.startY));
  edit.price=+clamp(price,S.axis.min,S.axis.max).toFixed(2);
  if(edit.fromEntry){
   const o=reviewHost().paper.order;
   if(!o||o.id!==edit.ticket)return;
   edit.field=o.dir*(edit.price-o.entry)>0?'tp':'sl'
  }
  draw();return
 }
 const pt=drawingPoint(p);
 if(!pt)return;
 const {item,bar,last,end}=edit;
 const diff=S.valueAt(p.y)-S.valueAt(edit.p.y);
 const shift=clamp(Math.round((p.x-edit.p.x)/S.axis.dx),-Math.min(bar,last),S.rows.length-1-Math.max(bar,last));
 const move=(i,v)=>({time:S.rows[i+shift]?.[0]??v.time,price:+(v.price+diff).toFixed(2)});
 edit.preview=end?{...item,[end]:pt}:{...item,a:move(bar,item.a),b:move(last,item.b||item.a)};
 draw()
}
function finishEdit(type){
 const edit=S.edit;S.edit=null;
 if(type==='pointerup'){
  if(edit.field&&edit.price&&(!edit.fromEntry||edit.price!==edit.startPrice))reviewHost().paper.protect(edit.field,edit.price,edit.ticket);
  if(edit.preview)editDrawing('move',notebook().items.map((o,i)=>i===edit.index?edit.preview:o))
 }
 draw()
}
