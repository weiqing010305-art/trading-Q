const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const S={depthSeconds:3,footCount:100,profile:true,cursor:1797308683};
const clamp=(x,a,b)=>Math.min(b,Math.max(x,a));
const {flowBuckets,depthClusters,flowLayout,flowWindow,zoomFlowRight,quoteCvd,drawCvd}=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'static/flow.js'),'utf8')+'\n;({flowBuckets,depthClusters,flowLayout,flowWindow,zoomFlowRight,quoteCvd,drawCvd})',{S,clamp,GOLD:'gold',INK:'ink',timeGuide(){}});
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
 const prior=[{time:0,open:10,high:10.01,low:10,close:10,rows:[[10,1,1,0],[10.01,0,0,1]]}];
 for(const grid of [1,10]){
  assert.deepEqual(flowBuckets(ticks.slice(3),0,120,60,grid,prior),flowBuckets(ticks,0,120,60,grid))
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
test('报价 CVD 累加净变动，零变动保留，空列断开重算',()=>{
 const bars=[3,-2,0,null,-4,1].map(delta=>({count:delta===null?0:5,delta}));
 assert.deepEqual(quoteCvd(bars),[3,1,1,null,-4,-3]);
 assert.deepEqual(quoteCvd(bars.slice(1,3)),[-2,-2])
});

test('CVD 标题显示最新累计值，光标移到历史列时保持更新',()=>{
 const labels=[];
 const ctx={W:800,H:200,line(){},box(){},text(t){if(String(t).startsWith('累计净上调'))labels.push(t)}};
 const g={bars:[{count:3,delta:3},{count:2,delta:-2}],left:0,axis:700,x:i=>i*20,hover:0};
 drawCvd(ctx,g);
 g.bars[1].delta=-3;
 drawCvd(ctx,g);
 assert.deepEqual(labels,['累计净上调 1','累计净上调 0'])
});
