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
 const rows=Array.from({length:10},(_,i)=>[Date.UTC(2026,0,6)/1000+(8+i)*3600,100,i===9?104:103,98,101]);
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
   const shapes=v=>v.unicorns.filter(z=>z.index<n).map(z=>[z.breaker,z.gap,z.index,z.top,z.bottom,z.up]);
   assert.deepEqual(shapes(full),shapes(prefix));
   assert.ok(prefix.extra.every(z=>z.ended===null&&z.index>z.source))
  }
 }
});

const {unicornZones,dailySnapshot,nyMidnightOpen,biasPanel}=vm.runInNewContext(
 code+'\n;({unicornZones,dailySnapshot,nyMidnightOpen,biasPanel})',
 {px:v=>v.toFixed(2),fmt:(v,n)=>v.toFixed(n)});
test('独角兽要求同向且同一突破段，排除擦边、已触及缺口和已失效 BB',()=>{
 const rows=Array.from({length:10},(_,i)=>[i,108,109,106,107]);
 const bb={name:'BB',up:true,index:6,sweep:2,broken:5,top:105,bottom:100,ended:null};
 const gap={name:'FVG',up:true,index:4,top:104,bottom:102,firstTouch:null};
 const pick=(g,b=bb)=>unicornZones(rows,{gaps:[],history:g.map(p=>({...gap,...p}))},[b]);
 assert.equal(pick([{up:false},{index:2},{index:7},{bottom:105,top:106},{firstTouch:6}]).length,0);
 assert.equal(pick([{}],{...bb,ended:6}).length,0);
 const [z]=pick([{}, {index:5,bottom:101,top:106}]);
 assert.equal(z.index,6);
 assert.equal(z.gap,5);
 assert.equal(z.ratio,.8);
 assert.equal(z.top,105);
 assert.equal(z.bottom,101);
 assert.equal(pick([{}, {index:6,bottom:100,top:106}],{...bb,index:5})[0].gap,4)
});
test('多空独角兽延迟一棒确认，首次触及与收盘失效分开，失效优先',()=>{
 const bars=[[0,96,99,94,97],[1,97,98,95,96],[2,96,99,95,97],[3,97,107,96,106],
  [4,106,109,103,105],[5,105,107,101,106],[6,106,108,98,99]];
 for(const rows of [bars,mirror(bars)]){
  const up=rows===bars;
  const bb={name:'BB',up,index:3,sweep:1,broken:3,top:up?104:100,bottom:up?100:96};
  const gap={name:'FVG',up,index:4,top:up?103:101,bottom:up?99:97,firstTouch:5};
  const calc=n=>unicornZones(rows.slice(0,n),{history:n>4?[gap]:[],gaps:[]},[bb])[0];
  assert.equal(calc(4),undefined);
  assert.equal(calc(5).index,4);
  assert.equal(calc(5).firstTouch,null);
  assert.equal(calc(6).firstTouch,5);
  assert.equal(calc(6).filled,2/3);
  assert.equal(calc(7).ended,6);
  const [fail]=unicornZones([...rows.slice(0,5),rows[6]],{gaps:[gap],history:[]},[bb]);
  assert.equal(fail.ended,5);
  assert.equal(fail.firstTouch,null)
 }
});
test('日内偏向排除当天和未来日线，只按有效的前两日判断',()=>{
 const d=86400,rows=[[d,100,103,96,100],[2*d,99,106,94,103],[3*d,106,999,0,999]];
 const daily=dailySnapshot(rows,3*d);
 assert.deepEqual(daily,dailySnapshot(rows.slice(0,2),3*d));
 assert.equal(daily.sweep,'双侧越界');
 assert.equal(daily.location,.75);
 assert.equal(daily.bias,null);
 assert.equal(dailySnapshot(rows,11*d),null);
 const view={levels:[{name:'高',price:105,high:true},{name:'低',price:97,high:false}],unicorns:[]};
 const panel=biasPanel(daily,[{name:'昨高',price:104,broken:true}],view,[3*d,99,103,97,100],98,'M15');
 assert.match(panel.text,/上方未扫 高 105.00/);
 assert.match(panel.text,/纽约零点 高于 98.00/);
 assert.match(panel.text,/昨收位置 上半 75.0%/)
});
test('纽约午夜按当地夏冬令和经纪商时差定位，缺失时不跨日补值',()=>{
 for(const stamp of ['2026-07-10T04:00Z','2026-01-08T05:00Z','2026-03-08T05:00Z','2026-11-01T04:00Z']){
  const t=Date.parse(stamp)/1000,offset=7200;
  const rows=[[t-86400+offset,98],[t+offset,99],[t+offset+900,100]];
  assert.equal(nyMidnightOpen(rows,t+36000,offset),99);
  assert.equal(nyMidnightOpen([rows[0],rows[2]],t+36000,offset),null)
 }
});

test('MB 需未扫取的失败摆动及收盘穿越，回测保留，反穿失效，多空镜像',()=>{
 const bars=[[0,103,104,102,103],[1,103,110,103,108],[2,108,109,103,104],
  [3,104,108,104,107],[4,107,107,97,98],[5,98,99,95,96],[6,96,103,95,97],[7,97,104,96,103]];
 for(const rows of [bars,mirror(bars)]){
  const up=rows===bars;
  const zones=(n,events=[],confirmed=4)=>reverseZones(rows.slice(0,n),{
   series,events,gaps:[],blocks:[],history:[{...source,name:'OB',up,ended:4}],
   pivots:[{index:1,confirmed:2,high:up,p:up?110:90},{index:3,confirmed,high:up,p:up?108:92}]
  });
  assert.equal(zones(5).length,0);
  assert.equal(zones(8,[],6).length,0);
  assert.equal(zones(8,[{name:up?'扫前高':'扫前低',index:4,up:!up}]).length,0);
  const mb=zones(6)[0];
  assert.equal(mb.name,'MB');
  assert.equal(mb.up,!up);
  assert.equal(mb.index,5);
  assert.equal(mb.firstTouch,null);
  assert.equal(zones(7)[0].firstTouch,6);
  assert.equal(zones(7)[0].ended,null);
  assert.equal(zones(8)[0].ended,7)
 }
});
test('MB 多空共用一个名额，同棒按原块时间，失效后恢复最近有效块',()=>{
 const visible=vm.runInNewContext(code+'\n;visibleFlips');
 const old={name:'MB',index:3,source:1,up:true,ended:null};
 const fresh={...old,index:7,up:false,source:4},bb={...old,name:'BB'};
 const list=[old,bb,fresh,{...fresh,source:2}];
 assert.deepEqual(visible(list),[bb,fresh]);
 fresh.ended=8;
 assert.deepEqual(visible(list.slice(0,3)),[old,bb])
});
