'use strict';
// The host supplies only the closed portion of one chart. Never query market APIs here.
async function runGoldPine({code,rows,seconds,offset,instrument}) {
 if(!/^\/\/@version=[56]\s*$/m.test(code)||!/\bindicator\s*\(/.test(code))throw Error('只接受声明 //@version=5 或 6 的 indicator 脚本');
 if(code.length>32000||!rows.length)throw Error('源码过长或没有已收盘 K 线');
 if(/\b(import|export|strategy|library|lookahead_on|timenow)\b|\brequest\s*\.(?!\s*security\b)/.test(code))throw Error('暂不支持外部库、策略指令、系统时间、提前引用或其他数据请求');
 const tf=seconds===86400?'D':String(seconds/60),end=(rows.at(-1)[0]+seconds)*1000;
 // Keep secondary contexts on the same replay clock. The worker is single-use.
 if(typeof WorkerGlobalScope!=='undefined')Date.now=()=>end;
 const info={ticker:'XAUUSD',tickerid:'XAUUSD',prefix:'',currency:'USD',basecurrency:'XAU',timezone:'Etc/UTC',mintick:0.01,pricescale:100,minmove:1,pointvalue:1,session:'24x7',type:'forex',volumetype:'tick'};
 if(instrument){
  const {symbol,source}=instrument;
  const crypto=['swap','okx'].includes(source);
  Object.assign(info,{ticker:symbol,tickerid:symbol,prefix:source,basecurrency:crypto?symbol.split('-')[0]:'',
   currency:crypto?symbol.split('-')[1]:({cn:'CNY',sina:'CNY',hk:'HKD',us:'USD'})[source]||'',
   type:crypto?'crypto':['sina','yahoo'].includes(source)?'futures':'stock',volumetype:crypto?'base':'n/a'})
 }
 const provider={
  async getSymbolInfo(){return info},
  async getMarketData(symbol,period,limit,start,until){
   if(symbol!==info.ticker)throw Error('仅支持当前标的');
   const step=/^1?D$/i.test(period)?86400:/^\d+$/.test(period)?+period*60:0;
   if(!step||step<seconds||step%seconds||step>86400)throw Error('周期需为图表周期的整数倍且不超过日线');
   const blocks=step===seconds?rows:StudyMath.aggregate(rows,step,offset);
   const bars=blocks.filter(r=>r[0]*1000>=(start||0)&&r[0]*1000<Math.min(end,until||end))
    .map(([t,open,high,low,close,ticks])=>({openTime:t*1000,closeTime:(t+step)*1000,open,high,low,close,volume:ticks??NaN}));
   return limit?bars.slice(-limit):bars
  }
 };
 const runtime=new PineTS(provider,info.ticker,tf,rows.length,undefined,end);
 runtime.setMaxLoops(200000);
 runtime.setExecutionTimeout?.(2800);
 const ctx=await runtime.run(code);
 const lines=[],names=[];
 for(const [name,plot] of Object.entries(ctx.plots)){
  if(!Array.isArray(plot.data)||!plot.data.length||name.startsWith('__'))continue;
  const byTime=new Map(plot.data.map(o=>[o.time,o.value]));
  const values=rows.map(r=>{const x=byTime.get(r[0]*1000);return Number.isFinite(x)?x:typeof x==='boolean'?+x:null});
  if(values.some(Number.isFinite)){names.push(name.slice(0,80));lines.push(values)}
 }
 if(!lines.length)throw Error('没有有效的 plot 数值，请检查数据长度和脚本');
 if(lines.length>8)throw Error('单个指标最多支持 8 条输出线');
 return {lines,names}
}
self.onmessage=async e=>{
 try{self.postMessage(await runGoldPine(e.data))}
 catch(err){self.postMessage({error:String(err?.message||err).slice(0,300)})}
};
