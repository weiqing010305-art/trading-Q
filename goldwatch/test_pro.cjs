const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'static',name+'.js'),'utf8');
const {simulate,quoteTime,report,validProtection,markImbalances,bookDiff,portfolio,maxLots,matchTick,riskLots,closedTrades,sideTotals,stageTargets}=vm.runInNewContext(
 read('practice')+'\n'+read('flow')+'\n;({simulate,quoteTime,report,validProtection,markImbalances,bookDiff,portfolio,maxLots,matchTick,riskLots,closedTrades,sideTotals,stageTargets})');
test('模拟成交按买卖方向取价，处理滑点、分批退出和跳空止损',()=>{
 const long={dir:1,kind:'market',qty:3,slip:.25,sl:90,tp:110};
 simulate(long,[1000,100,101,0]);
 assert.equal(long.entry,101.25);
 const p=simulate(long,[2000,104,105,0],1);
 assert.equal(p.profit,2.5);
 assert.equal(long.qty,2);
 const stop=simulate(long,[3000,88,89,0]);
 assert.equal(stop.reason,'止损');
 assert.equal(stop.price,87.75);
 assert.equal(stop.profit,-27);
 assert.equal(long.qty,0);
 assert.equal(report([p,stop]).dd,27);
 assert.equal(report([p,stop]).net,-24.5)
});
test('空单限价以 Bid 触发，以 Ask 止盈，限价不会按更差价格开仓',()=>{
 const o={dir:-1,kind:'limit',qty:1,trigger:102,slip:.5,tp:95};
 simulate(o,[1000,101,103,0]);
 assert.equal(o.entry,undefined);
 simulate(o,[2000,102,103,0]);
 assert.equal(o.entry,102);
 assert.equal(simulate(o,[3000,94,96,0]),undefined);
 assert.equal(simulate(o,[4000,94,95,0]).profit,6.5)
});
test('突破单不提前成交，同毫秒保持顺序',()=>{
 const o={dir:1,kind:'stop',trigger:110,qty:1,slip:0,sl:98,tp:113};
 simulate(o,[1000,100,101,0]);
 assert.equal(o.entry,undefined);
 simulate(o,[1000,109,111,1]);
 assert.equal(o.entry,111);
 const r=simulate(o,[1000,114,115,2]);
 assert.ok(r.closed>o.opened);
 assert.ok(o.opened>quoteTime([1000,100,101,0]));
 assert.ok(validProtection(1,100,98,110));
 assert.ok(!validProtection(-1,100,98,110))
});
test('三档连续对角失衡，不跨空价位',()=>{
 const b={rows:new Map([[10,{down:1,up:2}],[11,{down:2,up:3}],[12,{down:2,up:6}],[13,{down:2,up:8}],[15,{down:3,up:60}]])};
 markImbalances(b,3);
 assert.equal(b.stack.size,3);
 assert.ok(!b.imb.has(15));
 markImbalances(b,5);assert.equal(b.stack.size,0);
 markImbalances(b,0);assert.equal(b.imb.size,0)
});
test('只比较连续帧的同侧价格档，缺帧不推算撤单',()=>{
 const a=[1,[[[101,20]],[[99,10]]]],b=[2,[[[101,12]],[[98,20]]]];
 assert.deepEqual(Array.from(bookDiff(b,a),r=>r.delta),[-8,-10,20]);
 b[0]=3;
 assert.equal(bookDiff(b,a).length,0)
})

test('模拟价格相邻或靠近上下边界时，标签分开且价格线不移位',()=>{
 const S={};
 const {orderLayout,orderHandle}=vm.runInNewContext(read('practice')+'\n;({orderLayout,orderHandle})',{S});
 for(const center of [11,90,169]){
  const o={sl:99,entry:100,tp:101};
  const tags=S.orderHits=orderLayout(o,null,p=>center+100-p,10,170,500,108);
  assert.equal(tags.length,3);
  for(const [i,t] of tags.entries()){
   assert.equal(t.level,center+100-t.price);
   assert.ok(t.y-t.height/2>=10&&t.y+t.height/2<=170);
   if(i)assert.ok(t.y-tags[i-1].y>=t.height);
   assert.ok(t.left>392&&t.right<500);
   assert.equal(orderHandle({x:t.left+1,y:t.y})?.field,t.field==='entry'?undefined:t.field);
   assert.equal(orderHandle({x:t.left-1,y:t.y}),undefined)
  }
 }
 const pending=orderLayout({trigger:100},null,p=>p,10,170,500,95);
 assert.equal(pending[0].label,'挂单');
 assert.equal(pending[0].level,100)
})

test('按全账户净值扣除已用预付款，市价可开手数包含点差、滑点和合约规格',()=>{
 const q=[1000,3653.53,3654.03,0],o={qty:1,dir:1,entry:3656.19,slip:0};
 const orders=[o,{qty:1,dir:-1,kind:'limit',trigger:3700}];
 const {free,equity,margin}=portfolio(orders,985.13,20,q);
 assert.equal(equity.toFixed(2),'982.47');
 assert.equal(margin.toFixed(2),'182.81');
 assert.equal(free.toFixed(2),'799.66');
 assert.equal(maxLots(1,free,100,20,q,0),.04);
 assert.equal(maxLots(-1,free,50,20,q,0),.08);
 assert.equal(maxLots(1,183,100,20,q,0),0);
 assert.equal(maxLots(1,183.2015,100,20,q,0),.01);
 assert.equal(maxLots(1,183.2015,100,20,q,.01),0);
 assert.equal(portfolio(orders,985.13,20,null).free,null);
 orders.push({qty:4,dir:-1,entry:3653.53,slip:0});
 const after=portfolio(orders,985.13,20,q);
 assert.equal(after.pnl.toFixed(2),'-4.66');
 assert.equal(maxLots(1,after.free,100,20,q,0),0);
 const fill=simulate(orders[2],q,1);
 const partial=portfolio(orders,985.13+fill.profit,20,q);
 assert.equal(partial.equity,after.equity);
 assert.equal(maxLots(1,partial.free,100,20,q,0),.01)
});
test('同一报价先平多笔再依序触发挂单，资金不足的挂单不成交',()=>{
 const pending={dir:1,qty:1,kind:'stop',trigger:104,slip:0};
 const orders=[{...pending,id:1},{id:2,dir:1,qty:1,entry:100,tp:105,slip:0},
  {id:3,dir:-1,qty:1,entry:100,sl:105,slip:0},{...pending,id:4}];
 const book={orders,leverage:10,balanceAt:()=>22,realized:0,closed:[],opened:new Set(),rejected:[]};
 matchTick(book,[1000,102,103,0]);
 assert.equal(book.orders.length,4);
 matchTick(book,[2000,105,106,0]);
 assert.deepEqual(book.closed.map(o=>o.id),[2,3]);
 assert.equal(book.realized,-1);
 assert.equal(book.orders.length,1);
 assert.equal(book.orders[0].id,1);
 assert.equal(book.orders[0].entry,106);
 assert.match(book.rejected[0].note,/#4/);
 assert.equal(book.opened.size,1)
});

test('按预算向下取整手数，计入双边滑点，过小预算不能开单',()=>{
 assert.equal(riskLots(10,3650,3647,.25,100),.02);
 assert.equal(riskLots(7,3650,3653,.25,100),.02);
 assert.equal(riskLots(3.49,3650,3653,.25,100),0);
 assert.equal(riskLots(100,3650,0,0,100),0)
});
test('多空分别按剩余量加权，分批平仓在订单结清后才计胜率',()=>{
 const orders=[{id:1,dir:1,entry:100,qty:2},{id:2,dir:1,entry:106,qty:1},{id:3,dir:-1,entry:90,qty:2}];
 assert.equal(sideTotals(orders,1).average,102);
 assert.equal(sideTotals(orders,-1).qty,2);
 const rows=[{id:1,qty:1,profit:8,closed:1},{id:1,qty:2,profit:-10,closed:2}];
 assert.equal(closedTrades(rows.slice(0,1),orders).length,0);
 const result=closedTrades(rows,orders.slice(1));
 assert.equal(result.length,1);
 assert.equal(result[0].qty,3);
 assert.equal(result[0].profit,-2)
})

test('分批止盈按整手步进累计，跳空跨多档时一次结算；移动止损不放宽',()=>{
 const o={id:1,dir:1,qty:5,contract:100,entry:100,slip:0,trail:2,sl:95,tp:120};
 assert.equal(stageTargets(o,[[104,10]],100),null);
 assert.equal(stageTargets(o,[[104,60],[108,60]],100),null);
 o.targets=stageTargets(o,[[104,50],[108,30]],100);
 const book={orders:[o],leverage:20,balanceAt:()=>1000,realized:0,opened:new Set(),closed:[],rejected:[]};
 matchTick(book,[1000,109,110,0]);
 assert.deepEqual(book.closed.map(r=>r.qty),[2,2]);
 assert.equal(o.qty,1);assert.equal(o.sl,107);
 matchTick(book,[2000,108,109,0]);assert.equal(o.sl,107);
 matchTick(book,[3000,106,107,0]);assert.equal(book.orders.length,0);
 assert.equal(book.realized,42)
});
test('逐笔回撤保留步内低点，维持率触线先强平浮亏最大的一单',()=>{
 const book={orders:[110,100].map((entry,i)=>({id:i,entry,slip:0,qty:1,dir:1})),leverage:2,
  stopOut:80,balanceAt:()=>100,realized:0,opened:new Set(),closed:[],rejected:[],drawdown:{peak:100,max:0}};
 matchTick(book,[1000,110,111,0]);
 matchTick(book,[2000,96,97,0]);
 assert.equal(book.drawdown.max,28);
 assert.equal(book.closed[0].id,0);
 assert.equal(book.closed[0].reason,'模拟强平');
 assert.equal(book.orders.length,1);
 matchTick(book,[3000,110,111,0]);assert.equal(book.drawdown.max,28)
})
