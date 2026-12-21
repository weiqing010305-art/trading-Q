const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'static',name+'.js'),'utf8');
const [M,L]=vm.runInNewContext(read('study_math')+'\n'+read('lab_math')+'\n;[StudyMath,LabMath]');
const bars=n=>Array.from({length:n},(_,i)=>[i*60,100+i,102+i,99+i,101+i,30]);
test('反推价代回 Wilder RSI 含当前与目标同侧',()=>{
 const rows=bars(48);
 rows.forEach((r,i)=>r[4]=500+i*.7+Math.sin(i)*3);
 for(const target of [20,30,50,58,60,70,75,99]){
  const value=L.inverse(rows,target);
  assert.ok(Math.abs(L.line([...rows,[3000,value,value,value,value]],'RSI').at(-1)-target)<1e-7)
 }
});
test('高周期双显预览不会改变确认序列',()=>{
 const rows=bars(50),p={kind:'EMA',minutes:5,n:5,preview:'both'};
 const a=M.project(rows,p,60,0,true);
 rows[49][4]=900;
 const b=M.project(rows,p,60,0,true);
 assert.deepEqual(a.lines,b.lines);assert.notEqual(a.preview[0][49],b.preview[0][49]);
 assert.equal(M.project(rows,p,60,0,false).preview,undefined)
});
test('高周期 FVG 只统计确认后回补，边缘首触与比例可分开',()=>{
 const rows=bars(16);rows[14]=[840,114,122,114,121];rows[15]=[900,121,123,119,122];
 const opts={body:.6,gap:.12,age:50,limit:5,fill:0};
 const gaps=()=>L.gaps(rows.slice(0,16),rows,60,60,opts);
 assert.equal(gaps().length,1);
 rows.push([960,120,121,118,120]);assert.equal(gaps().length,0);
 opts.fill=50;assert.equal(gaps()[0].depth,.25);opts.fill=25;assert.equal(gaps().length,0)
});
test('PA 信号、触发、跟进依次确认',()=>{
 const rows=bars(16);
 rows.push([960,115,123,115,122]);
 assert.equal(L.action(rows).events.at(-1).state,'待触发');
 rows.push([1020,122,125,121,124]);
 assert.equal(L.action(rows).events[0].state,'待跟进');
 rows.push([1080,124,127,124,126]);
 assert.equal(L.action(rows).events[0].follow,18);
 rows[18][4]=115;
 assert.equal(L.action(rows).events[0].state,'回到区间')
});
test('PA 在第三根才触发时窗口已结束，后续行情不再更改状态',()=>{
 const rows=bars(16);
 rows.push([960,115,123,115,122],[1020,122,122,120,121],[1080,121,123,121,122],[1140,122,125,121,124]);
 const event=L.action(rows).events[0];
 assert.equal(event.entry,19);assert.equal(event.state,'跟进不足');
 rows.push([1200,124,128,123,127]);
 assert.deepEqual(L.action(rows).events[0],event)
});
test('信号收益不包含不完整窗口，因子 IC 排除空值',()=>{
 const rows=bars(70);
 const f=L.forward(rows,[2,59,60,62],10,1);
 assert.equal(f.obs.length,2);assert.equal(f.win,1);
 const stats=L.factor(rows,rows.map((r,i)=>i===0?null:i),10);
 assert.equal(stats.n,59);assert.ok(stats.ic<-.9)
});
test('回测下一开盘成交，防重叠，同棒双触止损，成本仅计一次',()=>{
 const rows=bars(20),opt={dir:1,h:4,sl:1,tp:2,cost:.5};
 const a=L.backtest(rows,[0],opt).orders[0];
 assert.equal(a.entry,101);assert.equal(a.pnl,-1.5);assert.equal(a.reason,'止损');
 const b=L.backtest(rows,[0,2,4,10],{...opt,dir:-1,sl:0,tp:0},0,10);
 assert.equal(b.orders.length,2);assert.equal(b.net,-9);assert.equal(b.dd,9)
});
test('参数排名只看训练段，样本外改变不能反推最优参数',()=>{
 const rows=bars(180),v=rows.map((r,i)=>i%10);
 const opt={dir:1,h:3,sl:0,tp:0,cost:.5,min:1,max:8,step:1,train:70,samples:3,op:'up'};
 const first=L.optimize(rows,v,opt);
 for(let i=126;i<rows.length;i++){rows[i][4]-=20;v[i]=0}
 const second=L.optimize(rows,v,opt);
 assert.deepEqual(second.rank,first.rank);
 assert.ok(first.test.orders.every(o=>o.signal>=126));
 assert.notEqual(first.test.net,second.test.net)
});
test('形态匹配与后续窗口均在样本之前且互斥',()=>{
 const result=L.similar(bars(400),30,10);
 assert.ok(result.length>=5);
 for(const m of result)assert.ok(m.i+10<370&&result.every(b=>b===m||Math.abs(b.i-m.i)>=40))
});
