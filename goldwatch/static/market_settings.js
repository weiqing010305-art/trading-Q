'use strict';
const sources={mt5:'MT5 · 经纪商',okx:'OKX · 数字货币',sina:'新浪 · 国内期货',yahoo:'Yahoo · 海外期货',tv:'TradingView'};
const presets=[
 ['okx','BTC-USDT','比特币'],['okx','ETH-USDT','以太坊'],
 ['sina','AU0','沪金主连'],['sina','AG0','沪银主连'],['sina','RB0','螺纹钢主连'],['sina','I0','铁矿石主连'],
 ['yahoo','GC=F','美黄金'],['yahoo','CL=F','美原油'],['yahoo','ES=F','标普 500 期货'],['yahoo','NQ=F','纳指 100 期货'],
 ['mt5','XAUUSD','现货黄金'],['mt5','EURUSD','欧元 / 美元'],['tv','BTCUSDT','币安 · TV']
];
function setupMarket(current={source:'mt5',symbol:'XAUUSD'}){
 const form=$('marketSettings');
 form.innerHTML='<div class="line"><label for="feed">数据源</label><select id="feed"></select></div>'+
 '<div class="line" id="venueRow"><label for="venue">交易所</label><select id="venue"></select></div>'+
 '<div class="line"><label for="ticker">品种代码</label><input id="ticker" required maxlength="32" pattern="[A-Za-z0-9][A-Za-z0-9._=!\\x2d]*"></div>'+
 '<div id="quickSymbols"></div><div class="line"><button type="button" id="defaultGold">恢复 MT5 · XAUUSD</button><span class="push"></span><button class="on" type="submit">应用行情</button></div>';
 const source=$('feed'),exchange=$('venue'),symbol=$('ticker');
for(const [id,name] of Object.entries(sources))source.add(new Option(name,id));
for(const name of ['BINANCE','OKX','BYBIT','CME_MINI','CME','COMEX','NYMEX','CBOT','ICEUS','SHFE','DCE','CZCE','CFFEX','INE','GFEX','OANDA','FOREXCOM','PEPPERSTONE','TVC','NASDAQ','NYSE','SSE','SZSE','HKEX'])exchange.add(new Option(name,name));

 function choices(){
  $('venueRow').style.display=source.value==='tv'?'flex':'none';
  $('quickSymbols').replaceChildren();
  for(const [id,code,name] of presets){
   if(id!==source.value)continue;
   const b=document.createElement('button');
   b.type='button';b.textContent=name+' · '+code;
   b.onclick=()=>{symbol.value=code;if(id==='tv')exchange.value='BINANCE'};
   $('quickSymbols').append(b)
  }
 }
 source.value=current.source;symbol.value=current.symbol;exchange.value=current.exchange||'BINANCE';
 choices();
 source.onchange=()=>{symbol.value=presets.find(p=>p[0]===source.value)[1];exchange.selectedIndex=0;choices()};
 $('defaultGold').onclick=()=>{source.value='mt5';source.onchange();form.requestSubmit()};
 form.onsubmit=e=>{
  e.preventDefault();
  const args={source:source.value,symbol:symbol.value.trim().toUpperCase(),tf:S.tf};
  if(args.source==='tv')args.exchange=exchange.value;
  if(args.source==='mt5'&&args.symbol==='XAUUSD'){
   if(S.page==='markets')location.assign('/?v=feed1');
   else form.closest('dialog').close();
  }else if(window.openMarketWindow){
   form.closest('dialog').close();window.openMarketWindow(args)
  }else location.assign('/markets.html?'+new URLSearchParams(args))
 }
}
