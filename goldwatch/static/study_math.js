'use strict';
// Rows are [open time, O, H, L, C, tick count, real volume]. Null means unavailable.
const StudyMath=(()=>{
 const finite=Number.isFinite;
 const day=r=>Math.floor((r[0]+28800)/86400);
 function rolling(values,n,fn){
  let start=0;
  return values.map((v,i)=>{
   if(!finite(v))start=i+1;
   return i-start+1>=n?fn(values.slice(i-n+1,i+1),i):null
  })
 }
 const sum=a=>a.reduce((s,v)=>s+v,0),mean=a=>sum(a)/a.length;
 const std=a=>{const m=mean(a);return Math.sqrt(mean(a.map(v=>(v-m)**2)))};
 const high=a=>Math.max(...a),low=a=>Math.min(...a);
 const diff=a=>a.map((v,i)=>i&&finite(v)&&finite(a[i-1])?v-a[i-1]:null);
 function combine(a,b,fn){
  return a.map((v,i)=>finite(v)&&finite(b[i])?fn(v,b[i]):null)
 }
 function smooth(values,n,mode='EMA'){
  if(mode==='SMA')return rolling(values,n,mean);
  if(mode==='WMA')return rolling(values,n,a=>a.reduce((s,v,j)=>s+v*(j+1),0)*2/(n*(n+1)));
  const alpha=mode==='RMA'?1/n:2/(n+1);
  let prev=0,k=0;
  return values.map(v=>{
   if(!finite(v)){prev=k=0;return null}
   if(mode==='RMA'&&k<n){prev+=v;if(++k<n)return null;prev/=n}
   else prev=k++===0?v:prev+alpha*(v-prev);
   return prev
  })
 }
 function rsi(a,n){
  const delta=diff(a);
  return combine(smooth(delta.map(v=>v==null?null:Math.max(v,0)),n,'RMA'),
   smooth(delta.map(v=>v==null?null:Math.max(-v,0)),n,'RMA'),(u,d)=>u+d?100*u/(u+d):50)
 }
 function regression(a){
  const m=mean(a),center=(a.length-1)/2;
  let xx=0,xy=0,yy=0;
  a.forEach((v,i)=>{const x=i-center,y=v-m;xx+=x*x;xy+=x*y;yy+=y*y});
  return {slope:xy/xx,r2:yy?Math.min(1,xy*xy/(xx*yy)):0,last:m+center*xy/xx}
 }
 function calc(rows,p){
  const {kind,n,fast,slow,signal,mult}=p;
  const c=rows.map(r=>r[4]),h=rows.map(r=>r[2]),l=rows.map(r=>r[3]);
  const a=rows.map(r=>p.source==='hlc'?(r[2]+r[3]+r[4])/3:p.source==='hl'?(r[2]+r[3])/2:r[+p.source||4]);
  const tr=h.map((v,i)=>i?Math.max(v,c[i-1])-Math.min(l[i],c[i-1]):v-l[i]);
  const atr=()=>smooth(tr,n,p.smoothing||'RMA');
  const bands=(mid,width)=>[mid,combine(mid,width,(v,d)=>v+d*mult),combine(mid,width,(v,d)=>v-d*mult)];
  const hi=()=>rolling(h,n,high),lo=()=>rolling(l,n,low);
  const stoch=(v,top,bottom)=>v.map((x,i)=>!finite(x)||!finite(top[i])||!finite(bottom[i])?null:
   top[i]===bottom[i]?50:(x-bottom[i])*100/(top[i]-bottom[i]));
  const volume=r=>{const v=r[p.weight==='real'?6:5];return finite(v)&&v>0?v:null};
  switch(kind){
   case 'MA':case 'EMA':case 'WMA':case 'RMA':return [smooth(a,n,kind==='MA'?'SMA':kind)];
   case 'HMA':return [smooth(combine(smooth(a,Math.floor(n/2),'WMA'),smooth(a,n,'WMA'),(x,y)=>2*x-y),Math.round(Math.sqrt(n)),'WMA')];
   case 'DEMA':case 'TEMA':{
    const e=smooth(a,n),d=smooth(e,n),t=smooth(d,n);
    return [e.map((v,i)=>kind==='DEMA'?2*v-d[i]:3*(v-d[i])+t[i])]
   }
   case 'BOLL':return bands(smooth(a,n,'SMA'),rolling(a,n,std));
   case 'KC':return bands(smooth(a,n),atr());
   case 'ATRB':return bands(a,atr());
   case 'DC':{
    const u=hi(),d=lo();return [combine(u,d,(x,y)=>(x+y)/2),u,d]
   }
   case 'ST':{
    const range=atr();let upper,lower,trend=-1;
    return [range.map((v,i)=>{
     if(v==null)return null;
     const m=(h[i]+l[i])/2,u=m+mult*v,d=m-mult*v;
     upper=upper==null||u<upper||c[i-1]>upper?u:upper;
     lower=lower==null||d>lower||c[i-1]<lower?d:lower;
     if(trend<0&&c[i]>upper)trend=1;else if(trend>0&&c[i]<lower)trend=-1;
     return trend>0?lower:upper
    })]
   }
   case 'VWMA':case 'CMF':case 'RVOL':{
    const weights=rows.map(volume);
    if(kind==='RVOL'){
     const averages=smooth(weights,n,'SMA');
     return [weights.map((w,i)=>w&&averages[i-1]?w/averages[i-1]:null)]
    }
    const x=kind==='VWMA'?a:c.map((v,i)=>h[i]===l[i]?0:(2*v-h[i]-l[i])/(h[i]-l[i]));
    const sums=v=>rolling(v,n,sum);
    return [combine(sums(combine(x,weights,(v,w)=>v*w)),sums(weights),(total,w)=>total/w)]
   }
   case 'OBV':{
    let total=null;
    return [rows.map((r,i)=>{
     const w=volume(r);
     if(!w)return total=null;
     if(total===null)return total=0;
     return total+=w*Math.sign(a[i]-a[i-1])
    })]
   }
   case 'VWAP':{
    let session,total=0,value=0,bad=false;
    return [rows.map((r,i)=>{
     const t=day(r);
     if(session!==t){session=t;total=value=0;bad=false}
     const w=volume(r);
     if(!(w>0))bad=true;
     if(bad)return null;
     total+=w;value+=w*a[i];return value/total
    })]
   }
   case 'MACD':{
    const line=combine(smooth(a,fast),smooth(a,slow),(x,y)=>x-y),dea=smooth(line,signal);
    return [line,dea,combine(line,dea,(x,y)=>x-y)]
   }
   case 'RSI':return [rsi(a,n)];
   case 'KDJ':{
    let k=50,d=50;
    const K=stoch(c,hi(),lo()).map(v=>v==null?null:k+=(v-k)/fast);
    const D=K.map(v=>v==null?null:d+=(v-d)/signal);
    return [K,D,combine(K,D,(x,y)=>3*x-2*y)]
   }
   case 'SRSI':{
    const r=rsi(a,n),raw=stoch(r,rolling(r,slow,high),rolling(r,slow,low));
    const k=smooth(raw,fast,'SMA');return [k,smooth(k,signal,'SMA')]
   }
   case 'CCI':return [rolling(a,n,v=>{const m=mean(v),mad=mean(v.map(x=>Math.abs(x-m)));return mad?(v.at(-1)-m)/(.015*mad):0})];
   case 'ROC':return [a.map((v,i)=>i<n||!a[i-n]?null:100*(v/a[i-n]-1))];
   case 'ATR':return [atr()];
   case 'ADX':{
    const u=diff(h),d=diff(l).map(v=>v==null?null:-v);
    const base=smooth(tr.map((v,i)=>i?v:null),n,'RMA');
    const di=(pos,neg)=>combine(smooth(pos.map((v,i)=>i?v>0&&v>neg[i]?v:0:null),n,'RMA'),base,(v,r)=>r?100*v/r:0);
    const plus=di(u,d),minus=di(d,u);
    const dx=combine(plus,minus,(x,y)=>x+y?100*Math.abs(x-y)/(x+y):0);
    return [smooth(dx,signal,'RMA'),plus,minus]
   }
   case 'SQZ':{
    const u=hi(),d=lo(),m=rolling(a,n,mean),sd=rolling(a,n,std),w=rolling(tr,n,mean);
    const raw=a.map((v,i)=>m[i]==null?null:v-((u[i]+d[i])/2+m[i])/2);
    return [rolling(raw,n,v=>regression(v).last),combine(sd,w,(x,y)=>mult*x<p.kc*y?1:0)]
   }
   case 'CHOP':{
    const u=hi(),d=lo();
    return [rolling(tr,n,(v,i)=>u[i]===d[i]?null:100*Math.log(sum(v)/(u[i]-d[i]))/Math.log(n))]
   }
   case 'ER':return [rolling(a,n+1,v=>{
    const dist=sum(v.slice(1).map((x,i)=>Math.abs(x-v[i])));return dist?Math.abs(v.at(-1)-v[0])/dist:0
   })];
   case 'STD':return [rolling(a,n,std)];
   case 'Z':return [rolling(a,n,v=>{const s=std(v);return s?(v.at(-1)-mean(v))/s:0})];
   case 'R2':case 'SLOPE':return [rolling(a,n,v=>regression(v)[kind==='R2'?'r2':'slope'])];
   case 'BBW':return [rolling(a,n,v=>mean(v)?200*mult*std(v)/mean(v):null)];
   case 'ATRP':return [rolling(atr(),slow,v=>100*v.filter(x=>x<=v.at(-1)).length/v.length)];
   case 'HV':return [rolling(diff(a.map(x=>x>0?Math.log(x):null)),n,v=>100*std(v))];
   case 'ENT':return [rolling(diff(a),n,v=>[-1,0,1].reduce((s,k)=>{
    const f=v.filter(x=>Math.sign(x)===k).length/n;return f?s-f*Math.log2(f):s
   },0))];
   case 'REGIME':return [calc(rows,{...p,kind:'ADX',n:14,signal:14})[0],calc(rows,{...p,kind:'ER',n:20})[0],
    calc(rows,{...p,kind:'ATRP',n:14,slow:100})[0],calc(rows,{...p,kind:'Z',n:20})[0],calc(rows,{...p,kind:'R2',n:20})[0]];
   default:return []
  }
 }
 // Aggregate in broker wall time. Never fill a missing bar with an invented OHLC.
 function aggregate(rows,seconds,offset=0){
  const out=[];
  for(const r of rows){
   const t=Math.floor((r[0]+offset)/seconds)*seconds-offset,bar=out.at(-1);
   if(!bar||bar[0]!==t){out.push([t,...r.slice(1)]);continue}
   bar[2]=Math.max(bar[2],r[2]);bar[3]=Math.min(bar[3],r[3]);bar[4]=r[4];
   for(const k of [5,6])bar[k]=finite(bar[k])&&finite(r[k])&&bar[k]>0&&r[k]>0?bar[k]+r[k]:null
  }
  return out
 }
 function project(rows,p,seconds,offset,forming){
  const target=p.minutes*60||seconds;
  if(target<seconds||target%seconds)return {lines:[],error:'需切换到可整除的更小周期'};
  const higher=target>seconds;
  const input=higher?aggregate(rows,target,offset):rows;
  const data=calc(input,p);
  if(!higher){
   if(p.closed&&forming)for(const values of data)values[values.length-1]=null;
   return {lines:data}
  }
  let k=-1;
  const mapping=rows.map((r,i)=>{
   const cutoff=r[0]+(forming&&i===rows.length-1?0:seconds);
   while(input[k+1]&&input[k+1][0]+target<=cutoff)k++;
   return p.kind==='VWAP'&&k>=0&&day(input[k])!==day(r)?-1:k
  });
  const lines=data.map(v=>mapping.map(j=>v[j]??null));
  const preview=['live','both'].includes(p.preview)&&rows.length&&mapping.at(-1)!==input.length-1?
   lines.map((line,k)=>line.slice(0,-1).concat(data[k].at(-1))):undefined;
  return {lines,preview}
 }
 // Pivots are usable only after two bars on their right have closed.
 function divergences(rows,values,closed){
  const result=[];
  for(const d of [1,-1]){
   let prev=-1;
   const k=d>0?3:2;
   for(let i=2;i+2<closed;i++){
    if(!finite(values[i])||![-2,-1,1,2].every(j=>d*(rows[i][k]-rows[i+j][k])<0))continue;
    if(prev>=0&&d*(rows[i][k]-rows[prev][k])<0&&d*(values[i]-values[prev])>0)
     result.push({from:prev,to:i,confirmed:i+2,dir:d});
    prev=i
   }
  }
  return result
 }
 function matches(rule,values,i){
  const hit=c=>{
   const a=values[c.left],b=values[c.right];
   const gap=j=>{
    const x=a?.[j],y=c.right==='number'?c.value:b?.[j];
    return finite(x)&&finite(y)?x-y:null
   };
   const v=gap(i),prev=gap(i-1);
   if(v==null)return false;
   return c.op==='gt'?v>0:c.op==='lt'?v<0:prev!=null&&(c.op==='up'?v>0&&prev<=0:v<0&&prev>=0)
  };
  return rule.conditions.length>0&&(rule.any?rule.conditions.some(hit):rule.conditions.every(hit))
 }
 return {calc,aggregate,project,divergences,matches,smooth,day}
})();
