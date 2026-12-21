'use strict';
const Lab=(()=>{
 const defaults={lower:false,show:false,page:'matrix',candles:true,count:3,frames:[5,15,60,240,1440],mode:'both',zones:false,fill:0,body:.6,gap:.12,age:100,limit:2,pa:true,price:false,target:70};
 const enabled=()=>['pa','analysis','gold'].includes(S.page);
 const active=()=>enabled()&&S.lab?.show&&!S.volumeOnly&&!document.body.classList.contains('mainOff');
 const storage=()=>'goldwatch.lab.'+S.page;
 const band=()=>$('labBand');
 const tf=m=>m===1440?'D1':m%60===0?'H'+m/60:'M'+m;
 const compatible=o=>o.frames.filter(m=>m*60>S.chartSeconds&&m*60%S.chartSeconds===0);
 let cache,lowerCache=null,lowerTimer;
 function lowerRows(model){
  const o=S.lab;
  if(!o.lower||model.pa)return [];
  const wanted=Object.keys(structureSeconds).filter(k=>structureSeconds[k]<S.chartSeconds);
  if(!wanted.length)return [];
  const replay=!!S.review,mt=!replay&&!!S.gold.rows?.length;
  const last=S.rows[model.end-1],atTail=model.end===S.rows.length;
  const end=atTail&&replay?S.review:atTail&&mt?S.now:last[0]+S.chartSeconds;
  const key=[S.chartSeconds,end,mt,replay,S.offset,o.target,o.mode].join('/');
  if(lowerCache?.key!==key){
   clearTimeout(lowerTimer);
   const entry=lowerCache={key,rows:wanted.map(k=>({m:structureSeconds[k]/60,metrics:[],zones:[],lower:true}))};
   lowerTimer=setTimeout(async()=>{
    await Promise.all(wanted.map(async(t,i)=>{
     const sec=structureSeconds[t];
     try{
      const result=replay?await reviewCandles(t,end,240):await get(mt?'state?tf='+t:'bars?tf='+t+'&size=240&until='+Math.floor(end-sec));
      const rows=mt?(result.gold?.rows||[]).map(r=>[r[0]-(S.offset||0),...r.slice(1)]):result.rows;
      const done=(mt?rows.slice(0,-1):rows).filter(r=>r[0]+sec<=end).slice(-240);
      const forming=replay?result.forming:mt?rows.at(-1):null;
      const fresh=done.length&&end-done.at(-1)[0]<2*sec;
      if(!fresh&&!forming)return;
      const item=entry.rows[i];
      item.metrics=LabMath.metrics(done);item.target=LabMath.inverse(done,o.target);
      if(o.mode!=='confirmed'&&forming&&forming[0]<=end&&forming[0]+sec>end)item.live=LabMath.metrics([...done,forming])
     }catch{/* Keep this row empty when its own archive is unavailable. */}
    }));
    if(lowerCache===entry&&active()&&cache&&!cache.pa){
     band()._model=null;showPanel(cache)
    }
   },180)
  }
  return lowerCache.rows
 }
 function save(){
  try{localStorage.setItem(storage(),JSON.stringify(S.lab))}catch{notify('无法保存多周期设置')}
  cache=null;band().replaceChildren();
  $('labToggle')?.classList.toggle('on',S.lab.show);
  $('work').applyLayout?.();draw()
 }
 function controls(btn){
  if(!S.lab||S.labPage!==S.page){
   let value;
   try{value=JSON.parse(localStorage.getItem(storage()))}catch{}
   S.lab={...defaults,...value};S.labPage=S.page;cache=null
  }
  const toggle=document.createElement('button'),research=document.createElement('button');
  toggle.id='labToggle';toggle.textContent='多周期';toggle.title='多周期矩阵、大周期投影与 PA 推演';
  toggle.classList.toggle('on',S.lab.show);
  toggle.onclick=()=>{S.lab.show=!S.lab.show;save()};
  research.id='labResearch';research.textContent='研究';research.title='历史信号、因子、回测、优化、相似走势与复盘';
  research.onclick=()=>Studies.open('research');
  btn.after(toggle,research);
  band().onclick=e=>{
   const k=e.target.closest('button')?.dataset.lab;
   if(!k)return;
   if(k==='settings')return Studies.open('context');
   if(k==='hide')S.lab.show=false;
   else if(k==='matrix'||k==='action')S.lab.page=k;
   else if(k==='zones'||k==='candles')S.lab[k]=!S.lab[k];
   else if(k.startsWith('goto')){
    const m=+k.slice(4),native=Object.keys(structureSeconds).find(t=>structureSeconds[t]===m*60);
    if(native)$('tools').querySelector('[data-c="'+native+'"]').click();
    return
   }
   save()
  }
 }
 function height(){
  band().hidden=!active();
  return active()?' min(145px,22%)':''
 }
 function settings(el){
  const o=S.lab;
  const check=(key,name)=>'<label><input type="checkbox" name="'+key+'" '+(o[key]?'checked':'')+'> '+name+'</label>';
  const input=(key,name,lo,hi,step=1)=>'<label>'+name+'<input required type="number" min="'+lo+'" max="'+hi+'" step="'+step+'" name="'+key+'" value="'+o[key]+'"></label>';
  const select=(k,name,list)=>'<label>'+name+'<select name="'+k+'">'+list.map(([v,t])=>'<option value="'+v+'" '+(v===o[k]?'selected':'')+'>'+t+'</option>').join('')+'</select></label>';
  el.innerHTML='<form id="labOptions"><h3>多周期与 PA　'+check('show','显示研判栏')+'</h3><div class="labChecks">'+
   [5,15,30,60,120,240,360,720,1440].map(m=>'<label><input type="checkbox" name="frames" value="'+m+'" '+(o.frames.includes(m)?'checked':'')+'> '+tf(m)+'</label>').join('')+'</div>'+
   '<p>高周期按已加载数据聚合，限本周期的整数倍。可额外读取原生小周期供矩阵查看。切换周期后自动过滤，短历史可能不足以预热。</p>'+
   '<div class="studyFields">'+select('mode','矩阵与投影',[['confirmed','仅确认'],['live','最新形成'],['both','确认 ＋ 形成']])+input('count','右侧每组 K 线',1,5)+input('target','RSI 14 反推目标',1,99)+
   select('fill','FVG 移除条件',[[0,'首次触及'],[25,'回补 25%'],[50,'回补 50%'],[100,'完全回补']])+input('gap','最小缺口 × ATR',0,5,.01)+input('body','中棒实体 × ATR',0,5,.01)+input('age','保留周期根数',5,500)+input('limit','各周期最多区域',1,5)+'</div>'+
   '<div class="labChecks">'+check('lower','补充小周期矩阵')+check('candles','右侧投影')+check('zones','多周期 FVG')+check('price','RSI 反推价线')+check('pa','PA 分段和关键棒')+'</div>'+
   '<p>投影采用各组独立纵轴，虚线框为形成棒。缺口和 PA 仅在收盘确认。结构分析中原有 FVG 仍按首触移除。反推价使用已收盘的 RSI 平滑数据，表示下一根达到目标所需的收盘价。</p>'+
   '<footer><button class="primary">应用设置</button></footer></form>';
  $('labOptions').onsubmit=e=>{
   e.preventDefault();const form=new FormData(e.target),next={...o};
   for(const k of Object.keys(defaults))if(k!=='page')next[k]=k==='frames'?form.getAll(k).map(Number):typeof defaults[k]==='boolean'?form.has(k):k==='mode'?form.get(k):+form.get(k);
   S.lab=next;$('studyCenter').close();save()
  }
 }
 function snapshot(axis){
  const o=S.lab,seconds=S.chartSeconds;
  if(cache?.rows===S.rows&&cache.end===axis.end)return cache;
  const base=S.rows.slice(Math.max(0,axis.end-6000),axis.end);
  const cutoff=base.at(-1)[0]+(axis.forming?0:seconds),closed=axis.forming?base.slice(0,-1):base;
  const groups=[seconds/60,...compatible(o)].map(m=>{
   const step=m*60,rows=step===seconds?base:StudyMath.aggregate(base,step,S.offset||0);
   const forming=rows.at(-1)[0]+step>cutoff,done=forming?rows.slice(0,-1):rows;
   const now=forming&&o.mode!=='confirmed'?rows:done;
   const zones=o.zones?LabMath.gaps(done,closed,step,seconds,o):[];
   return {m,step,done,now,forming:now!==done,metrics:LabMath.metrics(done),live:forming&&o.mode!=='confirmed'?LabMath.metrics(rows):null,
    target:LabMath.inverse(done,o.target),zones}
  });
  const pa=o.page==='action'?LabMath.action(closed):null;
  return cache={groups,rows:S.rows,end:axis.end,pa,baseIndex:axis.end-base.length,closed}
 }
 function showPanel(model){
  if(band()._model===model&&band().firstChild)return;
  band()._model=model;
  const o=S.lab,{groups,pa,closed}=model;
  const button=(k,label,on=false)=>'<button data-lab="'+k+'" class="'+(on?'on':'')+'">'+label+'</button>';
  const side=button('matrix','周期矩阵',!pa)+button('action','PA 推演',!!pa)+button('candles','投影',o.candles)+button('zones','FVG',o.zones)+button('settings','设置')+button('hide','收起');
  const fmtVal=(v,i)=>Number.isFinite(v)?fmt(v,i===3?3:2):'…';
  let html='';
  if(!pa){
   const pair=(g,i)=>{
    const a=g.metrics[i],b=g.live?.[i],v=g.live&&o.mode==='live'?b:a;
    return '<td class="'+(i===5?(v>0?'labUp':v<0?'labDown':''):'')+'">'+fmtVal(v,i)+(g.live&&o.mode==='both'?'<em> / '+fmtVal(b,i)+'</em>':'')+'</td>'
   };
   html='<table><thead><tr><th>周期</th><th>收盘价'+(o.mode==='both'?' / <em>形成</em>':o.mode==='live'?' · 最新':' · 确认')+'</th><th>RSI 14</th><th>ADX 14</th><th>ER 20</th><th>ATR 14</th><th>距 EMA20</th><th>RSI '+o.target+' 反推价</th><th>FVG</th></tr></thead><tbody>'+
    [...lowerRows(model),...groups].map(g=>'<tr><td>'+button('goto'+g.m,tf(g.m))+'</td>'+[0,1,2,3,4,5].map(i=>pair(g,i)).join('')+'<td>'+px(g.target)+'</td><td>'+(g.lower?'—':!o.zones?'关':g.zones.map(z=>(z.up?'↑':'↓')+Math.floor(z.depth*100)+'%').join(' ')||'—')+'</td></tr>').join('')+'</tbody></table>'
  }else{
   const card=(name,body)=>'<div><b>'+name+'</b>'+body+'</div>';
   html='<div class="paCards">'+card('当前阶段 · '+(pa.segments.at(-1)?.state||'等待数据'),pa.segments.slice(-4).map(s=>s.state).join(' → ')+'<br>突破近 12 根边界，实体 ≥ 0.45 ATR。<br>信 · 信号　触 · 触发　续 · 跟进　失 · 失效')+
    pa.scenarios.map(s=>card(s.dir>0?'多头 · '+s.status:'空头 · '+s.status,'边界 '+px(s.bound)+'<br>收盘'+(s.dir>0?'高于 ':'低于 ')+px(s.trigger)+' 后看同向跟进<br>收回边界内失效')).join('')+
    card('关键棒 · 最近三次',pa.events.slice(-3).reverse().map(e=>hh(closed[e.i][0])+(e.signal>0?' ↑ ':' ↓ ')+px(e.level)+'　'+e.state).join('<br>')||'尚无确认信号')+'</div>'
  }
  const output='<div class="labTabs">'+side+'</div><div class="labScroll">'+html+'</div>';
  if(band()._data!==output||!band().firstChild){
   const old=band().lastElementChild,top=old?.scrollTop||0,left=old?.scrollLeft||0;
   band().innerHTML=band()._data=output;
   band().lastElementChild.scrollTo(left,top)
  }
 }
 function space(width){
  if(!active()||!S.lab.candles)return 0;
  const size=42+S.lab.count*12;
  return size*Math.min(compatible(S.lab).length,Math.floor(width*.36/size))
 }
 function project(ctx,axis,groups,width){
  const {c,line,box,text,light}=ctx,o=S.lab,size=42+o.count*12;
  const top=axis.top,bot=axis.bottom;
  if(!width||bot-top<90)return;
  const clock=axis.end===S.rows.length?(S.review||S.now):null;
  groups.slice(1,1+width/size).forEach((g,k)=>{
   const bars=g.now.slice(-o.count),left=axis.right-width+k*size;
   const mid=left+size/2,high=Math.max(...bars.map(r=>r[2])),low=Math.min(...bars.map(r=>r[3]));
   const inset=bot-top>=150?43:25;
   const y=v=>top+inset+(high-v)/Math.max(.01,high-low)*(bot-top-2*inset);
   box(left,top,size,bot-top,light?'#f4f7fb':'#111e2d');line(left,top,left,bot,GRID);
   text(tf(g.m),mid,top+11,light?'#985d17':GOLD,'center',11);
   if(inset>30&&bars.length){
    text(px(high),mid,top+28,INK,'center',10);
    text(px(low),mid,bot-28,INK,'center',10)
   }
   bars.forEach((r,j)=>{
    const x=mid+(j-(bars.length-1)/2)*12,col=r[4]>=r[1]?'#11b796':'#f25b70';
    line(x,y(r[2]),x,y(r[3]),col,1.2);
    const py=Math.min(y(r[1]),y(r[4])),h=Math.max(1,Math.abs(y(r[1])-y(r[4])));
    if(g.forming&&j===bars.length-1){
     c.save();c.strokeStyle=col;c.setLineDash([3,2]);c.strokeRect(x-4,py,8,h);c.restore()
    }else box(x-4,py,8,h,col)
   });
   const t=bars.at(-1)?.[0]+g.step-clock;
   const remain=[Math.floor(t/3600),Math.floor(t/60)%60,Math.floor(t)%60].map(n=>String(n).padStart(2,'0')).join(':');
   text(!bars.length?'无数据':g.forming?(clock&&t>=0&&t<=g.step?remain:'形成'):'已确认',mid,bot-11,INK,'center',10)
  })
 }
 function paint(ctx,axis,y,width){
  if(!active())return;
  const data=snapshot(axis),{groups,pa,baseIndex,closed}=data,{c,text,line,box,light}=ctx;
  showPanel(data);
  const x=i=>axis.x(i+baseIndex-axis.start),right=axis.right-width,top=axis.top,bot=axis.bottom;
  c.save();c.beginPath();c.rect(0,top,right,bot-top);c.clip();
  let labels=[];
  function level(v,title,col){
   const h=y(v);
   if(h<top+7||h>bot-9||labels.some(t=>Math.abs(h-t)<15))return;
   labels.push(h);box(4,h-7,118,14,light?'#ffffffea':'#0b1726eb');text(title,9,h,col,'left',10)
  }
  for(const g of groups){
   for(const z of g.zones){
    const idx=closed.findIndex(r=>r[0]>=z.time),left=Math.max(0,x(idx<0?closed.length:idx));if(left>=right)continue;
    const col=z.up?'#0ba889':'#ee526c';
    box(left,y(z.top),right-left,y(z.bottom)-y(z.top),col+'20');
    line(left,y(z.top),right,y(z.top),col+'85',1,[4,4]);line(left,y(z.bottom),right,y(z.bottom),col+'85',1,[4,4]);
    level((z.top+z.bottom)/2,tf(g.m)+' FVG '+(z.up?'↑ ':'↓ ')+Math.floor(z.depth*100)+'%',col)
   }
  }
  const price=groups[0].target;
  if(S.lab.price&&Number.isFinite(price)){
   const col=light?'#7551bb':'#bf9bff';
   line(0,y(price),right,y(price),col,1,[3,4]);level(price,'RSI '+S.lab.target+' · '+px(price),col)
  }
  if(pa&&S.lab.pa){
   for(const s of pa.segments){
    const left=Math.max(0,x(s.from)-axis.dx/2),end=x(s.to)+axis.dx/2;if(end<=left)continue;
    const col=s.dir>0?'#10b699':s.dir<0?'#ee5769':'#cb9229';
    box(left,bot-15,end-left,14,col+'28');box(left,bot-2,end-left,2,col);
    if(end-left>58)text(s.state,(left+end)/2,bot-9,col,'center',10)
   }
   let last=-200;
   for(const e of pa.events.slice(-20)){
    if(x(e.i)<0||x(e.i)-last<55)continue;
    last=x(e.i);
    const marks=[[e.i,'信'],[e.entry,'触'],[e.follow,'续'],[e.stop,'失']].filter(([i])=>i!=null);
    let prev;
    for(const [i,l] of marks){
     const v=y(closed[i][e.signal>0?2:3]);
     let h=clamp(v-e.signal*(15+(i%2)*17),top+8,bot-30);
     if(prev&&Math.abs(prev[1]-h)<16&&Math.abs(prev[0]-x(i))<16)h=prev[1]+(prev[1]>(top+bot)/2?-18:18);
     const col=l==='失'?'#da9537':e.signal>0?'#0ba889':'#ed5565';
     if(prev)line(prev[0],prev[1],x(i),h,col,1,[2,3]);
     line(x(i),v,x(i),h,col);box(x(i)-7,h-7,14,14,col);text(l,x(i),h,'white','center',10);prev=[x(i),h]
    }
   }
  }
  c.restore();project(ctx,axis,groups,width)
 }
 function download(file,data){
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:'text/plain;charset=utf-8'}));a.download=file;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
 }
 return {controls,height,settings,space,paint,download}
})();
