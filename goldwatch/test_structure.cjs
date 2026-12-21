'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const {inspectStructure,detectGap,activeZones,alignedBars,chartStructure,structureLayers}=vm.runInNewContext(
 fs.readFileSync(path.join(__dirname,'static/structure.js'),'utf8')+
 '\n;({inspectStructure,detectGap,activeZones,alignedBars,chartStructure,structureLayers})'
);
const flat=[100,101,99,100];
const rows=list=>list.map((r,i)=>[i*300,...r]);
const base=[...Array(15).fill(flat),[100,104,99,100],flat,flat,flat,[100,101,98,99]];
const impulse=[100,108,99,107];
const follow=[107,109,105,108];
const analyze=(...extra)=>inspectStructure(rows([...base,...extra]));
const breaks=m=>m.events.filter(e=>['BOS','CHoCH'].includes(e.name));
const {priorLevels,sessionRanges}=vm.runInNewContext(
 fs.readFileSync(path.join(__dirname,'static/structure_layers.js'),'utf8')+
 '\n;({priorLevels,sessionRanges})'
);

test('等高等低从第二次确认开始，越界后回退可恢复，收回与突破分开标识',()=>{
 const highs=rows([...base,[100,104.1,99,100],flat,flat,flat,flat,[100,105,99,103]]);
 for(const bars of [highs,highs.map(([t,o,h,l,c])=>[t,200-o,200-l,200-h,200-c])]){
  const side=bars===highs?'EQH':'EQL';
  const find=n=>chartStructure(bars.slice(0,n),false).pools.find(p=>p.name===side);
  assert.equal(find(24),undefined);
  assert.equal(find(25).index,24);
  assert.equal(find(25).ended,null);
  assert.equal(find(26).ended,25);
  assert.equal(find(26).reclaimed,true);
  assert.equal(find(25).ended,null);
  bars[25][4]=bars[25][bars===highs?2:3];
  assert.equal(find(26).reclaimed,false)
 }
});
test('摆动点分类和回撤需要对侧确认，最深回撤按影线计算',()=>{
 const bars=rows([...base,flat,flat,flat,flat]);
 assert.equal(inspectStructure(bars.slice(0,-1)).retracement,null);
 const m=inspectStructure(bars);
 assert.equal(m.pivots.map(p=>p.label).join(','),'H,L');
 assert.equal(m.retracement.index,23);
 assert.equal(m.retracement.mid,101);
 assert.equal(m.retracement.beginIndex,15);
 assert.equal(m.retracement.endIndex,19);
 const reversed=inspectStructure(bars.map(([t,o,h,l,c])=>[t,200-o,200-l,200-h,200-c])).retracement;
 assert.equal(reversed.up,true);
 assert.equal(reversed.beginIndex,15);
 assert.equal(reversed.endIndex,19);
 assert.equal(reversed.index,23);
 assert.equal(m.retracement.current,2/6);
 assert.equal(m.retracement.deepest,3/6);
 const invalid=inspectStructure([...bars,[7200,100,105,99,103]]).retracement;
 assert.equal(invalid.ended,24);
 assert.equal(invalid.current,null);
 assert.equal(breaks(analyze(impulse))[0].from,19)
});
test('前日和上周按原始 MT5 日界取值，周一跳过周末，同日及未来不可见',()=>{
 const monday=Date.UTC(2026,9,26)/1000,day=86400,offset=7200;
 const daily=[[-7,108,89],[-3,104,90],[0,200,20],[1,300,10]].map(([n,h,l])=>[monday+n*day,100,h,l,100]);
 const bars=[[monday-offset,100,106,91,100]];
 const levels=priorLevels(daily,bars,offset);
 assert.equal(levels.map(l=>l.price).join(','),'104,90,108,89');
 assert.equal(levels.map(l=>l.broken).join(','),'true,false,false,false');
 assert.equal(priorLevels(daily.slice(2),bars,offset).length,0)
});
test('图表时间早八点至次日早八点仅标记伦敦和纽约',()=>{
 const bars=Array.from({length:24},(_,i)=>[Date.UTC(2026,0,6)/1000+i*3600,...flat]);
 const ranges=sessionRanges(bars,3600);
 assert.equal(ranges.map(r=>[r.name,r.index,r.end].join('/')).join(','),'伦敦/8/16,纽约/13/21')
});
test('纽约跨午夜与伦敦重叠，时段高低不使用后续 K 线',()=>{
 const bars=Array.from({length:10},(_,i)=>[Date.UTC(2026,0,6)/1000+(13+i)*3600,100,101+i,99-i,100]);
 const ranges=sessionRanges(bars,3600);
 const ny=ranges.find(r=>r.name==='纽约');
 assert.equal(ny.end,8);
 assert.equal(ny.points[0].high,101);
 assert.equal(ny.points[8].low,91);
 assert.equal(ranges.find(r=>r.name==='伦敦').end,3);
 assert.equal(sessionRanges(bars,14400).length,0)
});

test('主结构等待左右各四根，内部结构各两根，等高不计',()=>{
 const prefix=rows(base.slice(0,-1));
 assert.equal(inspectStructure(prefix).pivots.length,0);
 assert.equal(inspectStructure(prefix,true).pivots[0].confirmed,17);
 assert.equal(analyze().pivots[0].confirmed,19);
 assert.equal(inspectStructure(rows([...base.slice(0,-1),base[15]])).pivots.length,0)
});
test('扫高、微幅越界、单次弱突破不会翻转方向',()=>{
 assert.equal(analyze([101,105,100,103]).events[0].name,'扫前高');
 assert.equal(analyze([100,105,100,104.01]).bias,0);
 const weak=[104.8,105.5,104.5,105];
 assert.equal(analyze(weak).bias,0);
 assert.equal(breaks(analyze(weak,weak,weak)).length,1);
 assert.equal(analyze(weak,[104,105,102,103],weak).bias,0)
});
test('首次突破为 BOS，反向破低才记 CHoCH，事件保留确认时间',()=>{
 const m=analyze(impulse,follow,flat,flat,[100,101,95,96]);
 assert.equal(breaks(m).map(e=>e.name).join(','),'BOS,CHoCH');
 assert.equal(breaks(m)[0].t,20*300);
 assert.equal(m.bias,-1)
});
test('缺口至少 0.12 ATR，要求中棒同向且实体足够大',()=>{
 const gap=(mid,low)=>detectGap(rows([flat,mid,[105,106,low,105]]),2,2);
 assert.equal(gap(impulse,101.1),null);
 assert.equal(gap([104,105,100,103],103),null);
 assert.equal(gap([100,105,99,100.5],103),null);
 assert.equal(gap(impulse,103).bottom,101)
});
test('突破时缺少 FVG 不提前画 OB，下一根确认后才可见',()=>{
 assert.equal(analyze(impulse).blocks.length,0);
 assert.equal(analyze(impulse,flat).blocks.length,0);
 const m=analyze(impulse,follow);
 assert.equal(m.blocks.length,1);
 assert.equal(m.blocks[0].index,21);
 assert.equal(m.blocks[0].anchor,19);
 assert.equal(m.gaps[0].bottom,101);
 assert.equal(m.gaps[0].top,105);
 assert.equal(m.gaps[0].firstTouch,null);
 const partial=analyze(impulse,follow,[105,106,103,104]);
 assert.equal(partial.gaps.length,0);
 assert.equal(partial.history.find(z=>z.name==='FVG').filled,.5);
 const filled=analyze(impulse,follow,[105,106,98,104]);
 assert.equal(filled.blocks.length,0);
 assert.equal(filled.gaps.length,0)
});
test('镜像看跌，首次触及不会被后续浅回测重置',()=>{
 const mirror=rows([...base,impulse,follow]).map(([t,o,h,l,c])=>[t,200-o,200-l,200-h,200-c]);
 const m=inspectStructure(mirror);
 assert.equal(m.bias,-1);
 assert.equal(m.blocks[0].up,false);
 assert.equal(m.gaps[0].up,false);
 const bars=[...mirror,[6600,94,98,92,96],[6900,96,97,90,91]];
 const history=[];
 assert.equal(activeZones(m.gaps,bars,3,history).length,0);
 const z=history[0];
 assert.equal(z.firstTouch,22);
 assert.equal(z.ended,22);
 assert.equal(z.filled,.75);
 assert.equal(activeZones(m.gaps,[...bars,[7200,96,99,90,98]],3).length,0)
});
test('多周期排除未来和 MT5 形成棒',()=>{
 const input=rows([flat,flat,flat]);
 const minutes=input.map((bar,i)=>[i*60,...bar.slice(1)]);
 assert.equal(alignedBars(minutes,'M1',119,false).length,1);
 assert.equal(alignedBars(minutes,'M1',120,false).length,2);
 assert.equal(alignedBars(minutes,'M1',240,true).length,2);
 assert.equal(alignedBars(input,'M5',599,false).length,1);
 assert.equal(alignedBars(input,'M5',600,false).length,2);
 assert.equal(alignedBars(input,'M5',1200,true).length,2);
 assert.equal(alignedBars(input,'M15',899,false).length,0)
});
test('FVG 首触即结束，OB 触及远端才失效，回放后退不透露未来',()=>{
 const bars=rows([...base,impulse,follow,[105,106,103,104],[105,106,98,104],[100,101,98,100]]);
 const full=chartStructure(bars,false);
 const gap=full.history.find(z=>z.name==='FVG'&&z.index===21);
 assert.equal(gap.ended,22);
 assert.equal(gap.filled,.5);
 const blockEnd=m=>m.history.find(z=>z.name==='OB'&&z.index===21).ended;
 assert.equal(blockEnd(full),23);
 const before=chartStructure(bars.slice(0,22),false);
 assert.equal(before.gaps[0].ended,null);
 assert.equal(before.gaps[0].filled,0);
 assert.equal(before.history.length,0);
 assert.equal(blockEnd(chartStructure(bars,false)),23);
 bars[23][3]=104;
 assert.equal(blockEnd(chartStructure(bars,false)),24)
});
test('看涨看跌 FVG 只碰近端也隐藏，首触区不占用未回补区标签',()=>{
 for(const up of [true,false]){
  const zones=(up?[94,95]:[106,105]).map((bottom,index)=>({name:'FVG',index,up,top:bottom+1,bottom}));
  const bars=rows([flat,flat,[100,105,96,100]]);
  const active=activeZones(zones,bars,1);
  assert.equal(active.length,1);
  assert.equal(active[0].index,0);
  assert.equal(active[0].firstTouch,null)
 }
});
test('超出标签上限的有效区域不会误标为回补',()=>{
 const bars=rows(Array(8).fill(flat));
 const zones=Array.from({length:5},(_,index)=>({name:'FVG',index,up:true,top:96,bottom:95}));
 const history=[],active=activeZones(zones,bars,3,history);
 assert.equal(active.length,3);
 assert.equal(history.length,2);
 assert.ok(history.every(z=>z.ended===null&&z.firstTouch===null))
});
test('所有显示模式隐藏已回补 FVG 和失效 OB，回退后恢复有效区域',()=>{
 const bars=rows([...base,impulse,follow,[105,106,103,104],[105,106,101,104],[105,106,98,104]]);
 for(const mode of ['dim','detail','recent']){
  const names=n=>{
   const m=chartStructure(bars.slice(0,n),false);
   const {active,past}=structureLayers(m,mode,true,true,true);
   return [...active,...past].filter(z=>z.index===21).map(z=>z.name).join(',')
  };
  assert.equal(names(22),'FVG,OB');
  assert.equal(names(23),'OB');
  assert.equal(names(24),'OB');
  assert.equal(names(25),'');
  assert.equal(names(23),'OB');
  assert.equal(names(22),'FVG,OB')
 }
});
test('三档显示保留原事件并遵循结构、FVG 和 OB 开关',()=>{
 const m=analyze(impulse,follow,[105,106,98,104]);
 m.history.push({name:'FVG',ended:null,filled:0},{name:'OB',ended:null,filled:0});
 m.events=Array.from({length:20},(_,index)=>({index}));
 for(const mode of ['dim','detail']){
  const layer=structureLayers(m,mode,true,true,false);
  assert.equal(layer.events.length,20);
  assert.equal(layer.past.length,1);
  assert.equal(layer.past[0].name,'FVG');
  const onlyOB=structureLayers(m,mode,false,false,true);
  assert.equal(onlyOB.events.length+onlyOB.pivots.length,0);
  assert.equal(onlyOB.past.length,1);
  assert.equal(onlyOB.past[0].name,'OB')
 }
 const recent=structureLayers(m,'recent',true,true,true);
 assert.equal(recent.events[0].index,8);
 assert.equal(recent.past.length,0);
 assert.equal(m.events.length,20)
});
test('回撤区域单色，仅加深 50%–61.8%，上下行镜像，失效后清除',()=>{
 const draw=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'static/structure.js'),'utf8')+'\ndrawFibBands');
 for(const end of [100,300]){
  const boxes=[],lines=[],ctx={box:(...v)=>boxes.push(v),line:(...v)=>lines.push(v)};
  const r={begin:200,end,beginIndex:3,endIndex:10,ended:null};
  for(const ended of [null,12])draw(ctx,{...r,ended},i=>i*10,p=>400-p,0,-1,[]);
  assert.equal(boxes.length,6);
  assert.equal(new Set(boxes.map(b=>b[4].slice(0,7))).size,1);
  assert.deepEqual(boxes.map(b=>b[4].slice(-2)),['0e','0e','0e','30','0e','0e']);
  assert.ok(boxes.every(([x,,w,h])=>x===30&&w===70&&h>0));
  assert.equal(lines.length,2);
  for(const [i,pct] of [50,61.8].entries()){
   const yy=400-(end+(r.begin-end)*pct/100);
   assert.deepEqual(lines[i].slice(0,4),[30,yy,100,yy])
  }
 }
});

test('伦敦与纽约按各自夏令时切换',()=>{
 for(const [month,day,expected] of [[0,6,[8,13]],[2,17,[8,12]],[6,6,[7,12]]]){
  const start=Date.UTC(2026,month,day)/1000;
  const bars=Array.from({length:24},(_,i)=>[start+i*3600,...flat]);
  assert.deepEqual(Array.from(sessionRanges(bars,3600),r=>r.index),expected)
 }
})
