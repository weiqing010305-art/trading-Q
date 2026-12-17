'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const code=['structure','structure_layers','ict'].map(file=>
 fs.readFileSync(path.join(__dirname,'static',file+'.js'),'utf8')).join('\n');
const {reverseZones,protectedSwing,groupLiquidity,liquiditySources,sessionRanges,inspectStructure,ictView}=
 vm.runInNewContext(code+'\n;({reverseZones,protectedSwing,groupLiquidity,liquiditySources,sessionRanges,inspectStructure,ictView})');
const mirror=bars=>bars.map(([t,o,h,l,c])=>[t,200-o,200-l,200-h,200-c]);
const series=Array.from({length:24},()=>({atr:2}));
const source={index:0,up:true,top:102,bottom:98,ended:1};
function flips(rows,name,events=[],up=true){
 return reverseZones(rows,{events,series,gaps:[],blocks:[],history:[{...source,up,name}]})
}
test('IFVG 首触隐藏原区，影线和微幅穿越不反转，收盘确认后下一根才算回测',()=>{
 const bars=[[0,103,104,103,104],[1,104,105,97,101],[2,101,102,97,97.9],
  [3,98,101,96,97],[4,96,97,95,96],[5,96,98,94,96],[6,96,104,95,103]];
 for(const rows of [bars,mirror(bars)]){
  const prefix=n=>flips(rows.slice(0,n),'FVG',[],rows===bars)[0];
  assert.equal(prefix(3),undefined);
  assert.equal(prefix(4).index,3);
  assert.equal(prefix(4).up,rows!==bars);
  assert.equal(prefix(5).ended,null);
  assert.equal(prefix(6).firstTouch,5);
  assert.equal(prefix(7).ended,5);
  assert.equal(prefix(7).invalid,6)
 }
});
test('BB 先扫取，击穿与反向 CHoCH 可交换顺序，五根内确认，回测不直接失效',()=>{
 const bars=Array.from({length:13},(_,i)=>[i,101,103,97,i<4?100:i===12?103:96]);
 for(const rows of [bars,mirror(bars)]){
  const up=rows!==bars;
  const bb=(change,sweep,n=13)=>flips(rows.slice(0,n),'OB',[
   {name:up?'扫前低':'扫前高',index:sweep,up},{name:'CHoCH',index:change,up}
  ].filter(e=>e.index<n),!up)[0];
  assert.equal(bb(9,1,9),undefined);
  assert.equal(bb(10,1),undefined);
  assert.equal(bb(4,0),undefined);
  assert.equal(bb(4,5),undefined);
  assert.equal(bb(3,2).index,4);
  assert.equal(bb(9,4).index,9);
  assert.equal(bb(9,4).firstTouch,10);
  assert.equal(bb(9,4,12).ended,null);
  assert.equal(bb(9,4).ended,12)
 }
});
test('突破时只用已确认保护点，弱端延后，影线扫取不改变保护方向',()=>{
 const bars=Array.from({length:10},(_,i)=>[i,102,104,i===8?95:100,i===9?96:103]);
 const pivots=[{index:1,confirmed:3,p:98,high:false},{index:3,confirmed:5,p:100,high:false},
  {index:5,confirmed:7,p:108,high:true}];
 for(const rows of [bars,mirror(bars)]){
  const up=rows===bars;
  const at=n=>protectedSwing(rows.slice(0,n),{series,events:n>4?[{name:'BOS',index:4,up}]:[],
   pivots:pivots.filter(p=>p.confirmed<n).map(p=>up?p:{...p,p:200-p.p,high:!p.high})});
  assert.equal(at(4).strong,undefined);
  assert.equal(at(5).strong.index,1);
  assert.equal(at(7).weak,undefined);
  assert.equal(at(8).range.mid,up?103:97);
  assert.equal(at(9).strong.since,4);
  assert.equal(at(10).strong,undefined)
 }
});
test('同侧流动性合并保留来源与外沿，按优先级每侧最多三条',()=>{
 const levels=[101,102,103,104,99,98,97,96].map(price=>({price,high:price>100,index:2,rank:3,name:'摆动'}));
 const groups=groupLiquidity(levels,[{name:'昨高',index:5,price:104.1},{name:'上周低',index:4,price:95.95}],100,1);
 assert.equal(groups.length,6);
 assert.equal(groups[0].price,104.1);
 assert.equal(groups[0].index,5);
 assert.equal(groups[0].sources.length,2);
 assert.equal(groups[3].price,95.95)
});
test('时段结束才建立价位，扫取后移除，残缺时段不建立',()=>{
 const rows=Array.from({length:10},(_,i)=>[(8+i)*3600,100,i===9?104:103,98,101]);
 const calc=b=>liquiditySources(b,{pools:[],pivots:[]},sessionRanges(b,3600),false,3600);
 assert.equal(calc(rows.slice(0,8)).levels.length,0);
 assert.equal(calc(rows.slice(1)).levels.length,0);
 assert.equal(calc(rows.slice(0,9)).levels.length,2);
 assert.equal(calc(rows).levels.length,1);
 assert.equal(calc(rows).swept[0].reclaimed,true)
});
test('追加行情不会更改过去的 IFVG 和 BB 确认时间，主内部结构独立',()=>{
 let seed=52,price=1000;
 const rnd=()=>((seed=seed*16807%2147483647)/2147483647);
 const bars=Array.from({length:900},(_,i)=>{
  const o=price;price+=(rnd()-.5)*10;
  return [i*900,o,Math.max(o,price)+rnd(),Math.min(o,price)-rnd(),price]
 });
 for(const internal of [false,true]){
  const calc=b=>ictView(b,inspectStructure(b,internal),internal,900,[]);
  const full=calc(bars);
  assert.ok(full.flips.length>5);
  for(const n of [110,278,490,735]){
   const prefix=calc(bars.slice(0,n));
   const ids=z=>z.filter(a=>a.index<n).map(a=>[a.source,a.index,a.name,a.up]);
   assert.deepEqual(ids(full.flips),ids(prefix.flips));
   assert.ok(prefix.extra.every(z=>z.ended===null&&z.index>z.source))
  }
 }
});
