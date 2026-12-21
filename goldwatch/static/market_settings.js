'use strict';
const sources={mt5:'黄金 / 外汇 · MT5',cn:'A 股',hk:'港股',us:'美股',sina:'国内期货 · 新浪',okx:'加密现货 · OKX',swap:'永续合约 · OKX',yahoo:'海外期货 · Yahoo',tv:'TradingView'};
const feedTips={
 cn:'输入六位股票代码，支持沪、深、北交所。日线不复权。',
 hk:'输入港股数字代码，如 700 或 00700.HK。日线不复权。',
 us:'输入美股或 ETF 代码，如 AAPL、BRK.B。仅常规交易时段。',
 sina:'输入新浪期货代码，主连以 0 结尾。连续合约可能换月。',
 okx:'输入交易对，如 BTC-USDT。只填币种时默认使用 USDT。',
 swap:'输入永续合约，如 BTC-USDT-SWAP。只填币种时默认使用 USDT 永续。'
};
const presets=[
 ['cn','600519','贵州茅台'],['cn','300750','宁德时代'],['cn','002594','比亚迪'],['cn','000001','平安银行'],['cn','688981','中芯国际'],['cn','601318','中国平安'],
 ['hk','00700','腾讯控股'],['hk','09988','阿里巴巴'],['hk','01810','小米集团'],['hk','03690','美团'],['hk','00981','中芯国际'],['hk','01211','比亚迪股份'],
 ['us','NVDA','英伟达'],['us','AAPL','苹果'],['us','TSLA','特斯拉'],['us','MSFT','微软'],['us','QQQ','纳指 ETF'],['us','SPY','标普 ETF'],
 ...['okx','swap'].flatMap(id=>[['BTC','比特币'],['ETH','以太坊'],['SOL','Solana'],['XRP','瑞波币']].map(([coin,name])=>[id,coin+'-USDT'+(id==='swap'?'-SWAP':''),name])),
 ['sina','AU0','沪金主连'],['sina','AG0','沪银主连'],['sina','CU0','沪铜主连'],['sina','SC0','原油主连'],
 ['sina','RB0','螺纹钢主连'],['sina','I0','铁矿石主连'],['sina','M0','豆粕主连'],['sina','IF0','沪深300主连'],
 ['yahoo','GC=F','美黄金'],['yahoo','CL=F','美原油'],['yahoo','ES=F','标普 500 期货'],['yahoo','NQ=F','纳指 100 期货'],
 ['mt5','XAUUSD','现货黄金'],['mt5','EURUSD','欧元 / 美元'],['tv','BTCUSDT','币安 · TV']
];
function marketCode(source,value){
 let code=value.trim().toUpperCase();
 if(source==='hk'&&/^\d{1,5}(\.HK)?$/.test(code))code=code.split('.')[0].padStart(5,'0');
 if(source==='okx'||source==='swap'){
  code=code.replace('/','-').replace(/^([A-Z0-9]+)(USDT|USDC)$/,'$1-$2');
  if(/^[A-Z0-9]+$/.test(code))code+='-USDT';
  if(source==='swap'&&/^[A-Z0-9]+-(USDT|USDC|USD)$/.test(code))code+='-SWAP'
 }
 return code
}
function setupMarket(current={source:'mt5',symbol:'XAUUSD'}){
 const form=$('marketSettings');
 form.innerHTML='<div class="line"><label for="feed">市场</label><select id="feed"></select></div>'+
 '<div class="line" id="venueRow"><label for="venue">交易所</label><select id="venue"></select></div>'+
 '<div class="line"><label for="ticker">品种代码</label><input id="ticker" required maxlength="32" autocomplete="off" spellcheck="false" aria-describedby="feedTip"></div>'+
 '<p id="feedTip"></p><div id="quickSymbols"></div><div class="line"><button type="button" id="defaultGold">返回黄金</button><span class="push"></span><button class="on" type="submit">打开行情</button></div>';
 const source=$('feed'),exchange=$('venue'),symbol=$('ticker');
for(const [id,name] of Object.entries(sources))source.add(new Option(name,id));
for(const name of ['BINANCE','OKX','BYBIT','CME_MINI','CME','COMEX','NYMEX','CBOT','ICEUS','SHFE','DCE','CZCE','CFFEX','INE','GFEX','OANDA','FOREXCOM','PEPPERSTONE','TVC','NASDAQ','NYSE','SSE','SZSE','HKEX'])exchange.add(new Option(name,name));

 function choices(){
  $('venueRow').style.display=source.value==='tv'?'flex':'none';
  $('feedTip').textContent=feedTips[source.value]||'';
  $('feedTip').hidden=!feedTips[source.value];
  $('quickSymbols').replaceChildren();
  for(const [id,code,name] of presets){
   if(id!==source.value)continue;
   const b=document.createElement('button');
   b.type='button';b.textContent=name+' · '+code;
   b.dataset.code=code;
   b.onclick=()=>{symbol.value=code;symbol.oninput();if(id==='tv')exchange.value='BINANCE'};
   $('quickSymbols').append(b)
  }
  symbol.oninput()
 }
 symbol.oninput=()=>{
  symbol.setCustomValidity('');
  const code=marketCode(source.value,symbol.value);
  for(const b of $('quickSymbols').children)b.setAttribute('aria-pressed',b.dataset.code===code?'true':'false')
 };
 source.value=current.source;symbol.value=current.symbol;exchange.value=current.exchange||'BINANCE';
 choices();
 source.onchange=()=>{symbol.value=presets.find(p=>p[0]===source.value)[1];exchange.selectedIndex=0;choices();symbol.select()};
 $('defaultGold').onclick=()=>{source.value='mt5';source.onchange();form.requestSubmit()};
 form.onsubmit=e=>{
  e.preventDefault();
  const args={source:source.value,symbol:marketCode(source.value,symbol.value),tf:S.tf};
  if(!/^[A-Z0-9][A-Z0-9._=!-]{0,31}$/.test(args.symbol)){
   symbol.setCustomValidity('请填写品种代码，或从下方选择常用品种');symbol.reportValidity();return
  }
  if((args.source==='okx'&&args.symbol.endsWith('-SWAP'))||(args.source==='cn'&&!/^\d{6}(\.(SH|SZ|BJ))?$/.test(args.symbol))||(args.source==='hk'&&!/^\d{5}$/.test(args.symbol))){
   symbol.setCustomValidity(feedTips[args.source]);symbol.reportValidity();return
  }
  if(args.source==='tv')args.exchange=exchange.value;
  if(args.source==='mt5'&&args.symbol==='XAUUSD'){
   form.closest('dialog').close();
   if(window.frameElement?.classList.contains('chartFrame'))parent.document.querySelector('[data-v="gold"]').click();
   else if(S.page==='markets')location.assign('/');
   else document.querySelector('[data-v="gold"]').click();
  }else if(window.openMarketWindow){
   form.closest('dialog').close();window.openMarketWindow(args)
  }else location.assign('/markets.html?'+new URLSearchParams(args))
 }
}
