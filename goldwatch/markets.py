"""Independent, read-only snapshots. Never substitute a different instrument."""
from datetime import datetime, timezone, timedelta
import json
import math
import re
import time
from urllib.parse import quote

import requests
from feeds import PERIOD, rates_rows
from stock_quotes import stock_bars

CN = timezone(timedelta(hours=8))
MINUTES = {'M1':'1','M5':'5','M15':'15','H1':'60'}
TV = dict(zip(('M1','M5','M15','H1','H4','D1'),
              ('in_1_minute','in_5_minute','in_15_minute','in_1_hour','in_4_hour','in_daily')))


def fetch(url, **params):
    r = requests.get(url, params=params, timeout=(4,7), headers={
        'User-Agent':'Mozilla/5.0', **({'Referer':'https://finance.sina.com.cn/'} if 'sina.com.cn' in url or 'sinajs.cn' in url else {})})
    r.raise_for_status()
    return r


def snapshot(source, symbol, tf, exchange, gold, *, details=None, forming=False):
    if tf not in TV or not re.fullmatch(r'[A-Z0-9][A-Z0-9._=!-]{0,31}', symbol):
        raise ValueError('检查品种代码或周期')
    if source in ('cn', 'hk', 'us'):
        rows, provider = stock_bars(fetch, source, symbol, tf)
        if details is not None:
            details['provider'] = provider
        return rows
    if source in ('okx', 'swap'):
        if source == 'swap' and not re.fullmatch(r'[A-Z0-9]+-(?:USDT|USDC|USD)-SWAP', symbol):
            raise ValueError('请输入 OKX 永续合约代码，如 BTC-USDT-SWAP')
        if source == 'okx' and not re.fullmatch(r'[A-Z0-9]+-[A-Z0-9]+', symbol):
            raise ValueError('请输入现货交易对，如 BTC-USDT。永续合约请单独选择')
        bar = {'H1':'1H','H4':'4H','D1':'1D'}.get(tf,MINUTES.get(tf,'')+'m')
        data = fetch('https://www.okx.com/api/v5/market/candles',instId=symbol,bar=bar,limit=300).json()
        if data.get('code','0') != '0':
            raise ValueError('OKX 未返回该品种行情，请核对交易对和合约类型')
        return [[int(b[0])//1000,*b[1:6]] for b in data['data'] if b[8]=='1']
    if source == 'sina':
        daily = tf=='D1'
        if not daily and tf not in MINUTES:
            raise ValueError('该数据源不支持此周期')
        method = 'getDailyKLine' if daily else 'getFewMinLine'
        url = 'https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20_DATA=/InnerFuturesNewService.'+method
        text = fetch(url,symbol=symbol,**({} if daily else {'type':MINUTES[tf]})).text
        items = json.loads(text[text.index('['):text.rindex(']')+1])
        rows=[]
        for b in items[-801:]:
            stamp=int(datetime.fromisoformat(b['d']).replace(tzinfo=CN).timestamp())
            rows.append([stamp if daily else stamp-PERIOD[tf],b['o'],b['h'],b['l'],b['c'],b['v']])
        # Day bars are labelled by trading date, including the prior night session.
        if daily and rows and time.time() >= rows[-1][0] + (15*60+16)*60:
            return rows
        return rows[:-1]
    if source == 'yahoo':
        interval = {'M1':'1m','M5':'5m','M15':'15m','H1':'60m','D1':'1d'}[tf]
        span = {'M1':'5d','M5':'5d','M15':'5d','H1':'1mo','D1':'2y'}[tf]
        data=fetch('https://query1.finance.yahoo.com/v8/finance/chart/'+quote(symbol,safe='='),
                   range=span,interval=interval).json()['chart']['result'][0]
        if data['meta']['symbol'].upper()!=symbol:
            raise ValueError('行情代码不一致')
        q=data['indicators']['quote'][0]
        return [[t,*[q[k][i] for k in ('open','high','low','close','volume')]]
                for i,t in enumerate(data['timestamp']) if t + PERIOD[tf] <= time.time()]
    if source=='mt5':
        import MetaTrader5 as mt
        if not gold.bars or not re.fullmatch(r'[A-Z0-9][A-Z0-9._=!-]{0,31}',symbol):
            raise ValueError('MT5 未连接')
        actual=next((s.name for s in mt.symbols_get(group='*'+symbol+'*') or () if s.name.upper()==symbol),None)
        if not actual:
            raise ValueError('MT5 找不到该代码，请核对经纪商品种后缀')
        data=mt.copy_rates_from_pos(actual,getattr(mt,'TIMEFRAME_'+tf),0 if forming else 1,2 if forming else 800)
        if data is None:
            raise ValueError('请在 MT5 行情窗口启用此品种')
        tick=gold.ticks
        if forming:
            current = mt.symbol_info_tick(actual)
            offset = gold.history.offset
            if current is None or offset is None or not -5 <= time.time()-(current.time-offset) < 25:
                raise ValueError('等待该品种的最新报价')
            return [[t-offset,*rest] for t,*rest in rates_rows(data)]
        offset=round((tick['stamp']/1000-tick['received'])/900)*900 if tick else 0
        return [[t-offset,*rest] for t,*rest in rates_rows(data)]
    if source=='tv' and re.fullmatch('[A-Z0-9_]{1,24}',exchange):
        from tvDatafeed import TvDatafeed, Interval
        from okx_stream import proxy_options
        from websocket import create_connection

        class ChartFeed(TvDatafeed):
            # tvDatafeed omits the Windows system proxy in its private connector.
            def _TvDatafeed__create_connection(self):
                self.ws = create_connection('wss://data.tradingview.com/socket.io/websocket',
                                            timeout=6, **proxy_options('data.tradingview.com'))

        client=ChartFeed()
        try:
            frame=client.get_hist(symbol,exchange,getattr(Interval,TV[tf]),3 if forming else 600)
            return [[int(t.to_pydatetime().timestamp()),b.open,b.high,b.low,b.close,b.volume]
                    for t,b in (frame if forming else frame.iloc[:-1]).iterrows()]
        finally:
            if getattr(client,'ws',None):
                client.ws.close()
    raise ValueError('请核对数据源与交易所')


def market_data(source,symbol,tf,exchange,gold):
    details={}
    raw=snapshot(source,symbol,tf,exchange,gold,details=details)
    clean={}
    for t,o,h,l,c,v,*extra in raw:
        if None in (o,h,l,c) or t>time.time():
            continue
        o,h,l,c,v=map(float,(o,h,l,c,v or 0))
        if all(map(math.isfinite,(o,h,l,c))) and 0<l<=min(o,c)<=max(o,c)<=h:
            clean[t]=[t,o,h,l,c,v if math.isfinite(v) else 0]
            if source == 'mt5' and extra:
                clean[t].append(extra[0])
    rows=[clean[t] for t in sorted(clean)]
    if not rows:
        raise ValueError('没有可用行情，请核对代码和数据权限')
    from pa_bridge import analyze
    summary=None
    if len(rows)>=40:
        try:
            summary=analyze(tf,tuple(tuple(b[:5]) for b in rows[-200:]),symbol)['summary']
        except (ArithmeticError,ValueError):
            pass
    return dict(source=source,symbol=symbol,exchange=exchange,tf=tf,rows=rows,summary=summary,**details)

