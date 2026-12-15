'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const S={page:'analysis',lowerPA:'er'};
const {candleAxis,subView}=vm.runInNewContext(
 fs.readFileSync(path.join(__dirname,'static/charts.js'),'utf8')+'\n;({candleAxis,subView})',
 {S,structureSeconds:{M15:900,H1:3600,D1:86400}}
);
const rows=Array.from({length:600},(_,i)=>[1700000000+i*86400]);
const data=rows.map((_,i)=>({er:i/600,loc:i/1200,atr:i+1}));
function render(axis,closed,metric){
 const points=[],ticks=[];
 S.lowerPA=metric;
 S.structure={series:data.slice(0,closed)};
 subView({W:1150,H:200,line(x,y,x1,y1,color){
  if(color!=='#f4c673')return;
  if(!points.length)points.push([x,y]);
  points.push([x1,y1])
 },text(t,x,y){if(y===188)ticks.push([t,x])}}, {...axis,hover:null});
 assert.equal(ticks.length,axis.ticks.length);
 axis.ticks.forEach(({xx,label},i)=>assert.deepEqual(ticks[i],[label,Math.max(38,xx)]));
 return points
}
test('主副图同一横坐标，按可见区间取值而非固定 80 根',()=>{
 for(const tf of ['D1','H1','M15'])for(const zoom of [18,80,0,350])for(const pan of [0,193,580])for(const gutter of [0,56]){
  const axis=candleAxis(1150,rows,pan,zoom,gutter,tf);
  for(const metric of ['er','atr','loc']){
   const points=render(axis,axis.end,metric);
   const max=metric==='atr'?axis.end*1.05:1;
   assert.equal(points.length,axis.count);
   points.forEach(([x,y],i)=>{
    assert.equal(x,axis.x(i));
    assert.equal(axis.indexAt(x),i);
    assert.equal(y,176-data[axis.start+i][metric]/max*148)
   })
  }
 }
});
test('未收盘 K 线占位，指标终点停留在前一根',()=>{
 const axis=candleAxis(1150,rows,0,127,56,'D1');
 const points=render(axis,rows.length-1,'er');
 assert.equal(points.length,126);
 assert.equal(points.at(-1)[0],axis.x(125))
});
