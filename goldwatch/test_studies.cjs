const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'static',name+'.js'),'utf8');
const M=vm.runInNewContext(read('study_math')+';StudyMath');
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
const params={n:3,fast:2,slow:4,signal:2,source:'4',mult:2,kc:1.5};
const candles=data=>data.map((v,i)=>[60*i,v-1,v+1,v-1,v,i+1,i+2]);
const calc=(kind,data,options={})=>M.calc(candles(data),{...params,kind,...options});
test('SMA、EMA、RMA、WMA 的预热、平滑与空值重启',()=>{
 assert.deepEqual([...M.smooth([1,2,3,4],3,'SMA')],[null,null,2,3]);
 assert.deepEqual([...M.smooth([1,2,3,4],3,'EMA')],[1,1.5,2.25,3.125]);
 assert.deepEqual([...M.smooth([1,2,3,5,null,7],3,'RMA')],[null,null,2,3,null,null]);
 close(M.smooth([1,2,3],3,'WMA')[2],14/6)
});
test('趋势、均值偏离、波幅、通道和动量计算与手算一致',()=>{
 const d=[1,2,3,4,5,6,7,8];
 const [m,u,l]=calc('BOLL',d);
 close(m[2],2);close(u[2],2+2*Math.sqrt(2/3));close(l[2],2-2*Math.sqrt(2/3));
 close(calc('Z',d)[0][2],Math.sqrt(1.5));close(calc('SLOPE',d)[0][3],1);
 close(calc('R2',d)[0][3],1);close(calc('ER',d)[0][4],1);
 close(calc('RSI',d)[0][3],100);close(calc('RSI',[5,4,3,2])[0][3],0);
 close(calc('CCI',d)[0][2],100);close(calc('ATR',[10,11,17])[0][2],11/3);
 close(calc('ADX',d)[0][4],100);
 close(calc('KDJ',d)[0][2],62.5);
 close(calc('DC',d)[1][2],4);
 const [a,b,h]=calc('MACD',d);close(h[4],a[4]-b[4]);
 close(calc('ROC',d)[0][3],300)
});
test('VWAP 权重明确，真实量不回退，跨北京时间午夜重新开始',()=>{
 const rows=[[57500,1,2,1,1,10,1],[57560,2,3,2,2,10,3],[57600,4,5,4,4,20,null]];
 const v=weight=>M.calc(rows,{...params,kind:'VWAP',weight})[0];
 assert.deepEqual([...v('tick')],[1,1.5,4]);
 assert.deepEqual([...v('real')],[1,1.75,null])
});
test('自定义分钟聚合与高周期对齐，形成棒不带出高周期收盘值',()=>{
 const rows=candles([10,11,12,13,14,15,16,17,18,19]);
 const base={...params,n:2,kind:'MA',minutes:3};
 const project=(a,forming)=>M.project(a,base,60,0,forming).lines[0];
 const grouped=M.aggregate(rows,180,0);
 assert.deepEqual([...grouped[0]],[0,9,13,9,12,6,9]);
 assert.deepEqual([...project(rows,true)],[null,null,null,null,null,13.5,13.5,13.5,16.5,16.5]);
 assert.equal(project(rows.slice(0,6),true)[5],null);
 assert.equal(M.project(rows,{...base,minutes:0,closed:true},60,0,true).lines[0].at(-1),null);
 assert.ok(M.project(rows,base,120,0,false).error)
});
test('组合预警处理交叉、空值、AND、OR',()=>{
 const values={a:[null,5,7],b:[4,5,6]},rule={conditions:[{left:'a',right:'b',op:'up'},{left:'b',right:'number',op:'gt',value:5}]};
 assert.ok(M.matches(rule,values,2));
 assert.ok(!M.matches(rule,values,1));
 rule.conditions[1].value=9;
 assert.ok(!M.matches(rule,values,2));rule.any=true;assert.ok(M.matches(rule,values,2))
});
test('背离需等待第二根右侧 K 线收盘，平顶不标记',()=>{
 const rows=candles([1,2,5,3,1,2,6,3,2]),values=[0,1,8,1,0,2,6,2,1];
 assert.equal(M.divergences(rows,values,8).length,0);
 assert.equal(M.divergences(rows,values,9)[0].confirmed,8);
 rows[7][2]=rows[6][2];assert.equal(M.divergences(rows,values,9).length,0)
});
test('所有指标在横盘与跳空行情不生成 NaN 或 Infinity，追加未来行情不改历史',()=>{
 const kinds=[...read('studies').split('const fields=')[0].matchAll(/\b([A-Z0-9]+):\['/g)].map(m=>m[1]);
 assert.ok(kinds.length>=30);
 const data=Array.from({length:260},(_,i)=>i<60?100:120+10*Math.sin(i));
 for(const kind of kinds){
  const full=calc(kind,data),past=calc(kind,data.slice(0,200));
  assert.ok(full.length,kind);
  full.forEach((v,i)=>{
   assert.equal(v.length,data.length,kind);
   assert.ok(v.every(x=>x===null||Number.isFinite(x)),kind);
   assert.ok(v.some(Number.isFinite),kind);
   assert.deepEqual(v.slice(0,200),past[i],kind)
  })
 }
})

test('量价指标正确区分两类权重，量比不计入当根，真量缺档不会被聚合掩盖',()=>{
 const d=[2,3,4,3,3];
 close(calc('VWMA',d)[0][2],20/6);
 close(calc('VWMA',d,{weight:'real'})[0][2],29/9);
 close(calc('RVOL',d)[0][3],2);
 assert.deepEqual([...calc('OBV',d)[0]],[0,2,5,1,1]);
 const rows=candles(d);rows[1][4]=rows[1][2];
 close(M.calc(rows,{...params,kind:'CMF'})[0][2],2/6);
 rows[1][6]=0;
 assert.equal(M.aggregate(rows,180)[0][6],null);
 assert.deepEqual([...M.calc(rows,{...params,kind:'OBV',weight:'real'})[0]],[0,null,0,-5,-5])
});

test('高周期 VWAP 在新一天首根高周期收盘前不沿用昨日值',()=>{
 const rows=candles([100,110,120,130,140,150]).map(r=>[r[0]+57480,...r.slice(1)]);
 const values=M.project(rows,{...params,kind:'VWAP',minutes:2},60,0,false).lines[0];
 // 价格源为聚合后的两分钟收盘，权重为两分钟合计报价次数。
 close(values[1],110);
 assert.equal(values[2],null);
 close(values[3],130);
 close(values[5],(130*7+150*11)/18)
});
