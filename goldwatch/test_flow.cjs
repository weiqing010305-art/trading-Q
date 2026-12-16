const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const S={minutes:5,foot:false,profile:true,cursor:1797308683};
const clamp=(x,a,b)=>Math.min(b,Math.max(x,a));
const {flowBuckets,depthClusters,flowLayout,flowWindow,zoomFlowAt}=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'static/flow.js'),'utf8')+'\n;({flowBuckets,depthClusters,flowLayout,flowWindow,zoomFlowAt})',{S,clamp});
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

test('放大到足迹再缩小，鼠标下的时间、OHLC、报价数和净变动保持一致',()=>{
 const moves=Array.from({length:900},(_,i)=>[S.cursor-300+Math.floor(i/3),3600+i%7/100,i%3-1]);
 for(const width of [420,1120,1856]){
  for(const fraction of [0,.25,.519,.99]){
   S.flowZoom=null;
   let g=flowLayout(width);
   const x=g.left+fraction*(g.right-g.left),seconds=g.seconds;
   const read=()=>{
    const {bars}=flowBuckets(moves,g.start,g.end,g.seconds,g.foot?3:1);
    const b=bars[Math.floor((x-g.left)/g.dx)];
    return [b.time,b.open,b.high,b.low,b.close,b.count,b.delta]
   };
   const before=read();
   for(let i=0;i<12&&!g.foot;i++){
    S.flowZoom=zoomFlowAt(g,x,1.45);
    g=flowLayout(width);
    assert.equal(g.seconds,seconds);
    assert.deepEqual(read(),before);
   }
   assert.ok(g.foot&&g.dx>=56);
   for(let i=0;i<14&&S.flowZoom;i++){
    S.flowZoom=zoomFlowAt(g,x,1/1.45);
    g=flowLayout(width);
    assert.deepEqual(read(),before)
   }
   assert.ok(!S.flowZoom&&!g.foot)
  }
 }
});
test('局部缩放固定历史位置，拖到末端跟随更新，回放不越过截止时间',()=>{
 S.flowZoom=null;
 const g=flowLayout(1250),cursor=S.cursor;
 S.flowZoom=zoomFlowAt(g,550,14);
 const past=flowLayout(1250);
 S.cursor+=6;
 assert.equal(flowLayout(1250).first,past.first);
 S.flowZoom=flowWindow(g,past.count,Number.POSITIVE_INFINITY);
 assert.equal(flowLayout(1250).end,S.cursor);
 S.cursor+=8;
 assert.equal(flowLayout(1250).end,S.cursor);
 S.flowZoom=flowWindow(flowLayout(1250),past.count,0);
 assert.equal(flowLayout(1250).start,S.cursor-300);
 S.cursor=cursor;S.flowZoom=null
});

test('足迹周期按整分钟对齐，切换屏宽和深度设置不改变根数',()=>{
 const before={...S};
 try{
  Object.assign(S,{foot:true,footCount:20,depthSeconds:3,minutes:15,flowZoom:null});
  for(const seconds of [60,180,300,900,1800,3600]){
   S.footSeconds=seconds;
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
  S.foot=false;
  const depth=flowLayout(1440);
  assert.equal(depth.seconds,3);
  assert.equal(depth.end-depth.start,900)
 }finally{Object.assign(S,before)}
});
test('历史价位汇总与逐笔拼接保留开高低收、平价和净变动',()=>{
 const ticks=[[0,10,0],[1,10.01,1],[2,10,-1],[60,11,0],[120,12,1]];
 const prior=[{time:0,open:10,high:10.01,low:10,close:10,rows:[[10,1,1,0],[10.01,0,0,1]]}];
 for(const grid of [1,10]){
  assert.deepEqual(flowBuckets(ticks.slice(3),0,120,60,grid,prior),flowBuckets(ticks,0,120,60,grid))
 }
});
