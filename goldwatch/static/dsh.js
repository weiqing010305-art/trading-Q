'use strict';
if(!pane){
 const toggle=$('dshToggle'),panel=$('dshPanel');
 toggle.onclick=()=>{panel.hidden=panel.open;panel.open=!panel.open;toggle.setAttribute('aria-expanded',String(panel.open))};
 panel.ontoggle=()=>{panel.hidden=!panel.open;toggle.setAttribute('aria-expanded',String(panel.open))};
 const connect=$('dshConnect'),status=$('dshStatus'),notice=$('dshNotice'),prompt=$('dshPrompt');
 const result=$('dshResult'),link=$('dshLink');
 let expiry;
 connect.onclick=async()=>{
  const {state,target,message}=aiSnapshot();
  if(state?.review||state?.barReplay||window.workspaceReplay?.time){
   notice.textContent='请退出回放后再连接 DSH。';return
  }
  if(!target){notice.textContent=message;return}
  let name=(target.symbol||'XAUUSD')+' · '+target.tf;
  connect.disabled=true;result.hidden=true;clearTimeout(expiry);
  status.textContent='连接中…';notice.textContent='正在加载金衡只读插件…';
  try{
   const data=await aiPost('dsh',{...target,structure:chatOnly?undefined:currentStructure(target),live:!state.pan&&!state.full});
   name+=' · '+dt(data.stamp).slice(0,16);
   status.textContent='已连接';
   notice.textContent=name+' 已锁定，30 分钟内有效。在 DSH 对话框粘贴并发送问题。';
   link.href=data.url;
   prompt.value='调用 mcp__goldwatch__market_chart，id 为 '+data.id+'，分析 '+name+'（北京时间）的足迹、PA 和 ICT 结构，说明数据覆盖、趋势、关键位和失效条件。'+
    (data.live?'单独说明最新报价来源和时效，不能把未收盘价格作为确认信号。':'只分析该历史截面。')+
    '只读分析，不交易，不访问文件。';
   result.hidden=false;
   expiry=setTimeout(()=>{
    status.textContent='已过期';result.hidden=true;notice.textContent='请重新锁定图表。'
   },1800000)
  }catch(e){
   status.textContent='连接失败';notice.textContent=e.message
  }finally{connect.disabled=false}
 };
 $('dshOpen').onclick=()=>{
  const copying=navigator.clipboard?.writeText(prompt.value);
  link.click();
  if(!copying||typeof copying.catch!=='function')prompt.select();
  else copying.catch(()=>{prompt.select();notice.textContent='未能自动复制，请手动复制上方图表对应的问题。'})
 }
}
