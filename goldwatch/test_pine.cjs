const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {test}=require('node:test'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(path.join(__dirname,'static',f+'.js'),'utf8');
const runtime=vm.createContext({console,self:{},setTimeout,clearTimeout,performance,URL,TextEncoder,TextDecoder});
vm.runInContext(['vendor/pinets/pinets.min.browser','study_math','pine_worker'].map(read).join('\n'),runtime);
const rows=Array.from({length:120},(_,i)=>[1704067200+i*60,100+i,101+i,99+i,100+i,30]);
const run=(src,series=rows)=>runtime.runGoldPine({code:'//@version=6\nindicator("Test")\n'+src,rows:series,seconds:60,offset:0});
test('PineTS native plots match closed bars',async()=>{
 const p=await run('plot(ta.sma(close, 3), "mean")\nplot(ta.rsi(close, 14), "rsi")');
 assert.equal(p.lines[0].at(-1),218);
 assert.equal(p.lines[1].at(-1),100)
});
test('PineTS HTF is not available before close',async()=>{
 const src='plot(request.security(syminfo.tickerid, "5", close), "HTF")';
 const a=await run(src), b=await run(src,rows.slice(0,118));
 assert.equal(a.lines[0][119],219);
 assert.equal(a.lines[0][117],214);
 assert.equal(b.lines[0][117],214);
 assert.deepEqual(a.lines[0].slice(0,118),b.lines[0])
});

test('Pine v5 EMA seeds with SMA, converges to native EMA and MACD after warm-up',async()=>{
 const input=Array.from({length:420},(_,i)=>[1704067200+i*60,100,104,96,100+Math.sin(i)*3,21]);
 const p=await runtime.runGoldPine({code:'//@version=5\nindicator("Test")\nplot(ta.ema(close, 20), "EMA")',rows:input,seconds:60,offset:0});
 const a=vm.runInContext('StudyMath',runtime);
 const ref=a.calc(input,{kind:'EMA',n:20})[0];
 assert.equal(p.lines[0][18],null);
 let running=input.slice(0,20).reduce((s,b)=>s+b[4],0)/20;
 for(let i=19;i<input.length;i++){
  if(i>19)running+=(input[i][4]-running)*2/21;
  assert.ok(Math.abs(p.lines[0][i]-running)<1e-7)
 }
 assert.ok(Math.abs(p.lines[0].at(-1)-ref.at(-1))<1e-7);
 const macd=await run('[f,s,h] = ta.macd(close,12,26,9)\nplot(f, "DIF")\nplot(h,"Hist")',input);
 const native=a.calc(input,{kind:'MACD',fast:12,slow:26,signal:9});
 assert.ok(Math.abs(macd.lines[0].at(-1)-native[0].at(-1))<1e-7);
 assert.ok(Math.abs(macd.lines[1].at(-1)-native[2].at(-1))<1e-7)
});
test('Script restrictions reject unsupported or forward-looking inputs',async()=>{
 for(const code of ['import unknown/source/1','plot(request.security(syminfo.tickerid,"5",close,lookahead=barmerge.lookahead_on))','plot(request.financial("X","Y","FY"))']){
  await assert.rejects(run(code),/暂不支持/)
 }
});
