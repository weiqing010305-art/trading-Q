'use strict';
const LabMath=(()=>{
 const ok=Number.isFinite;
 const mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null;
 const line=(rows,kind,n=14)=>StudyMath.calc(rows,{kind,n,signal:n,source:'4'})[0];
 function inverse(rows,target,n=14){
  if(rows.length<=n||!(target>0&&target<100))return null;
  const d=rows.slice(1).map((r,i)=>r[4]-rows[i][4]);
  const avg=sign=>StudyMath.smooth(d.map(x=>Math.max(0,x*sign)),n,'RMA').at(-1);
  const u=avg(1),v=avg(-1),ratio=target/(100-target);
  if(!u&&!v)return null;
  const delta=ratio*v-u;
  const price=rows.at(-1)[4]+(n-1)*(delta>=0?delta:delta/ratio);
  return price>0?price:null
 }
 function metrics(rows){
  if(!rows.length)return [];
  const price=rows.at(-1)[4],last=(k,n)=>line(rows,k,n).at(-1);
  return [price,last('RSI'),last('ADX'),last('ER',20),last('ATR'),rows.length>=20?price-last('EMA',20):null]
 }
 // Formation is confirmed at the end of the third candle. Track mitigation on smaller bars.
 function gaps(higher,base,step,seconds,opt){
  const atr=line(higher,'ATR'),zones=[];
  for(let i=Math.max(15,higher.length-opt.age);i<higher.length;i++){
   const a=higher[i-2],b=higher[i-1],c=higher[i],up=b[4]>b[1];
   const top=up?c[3]:a[3],bottom=up?a[2]:c[2],range=top-bottom;
   if(!(range>0&&range>=atr[i-2]*opt.gap&&Math.abs(b[4]-b[1])>=atr[i-2]*opt.body))continue;
   const time=c[0]+step;
   let depth=0,touched=false,done=false;
   for(let j=base.length-1;j>=0&&base[j][0]>=time;j--){
    const fill=(up?top-base[j][3]:base[j][2]-bottom)/range;
    if(fill>=0)touched=true;
    depth=Math.max(depth,fill);
    if(touched&&depth*100+1e-8>=opt.fill){done=true;break}
   }
   if(!done)zones.push({time,top,bottom,up,depth,touched,step})
  }
  return zones.slice(-opt.limit)
 }
 // State is assigned once, using only the prefix ending at i.
 function action(rows){
  const atr=line(rows,'ATR'),er=line(rows,'ER',12),segments=[],events=[];
  let current;
  for(let i=14;i<rows.length;i++){
   const bar=rows[i],prior=rows.slice(i-12,i);
   const high=Math.max(...prior.map(r=>r[2])),low=Math.min(...prior.map(r=>r[3]));
   const dir=bar[4]>=rows[i-12][4]?1:-1,side=dir>0?'上涨':'下跌';
   const state=er[i]<.24?'震荡区间':er[i]<.48?'宽幅'+side:er[i]<.72?'窄幅'+side:'急速'+side;
   if(!current||state!==current.state){
    current={from:i,to:i,state,dir:er[i]<.24?0:dir};segments.push(current)
   }else current.to=i;
   const signal=bar[4]>high?1:bar[4]<low?-1:0;
   if(!signal||signal*(bar[4]-bar[1])<.45*atr[i-1])continue;
   const level=signal>0?high:low,trigger=bar[signal>0?2:3];
   const e={i,signal,level,trigger,state:'待触发'};
   for(let j=i+1;j<=i+3&&j<rows.length;j++){
    const close=rows[j][4];
    if(signal*(close-level)<=0){e.state='回到区间';e.stop=j;break}
    if(e.entry==null&&signal*(close-trigger)>0){e.entry=j;e.state='待跟进'}
    else if(e.entry!=null&&signal*(close-rows[e.entry][4])>0){e.follow=j;e.state='跟进确认';break}
    if(j===i+3)e.state=e.entry==null?'未触发':'跟进不足'
   }
   events.push(e)
  }
  const prev=rows.slice(-13,-1),last=rows.at(-1);
  const scenarios=prev.length<12?[]:[1,-1].map(dir=>{
   const level=dir>0?Math.max(...prev.map(b=>b[2])):Math.min(...prev.map(b=>b[3]));
   const event=events.findLast(e=>e.signal===dir&&e.i>=rows.length-4&&!e.stop);
   const status=event?.state||(dir*(last[4]-level)>0?'突破偏弱':dir*(last[dir>0?2:3]-level)>0?'试探收回':'等待突破');
   return {dir,bound:event?.level??level,trigger:event?.trigger??level,status}
  });
  return {segments,events,scenarios}
 }
 function correlation(x,y){
  const a=mean(x),b=mean(y);let xx=0,yy=0,xy=0;
  for(let i=0;i<x.length;i++){
   const dx=x[i]-a,dy=y[i]-b;
   xx+=dx*dx;yy+=dy*dy;xy+=dx*dy
  }
  return xx&&yy?xy/Math.sqrt(xx*yy):null
 }
 const change=(rows,i,n)=>100*(rows[i+n][4]/rows[i][4]-1);
 function similar(rows,n,h){
  const path=rows.map(r=>r[4]),sample=path.slice(-n),rank=[],out=[];
  for(let i=n-1;i+h<rows.length-n;i++){
   const score=correlation(path.slice(i-n+1,i+1),sample);
   if(ok(score))rank.push({i,score,ret:change(rows,i,h)})
  }
  for(const r of rank.sort((a,b)=>b.score-a.score)){
   if(out.every(b=>Math.abs(r.i-b.i)>=n+h))out.push(r);
   if(out.length===8)break
  }
  return out
 }
 function factor(rows,values,h){
  const points=[];
  for(let i=0;i+h<rows.length;i++)if(ok(values[i]))points.push([values[i],change(rows,i,h)]);
  points.sort((a,b)=>a[0]-b[0]);
  const bands=Array.from({length:5},(_,i)=>{
   const chunk=points.slice(Math.floor(points.length*i/5),Math.floor(points.length*(i+1)/5));
   return {n:chunk.length,lo:chunk[0]?.[0],hi:chunk.at(-1)?.[0],ret:mean(chunk.map(p=>p[1])),positive:mean(chunk.map(p=>Number(p[1]>0)))}
  });
  return {n:points.length,ic:correlation(points.map(p=>p[0]),points.map(p=>p[1])),bands}
 }
 function crossings(values,op,threshold){
  const rule={conditions:[{left:'x',right:'number',value:threshold,op}]};
  return signals(rule,{x:values},values.length)
 }
 function signals(rule,values,length){
  const out=[];let last=false;
  for(let i=0;i<length;i++){
   const match=StudyMath.matches(rule,values,i);
   if(match&&!last)out.push(i);
   last=match
  }
  return out
 }
 function forward(rows,events,h,dir){
  const obs=[];
  for(const i of events)if(i+h<rows.length){
   const base=rows[i][4],next=rows.slice(i+1,i+h+1);
   const moves=next.flatMap(r=>[dir*(r[2]-base),dir*(r[3]-base)]);
   obs.push({i,ret:dir*change(rows,i,h),mfe:Math.max(0,...moves),mae:Math.min(0,...moves)})
  }
  return {obs,win:mean(obs.map(o=>+(o.ret>0))),avg:mean(obs.map(o=>o.ret)),mfe:mean(obs.map(o=>o.mfe)),mae:mean(obs.map(o=>o.mae))}
 }
 function backtest(rows,events,opt,start=0,end=rows.length){
  const {dir,h,cost,sl,tp}=opt,orders=[],curve=[0];
  let exit=-1,net=0,peak=0,dd=0;
  for(const signal of events){
   if(signal<start||signal<exit||signal+1>=end)continue;
   const i=signal+1,entry=rows[i][1];
   let reason='到期',price;
   for(let j=i;j<=Math.min(signal+h,end-1);j++){
    exit=j;
    const [,o,high,low,c]=rows[j],move=dir*(o-entry);
    price=c;
    if(sl&&move<=-sl){price=o;reason='跳空止损';break}
    if(tp&&move>=tp){price=o;reason='跳空止盈';break}
    if(sl&&dir*((dir>0?low:high)-entry)<=-sl){price=entry-dir*sl;reason='止损';break}
    if(tp&&dir*((dir>0?high:low)-entry)>=tp){price=entry+dir*tp;reason='止盈';break}
    if(j===end-1&&j<signal+h)reason='区间末'
   }
   const pnl=dir*(price-entry)-cost;
   net+=pnl;peak=Math.max(net,peak);dd=Math.max(dd,peak-net);
   curve.push(net);orders.push({signal,i,entry,exit,price,pnl,reason})
  }
  return {orders,net,dd,curve,win:mean(orders.map(o=>+(o.pnl>0))),avg:mean(orders.map(o=>o.pnl))}
 }
 function optimize(rows,values,opt){
  const split=Math.floor(rows.length*opt.train/100),rank=[];
  const periods=opt.tune==='hold';
  const events=periods?opt.events:null;
  for(let k=0;k<100;k++){
   const x=+(opt.min+k*opt.step).toFixed(8);if(x>opt.max)break;
   const p=periods?{...opt,h:x}:opt;
   const trades=events||crossings(values,opt.op,x);
   const train=backtest(rows,trades,p,0,split);
   if(train.orders.length>=opt.samples)rank.push({x,n:train.orders.length,net:train.net,dd:train.dd,score:train.net-train.dd})
  }
  rank.sort((a,b)=>b.score-a.score||a.dd-b.dd||a.x-b.x);
  const winner=rank[0];
  const test=winner?backtest(rows,events||crossings(values,opt.op,winner.x),periods?{...opt,h:winner.x}:opt,split):null;
  return {rank,test,split}
 }
 return {line,metrics,inverse,gaps,action,similar,mean,correlation,factor,crossings,signals,forward,backtest,optimize}
})();
