'use strict';
const sources={mt5:'黄金 / 外汇 · MT5',cn:'A 股',hk:'港股',us:'美股',sina:'国内期货 · 新浪',okx:'加密现货 · OKX',swap:'永续合约 · OKX',yahoo:'海外期货 · Yahoo',tv:'TradingView'};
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
const groups={all:'全部',mt5:'黄金 / 外汇',cn:'A 股',hk:'港股',us:'美股',sina:'国内期货',okx:'加密现货',swap:'永续合约',yahoo:'海外期货',tv:'TradingView'};
const marketKeys=m=>m?[m.source,m.symbol,m.exchange||''].join(':'):'';
const marketTitle=m=>m?.symbol||'XAUUSD';
const supportedPeriod=(m,tf)=>tf!=='H4'||!m||!['cn','hk','us','sina','yahoo'].includes(m.source);
function parseInstrument(m){
 if(!m||!Object.hasOwn(sources,m.source)||!(/^[A-Z0-9][A-Z0-9._=!-]{0,31}$/).test(m.symbol||''))return null;
 if(m.source==='mt5'&&m.symbol==='XAUUSD')return null;
 return {source:m.source,symbol:m.symbol,exchange:m.source==='tv'&&/^[A-Z0-9_]{1,24}$/.test(m.exchange)?m.exchange:''}
}
function setInstrumentLabel(m){
 const button=$('marketPicker');
 button.textContent=marketTitle(m);
 button.title='搜索标的 · '+(m?groups[m.source]:'黄金');
 document.querySelector('[data-v="brief"]').textContent=m?'标的简报':'黄金简报';
 document.title='金衡 · '+marketTitle(m)
}
function openSymbolSearch({onPick,allow=()=>true}={}){
 if(S.review||window.workspaceReplay?.time){notify('请先退出回放');return}
 const dlg=$('instrumentDialog'),input=$('instrumentQuery'),list=$('instrumentList'),tabs=$('instrumentGroups');
 const current=S.instrument;
 let group='all',active=0,timer,latest=0,remote=[],hits=[];
 const extra=$('instrumentExchange');
 const normal=s=>s.toUpperCase().replace(/[. /_-]/g,'');
 const aliases={XAUUSD:'GOLD 伦敦金 黄金','GC=F':'GOLD','AU0':'GOLD',NVDA:'NVIDIA',AAPL:'APPLE',TSLA:'TESLA',MSFT:'MICROSOFT','00700':'TENCENT',BTC:'BITCOIN',ETH:'ETHEREUM'};
 const defaults=[presets.find(p=>p[1]==='XAUUSD'),...['cn','hk','us','sina','okx','swap','yahoo'].map(id=>presets.find(r=>r[0]===id)),...presets].filter(([src,code])=>allow(src,code));
 function select(i){
  if(!hits[i])return;
  const [source,symbol,name]=hits[i];
  dlg.close();
  if(onPick){onPick({source,symbol},name);return}
  const m=parseInstrument({source,symbol,exchange:extra.value});
  if(window.changeInstrument)window.changeInstrument(m);
  else location.assign(instrumentURL(m,S.page,S.tf,false))
 }
 function highlight(){
  [...list.children].forEach((el,i)=>el.setAttribute('aria-selected',i===active));
  list.children[active]?.scrollIntoView({block:'nearest'})
 }
 function results(){
  const q=input.value.trim().toUpperCase(),key=normal(q),seen=new Set();
  const candidates=defaults.filter(([src,code,name])=>{
   const other=aliases[code]||aliases[code.split('-')[0]]||'';
   return !key||normal([code,name,other,groups[src]].join(' ')).includes(key)
  });
  candidates.push(...remote);
  const known=candidates.length>0;
  if(q&&/^[A-Z0-9][A-Z0-9._=/!-]{0,31}$/.test(q)){
   for(const src of Object.keys(sources)){
    const code=marketCode(src,q);
    const valid={cn:/^[034689]\d{5}(\.(SH|SZ|BJ))?$/,hk:/^\d{5}$/,us:/^[A-Z][A-Z0-9]{0,9}([.-][A-Z]{1,2})?$/,sina:/^[A-Z]{1,3}\d{1,4}$/,okx:/^[A-Z0-9]+-[A-Z0-9]+$/,swap:/^[A-Z0-9]+-(USDT|USD|USDC)-SWAP$/,yahoo:/^[A-Z0-9]+=F$/}[src];
    if(valid?!valid.test(code):src!==group)continue;
    if(group==='all'&&known&&!/^\d+$/.test(q))continue;
    if(!/^[A-Z0-9._=!-]{1,32}$/.test(code))continue;
    if(group==='all'&&['okx','swap'].includes(src)&&!/[A-Z]/.test(q))continue;
    if(src==='us'&&/(USDT|USDC|SWAP)$/.test(q))continue;
    candidates.push([src,code,'按代码查看'])
   }
  }
  hits=candidates.filter(([src,code])=>{
   const id=src+code;
   if((group!=='all'&&src!==group)||!allow(src,code)||seen.has(id))return false;
   seen.add(id);return true
  });
  if(q)hits.sort((a,b)=>score(a)-score(b));
  function score([source,code,name]){
   if(code===q&&name!=='按代码查看')return 0;
   if(name==='按代码查看')return 4;
   if(normal(code).startsWith(key)||name.includes(q)||code==='XAUUSD'&&q==='GOLD')return 1;
   return 2
  }
  list.replaceChildren();active=0;
  hits.forEach(([src,code,name],i)=>{
   const row=document.createElement('button');
   row.type='button';row.setAttribute('role','option');row.dataset.source=src;row.dataset.code=code;
   const market=({cn:code.startsWith('6')?'沪市':/^[489]/.test(code)?'北交所':'深市',hk:'港股',us:'美股',okx:'OKX · 现货',swap:'OKX · 永续',sina:'国内期货',yahoo:'海外期货',mt5:'MT5'})[src]||groups[src];
   for(const [tag,value] of [['i',src==='swap'?'永':src==='okx'?'币':src==='mt5'?'金':groups[src][0]],['b',code],['span',name],['small',market]]){
    const el=document.createElement(tag);el.textContent=value;row.append(el)
   }
   row.onclick=()=>select(i);list.append(row)
  });
  list.scrollTop=0;highlight();
  $('instrumentHint').textContent=hits.length?(onPick?'↑ ↓ 选择　Enter 设为预警标的　Esc 取消':'↑ ↓ 选择　Enter 切换　Esc 关闭'):'未找到匹配标的，试试完整代码或切换分类'
 }
 function update(){
  clearTimeout(timer);const request=++latest;
  remote=[];results();
  const q=input.value.trim();
  if(!q||!['all','cn','hk','us'].includes(group)||q.length>32)return;
  timer=setTimeout(async()=>{
   try{
    const matches=await get('instruments?'+new URLSearchParams({market:group,q}));
    if(dlg.open&&request===latest&&matches.length&&active===0){remote=matches;results()}
   }catch{if(request===latest)$('instrumentHint').textContent='在线搜索暂不可用，可选常用标的或输入完整代码'}
  },260)
 }
 tabs.replaceChildren();
 for(const [id,text] of Object.entries(groups)){
  if(id!=='all'&&!allow(id))continue;
  const b=document.createElement('button');b.textContent=onPick&&id==='mt5'?'黄金':text;b.type='button';b.dataset.group=id;
  b.setAttribute('aria-pressed',id==='all');
  b.onclick=()=>{group=id;extra.hidden=id!=='tv';for(const tab of tabs.children)tab.setAttribute('aria-pressed',tab===b);update();input.focus()};
  tabs.append(b)
 }
 dlg.setAttribute('aria-label',onPick?'选择预警标的':'搜索标的');
 extra.hidden=true;extra.value=current?.exchange||'BINANCE';
 input.value='';input.oninput=update;
 input.onkeydown=e=>{
  if(e.isComposing)return;
  if(e.key==='Escape'){e.preventDefault();dlg.close();return}
  if(e.key==='Enter'){e.preventDefault();select(active)}
  if(['ArrowUp','ArrowDown'].includes(e.key)&&hits.length){
   e.preventDefault();active=(active+hits.length+(e.key==='ArrowUp'?-1:1))%hits.length;highlight()
  }
 };
 dlg.onclose=()=>{clearTimeout(timer);latest++};
 $('instrumentClose').onclick=()=>dlg.close();
 $('instrumentClear').onclick=()=>{input.value='';update();input.focus()};
 dlg.showModal();update();input.focus()
}
function instrumentURL(m,page,tf,frame){
 const qs=new URLSearchParams({...m,tf:supportedPeriod(m,tf)?tf:'H1'});
 if(frame)qs.set('pane','1');
 else if(new URLSearchParams(location.search).has('single'))qs.set('single','1');
 return '/?'+qs+'#'+page
}
