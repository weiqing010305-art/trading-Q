const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const S={depthSeconds:3,footCount:100,profile:true,deltaProfile:true,cursor:1797308683};
const clamp=(x,a,b)=>Math.min(b,Math.max(x,a));
test('成交足迹按实际数量统计，保留小数价格，分钟量无买卖方向',()=>{
 S.flowKind='trades';
 try{
  const {bars}=flowBuckets([[1,.000031,1,1.5],[1.2,.000031,-1,.25],[2,.000032,-1,.5]],0,5,5,.0001);
  assert.equal(bars[0].rows.size,2);
  assert.equal(bars[0].delta,.75);
  assert.equal(bars[0].count,2.25);
  assert.equal(bars[0].maxDelta,1.5);
  assert.equal(flowBuckets([[1,23.4,0,880]],0,900,900,10).bars[0].delta,0)
 }finally{delete S.flowKind}
});
test('多次拉取的相同成交编号只计一次，同毫秒的成交按编号排序',()=>{
 const s={instrument:{symbol:'BTC-USDT-SWAP',source:'swap'},page:'gold'};
 const merge=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'static/instrument_flow.js'),'utf8')+'\n;mergeTrades',{S:s});
 const state={tape:new Map()},batch={feed:'swap',symbol:s.instrument.symbol,rows:[[1234,2,1,5,'10'],[1234,1,-1,1,'9']]};
 merge(state,batch);merge(state,batch);
 assert.equal(s.moves.length,2);
 assert.equal(s.moves[0][1],1);
 assert.throws(()=>merge(state,{...batch,feed:'okx'}))
});
const {flowBuckets,depthClusters,flowLayout,flowWindow,zoomFlowRight,quoteCvd,drawCvd,paintSummary,paintRanges,drawProfile,cvdDivergences,drawCvdDivergences}=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'static/flow.js'),'utf8')+'\n;({flowBuckets,depthClusters,flowLayout,flowWindow,zoomFlowRight,quoteCvd,drawCvd,paintSummary,paintRanges,drawProfile,cvdDivergences,drawCvdDivergences})',{S,clamp,GOLD:'gold',INK:'ink',timeGuide(){},$:id=>{assert.equal(id,'subtip');return {}}});
test('足迹按报价时间和价格分列，保留平价，排除游标之后的数据',()=>{
 const moves=[[9,50,1],[10,3000.01,0],[10,3000.02,1],[11,3000.01,-1],[20,3000.15,1],[21,4000,1]];
 const {bars,profile}=flowBuckets(moves,10,21,10,10);
 assert.equal(bars.length,2);
 assert.equal(bars[0].open,3000.01);
 assert.equal(bars[0].high,3000.02);
 assert.equal(bars[0].count,3);
 assert.equal(bars[0].delta,0);
 assert.equal(bars[1].delta,1);
 assert.equal(profile.get(30000),3);
 assert.equal(profile.get(30001),1);
 assert.equal(bars[0].rows.get(30000).flat,1);
 assert.equal(bars[0].rows.get(30000).up,1);
 assert.equal(bars[0].rows.get(30000).down,1);
 assert.equal([...profile.values()].reduce((a,b)=>a+b,0),4)
});
test('分价 Delta 合并历史与实时，平价只计次数，排除截止点及以后',()=>{
 const history=[{time:0,open:10,close:10.02,low:10,high:10.02,rows:[[10,2,3,1],[10.02,1,0,1]]}];
 const ticks=[[60,10.01,1],[61,10.01,1],[62,10.10,-1],[63,10.10,-1],[64,10.2,0],[65,10.10,1]];
 const {profile,deltas,bars}=flowBuckets(ticks,0,65,60,10,history);
 assert.equal(profile.get(100),10);
 assert.equal(deltas.get(100),1);
 assert.equal(deltas.get(101),-2);
 assert.equal(deltas.get(102),0);
 assert.equal([...deltas.values()].reduce((s,v)=>s+v,0),bars.reduce((s,b)=>s+b.delta,0))
});
test('分价 Delta 与报价分布按价对齐，红左绿右，共用零轴且可独立开关',()=>{
 const before={...S};
 try{
  for(const W of [340,1120,1856])for(const profile of [true,false])for(const deltaProfile of [true,false]){
   Object.assign(S,{profile,deltaProfile});
   const g=flowLayout(W),boxes=[],lines=[];
   assert.ok(g.right>g.left);
   Object.assign(g,flowBuckets([[1,10,1],[2,11,-1],[3,11,-1],[4,12,0]],0,5,5,100),
    {y:p=>300-10*p,increment:100,top:20,bottom:270});
   drawProfile({box:(...a)=>boxes.push(a),line:(...a)=>lines.push(a),text(){}},g,11);
   const deltaBars=boxes.filter(([x])=>x<g.deltaRight);
   assert.equal(boxes.length,(profile?3:0)+(deltaProfile?2:0));
   assert.equal(deltaBars.length,deltaProfile?2:0);
   if(!deltaProfile)continue;
   const [pos,neg]=deltaBars,zero=g.deltaRight-g.deltaWidth/2;
   assert.equal(pos[0],zero);
   assert.equal(neg[0]+neg[2],zero);
   assert.equal(neg[2],pos[2]*2);
   assert.ok(neg[0]>g.right&&pos[0]+pos[2]<=g.axis-g.profileWidth);
   assert.ok(lines.some(([x,,x2])=>x===zero&&x2===zero));
   if(profile)assert.equal(pos[1],boxes[0][1])
  }
 }finally{Object.assign(S,before)}
});
test('缺少行情时留空，不补造蜡烛',()=>{
 const {bars}=flowBuckets([[1,3,0],[31,4,1]],1,33,10,5);
 assert.equal(bars[1].count,0);assert.equal(bars[2].close,undefined)
});
test('买卖密集带独立选择，不跨越采样空档和未来时间',()=>{
 const snapshots=[1,2,3,6,7,8,9].map(t=>[t,[[[100.50,10],[101.10,40]],[[99.20,50]]]]);
 const zones=depthClusters(snapshots,30,10);
 assert.equal(zones.length,4);
 assert.equal(zones[0].center,101.15);
 assert.equal(zones[0].last,3);
 assert.equal(zones[1].side,1);
 assert.equal(zones[2].first,6);
 assert.equal(zones[2].last,9)
});

test('放大到足迹再缩小，最右列的时间、OHLC、报价数和净变动保持一致',()=>{
 const moves=Array.from({length:900},(_,i)=>[S.cursor-300+Math.floor(i/3),3600+i%7/100,i%3-1]);
 for(const width of [420,1120,1856]){
  for(const back of [0,12,35]){
   S.flowZoom=null;
   let g=flowLayout(width);
   const seconds=g.seconds;
   S.flowZoom=flowWindow(g,g.count,g.first-back*seconds);
   g=flowLayout(width);
   const read=()=>{
    const {bars}=flowBuckets(moves,g.start,g.end,g.seconds,g.foot?3:1);
    const b=bars.at(-1);
    return [b.time,b.open,b.high,b.low,b.close,b.count,b.delta]
   };
   const before=read();
   for(let i=0;i<12&&!g.foot;i++){
    S.flowZoom=zoomFlowRight(g,1.45);
    g=flowLayout(width);
    assert.equal(g.seconds,seconds);
    assert.deepEqual(read(),before);
   }
   assert.ok(g.foot&&g.dx>=56);
   for(let i=0;i<14&&g.count<100;i++){
    S.flowZoom=zoomFlowRight(g,Math.max(g.count/100,1/1.45));
    g=flowLayout(width);
    assert.deepEqual(read(),before)
   }
   assert.ok(!g.foot&&g.count===100)
  }
 }
});
test('双击、还原和最早历史边界缩放均保留右端及报价分布',()=>{
 S.flowZoom=null;
 const g=flowLayout(1250);
 for(const first of [g.first,g.first-300,g.earliest+3]){
  S.flowZoom=flowWindow(g,g.count,first);
  const end=flowLayout(1250).end;
  for(const factor of ['toggle','toggle',.5,2,'reset']){
   S.flowZoom=zoomFlowRight(flowLayout(1250),factor);
   const view=flowLayout(1250);
   assert.equal(view.end,end);
   assert.equal(view.profileWidth,g.profileWidth);
   assert.equal(view.first===view.latest,first===g.first)
  }
 }
 S.flowZoom=null
});
test('局部缩放固定历史位置，拖到末端跟随更新，回放不越过截止时间',()=>{
 S.flowZoom=null;
 const g=flowLayout(1250),cursor=S.cursor;
 S.flowZoom=flowWindow(g,g.count,g.first-100*g.seconds);
 const history=flowLayout(1250);
 S.flowZoom=zoomFlowRight(history,14);
 const past=flowLayout(1250);
 S.cursor+=6;
 assert.equal(flowLayout(1250).first,past.first);
 S.flowZoom=flowWindow(g,past.count,Number.POSITIVE_INFINITY);
 assert.equal(flowLayout(1250).end,S.cursor);
 S.cursor+=8;
 assert.equal(flowLayout(1250).end,S.cursor);
 S.flowZoom=flowWindow(flowLayout(1250),past.count,0);
 assert.equal(flowLayout(1250).start,Math.ceil((S.cursor-30*86400)/3)*3);
 S.cursor=cursor;S.flowZoom=null
});

test('足迹周期按整分钟对齐，切换屏宽和每列周期不改变根数',()=>{
 const before={...S};
 try{
  Object.assign(S,{footCount:20,flowZoom:null});
  for(const seconds of [60,180,300,900,1800,3600]){
   S.depthSeconds=seconds;
   for(const end of [1800000000,1800000001]){
    S.cursor=end;
    for(const width of [420,1440]){
     const g=flowLayout(width);
     assert.equal(g.start%seconds,0);
     assert.equal(g.count,20);
     assert.equal(g.seconds,seconds);
     assert.equal(g.end,end);
     assert.equal(g.start,(Math.ceil(end/seconds)-20)*seconds)
    }
   }
  }
  S.depthSeconds=3;
  const depth=flowLayout(1440);
  assert.equal(depth.seconds,3);
  assert.equal(depth.count,20)
 }finally{Object.assign(S,before)}
});
test('历史价位汇总与逐笔拼接保留开高低收、平价和净变动',()=>{
 const ticks=[[0,10,0],[1,10.01,1],[2,10,-1],[60,11,0],[120,12,1]];
 const prior=[{time:0,open:10,high:10.01,low:10,close:10,minDelta:0,maxDelta:1,rows:[[10,1,1,0],[10.01,0,0,1]]}];
 for(const grid of [1,10]){
  const combined=flowBuckets(ticks.slice(3),0,120,60,grid,prior),all=flowBuckets(ticks,0,120,60,grid);
  assert.equal(combined.bars[0].path,null);
  assert.deepEqual(Array.from(all.bars[0].path),[0,0,1,0]);
  all.bars[0].path=null;
  assert.deepEqual(combined,all)
 }
});

test('足迹未缩放也能向前翻页，回到末端不超过回放游标',()=>{
 const before={...S};
 try{
  Object.assign(S,{depthSeconds:300,footCount:20,flowZoom:null});
  const g=flowLayout(1200);
  S.flowZoom=flowWindow(g,20,g.first-30*300);
  const past=flowLayout(1200);
  assert.equal(past.count,20);
  assert.equal(past.start,g.first-30*300);
  assert.equal(past.end,past.start+20*300);
  S.flowZoom=flowWindow(past,20,Infinity);
  assert.equal(S.flowZoom,null);
  assert.equal(flowLayout(1200).end,S.cursor)
 }finally{Object.assign(S,before)}
});

test('默认一分钟主图直接向历史拖动，缩小时可显示超过一小时',()=>{
 const before={...S};
 try{
  Object.assign(S,{depthSeconds:60,footCount:60,flowZoom:null});
  const g=flowLayout(1250);
  assert.equal(g.foot,false);
  S.flowZoom=flowWindow(g,g.count,g.first-90*60);
  const past=flowLayout(1250);
  assert.equal(past.start,g.first-90*60);
  S.flowZoom=zoomFlowRight(past,.5);
  const wide=flowLayout(1250);
  assert.equal(wide.count,120);
  assert.equal(wide.end,past.end)
 }finally{Object.assign(S,before)}
});
test('北京零点归零，空列断线但不重算，缩放后同一时刻累计一致',()=>{
 const bars=[3,-2,0,null,-4,1,2].map((delta,i)=>({time:57600+(i-6)*60,count:delta===null?0:5,delta}));
 const full=quoteCvd(bars,10);
 assert.deepEqual(full,[13,11,11,null,7,8,2]);
 assert.deepEqual(quoteCvd(bars.slice(2),11),full.slice(2));
 assert.deepEqual(quoteCvd(bars.slice(-1),999),[2])
});

test('CVD 标题显示最新累计值，光标移到历史列时保持更新',()=>{
 const labels=[];
 const ctx={W:800,H:200,line(){},box(){},text(t){if(String(t).startsWith('累计净上调'))labels.push(t)}};
 const g={start:57600,bars:[{time:57600,count:3,delta:3},{time:57660,count:2,delta:-2}],left:0,axis:700,x:i=>i*20,hover:0};
 drawCvd(ctx,g);
 g.bars[1].delta=-3;
 drawCvd(ctx,g);
 assert.deepEqual(labels,['累计净上调 1','累计净上调 0'])
});

test('CVD 纵轴以可见值为准，忽略空列，正负区间独立缩放',()=>{
 function plot(deltas){
  const ticks=[],points=[],labels=[];
  const ctx={W:800,H:221,line(){},box(x,y){points.push(y+2)},text(t,x,y,col){
   if(col==='ink')ticks.push(Number(t));
   if(t.startsWith('累计净上调'))labels.push(t)
  }};
  const bars=deltas.map((delta,k)=>({time:57600+k*60,count:delta==null?0:5000,delta}));
  drawCvd(ctx,{start:57600,bars,left:0,axis:700,x:k=>k*20,hover:0});
  return {ticks,points,labels}
 }
 for(const sign of [-1,1]){
  const {ticks,points,labels}=plot([4860*sign,null,-210*sign]);
  assert.ok(!ticks.includes(0));
  assert.ok(ticks.includes(4860*sign)&&ticks.includes(4650*sign));
  assert.equal(Math.abs(points[0]-points[1]),150);
  assert.deepEqual(labels,['累计净上调 '+4650*sign])
 }
 assert.ok(plot([-10,25]).ticks.includes(0));
 assert.deepEqual(plot([-4757,0]).ticks,[-4757]);
 assert.deepEqual(plot([0]).ticks,[0]);
 assert.deepEqual(plot([null,null]).ticks,[])
});

function swingBars(sign=1,start=57600){
 return [2,3,6,4,3,5,8,4,2].map((v,i)=>({
  time:start+60*i,count:5,delta:-sign,open:100,close:100,
  high:sign===1?100+v:101,low:sign===1?99:100-v
 }))
}
test('顶底背离连接两根极值影线，第二个极值右侧两根收盘才显示',()=>{
 for(const sign of [1,-1]){
  const bars=swingBars(sign),end=bars.at(-1).time+60;
  const lines=[],g={bars,end,seconds:60,x:i=>10*i+5,y:p=>200-p};
  assert.equal(cvdDivergences(bars,60,end-1).length,0);
  drawCvdDivergences({line:(...args)=>lines.push(args)},g);
  assert.deepEqual(lines,[[25,100-sign*6,65,100-sign*8,'#ffe600',2]]);
  bars[6].delta=3*sign;
  assert.equal(cvdDivergences(bars,60,end).length,0);
  bars[6].delta=5*sign;
  assert.equal(cvdDivergences(bars,60,end).length,0)
 }
});
test('背离不跨空列、缺失时段和北京零点，不连接等高点',()=>{
 const check=bars=>assert.equal(cvdDivergences(bars,60,Infinity).length,0);
 const gap=swingBars();gap[4].count=0;check(gap);
 const missing=swingBars();missing.splice(4,1);check(missing);
 check(swingBars(1,57600-240));
 const flat=swingBars();flat[6].high=flat[2].high;check(flat);
 const plateau=swingBars();plateau[1].high=plateau[2].high;
 const [line]=cvdDivergences(plateau,60,Infinity);
 assert.equal(line.from,2)
});

test('柱底色柱共享零轴和比例，显示本列 Δ 与柱内两端，缺失极值不补零',()=>{
 const labels=[],boxes=[],lines=[];
 const bars=[8,-16,0,null,4].map(delta=>({count:delta==null?0:216,delta,maxDelta:14,minDelta:-22}));
 bars[4].maxDelta=bars[4].minDelta=null;
 paintSummary({box:(...p)=>boxes.push(p),line:(...p)=>lines.push(p),text:(v,x,y)=>labels.push([v,x,y])},
  {bottom:180,right:300,bars,dx:60,x:i=>30+i*60},62);
 assert.deepEqual(labels.map(([v])=>v),['14','8','-22','14','-16','-22','14','0','-22','—','4','—','最大 Δ','Δ','最小 Δ']);
 const bodies=boxes.filter(([,y,w])=>y===214&&w===12);
 assert.equal(bodies.length,3);
 assert.ok(bodies[0][3]<0);
 assert.equal(bodies[1][3],-2*bodies[0][3]);
 assert.equal(bodies[2][3],bodies[0][3]/2);
 assert.ok(lines.some(([x,y,x2,y2])=>x===x2&&y===214&&y2===240));
 assert.ok(lines.some(([x,y,x2,y2])=>x===x2&&y===214&&y2<214))
})

test('失衡带沿连续报价延伸，触及区间或遇到缺列即停止',()=>{
 const bar=keys=>({count:keys.length,rows:new Map(keys.map(k=>[k,1])),stack:new Set()});
 for(const ending of [bar([102]),bar([])]){
  const bars=[bar([100,101,102]),bar([108]),ending,bar([109])];
  bars[0].stack=new Set(['100:1','101:1','102:1']);
  const boxes=[];
  paintRanges({box:(...p)=>boxes.push(p),line(){}},
    {bars,x:i=>50+100*i,y:p=>200-p,increment:100,dx:100,right:400});
  assert.equal(boxes.length,1);
  assert.equal(boxes[0][0]+boxes[0][2],200);
  assert.equal(boxes[0][3],3)
 }
})
