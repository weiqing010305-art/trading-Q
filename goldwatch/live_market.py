"""Read-only chart overlays, isolated from confirmed bars and alert evaluation."""
from datetime import datetime
import math
import re
import time
from urllib.parse import quote

from feeds import PERIOD
from markets import CN, MINUTES, fetch, snapshot
from okx_stream import business
from stock_quotes import stock_code, asian_bar, yahoo_hk, yahoo_us


def okx_symbol(feed, symbol):
    pattern = r'[A-Z0-9]+-(USDT|USDC|USD)-SWAP' if feed == 'swap' else r'[A-Z0-9]+-[A-Z0-9]+'
    if feed not in ('okx', 'swap') or not re.fullmatch(pattern, symbol) or len(symbol)>32:
        raise ValueError('交易对或合约类型不匹配')


def trades(feed, symbol, after='', *, stream=False, before_ms=None):
    okx_symbol(feed, symbol)
    if after and not re.fullmatch('[0-9]{1,24}', after):
        raise ValueError('成交游标错误')
    method = 'history-trades' if after else 'trades'
    params = dict(after=after, limit=300) if after else dict(limit=500)
    if before_ms is not None:
        method = 'history-trades'
        params = dict(type=2,after=before_ms,limit=300)
    packet = business.read('trades-all', symbol) if stream and not after and before_ms is None else None
    if packet:
        items = packet[1]
    else:
        result = fetch('https://www.okx.com/api/v5/market/'+method, instId=symbol, **params).json()
        if str(result['code']) != '0':
            raise ValueError('OKX 暂无成交记录')
        items = result['data']
    rows = []
    for item in items:
        if item['instId'] != symbol or item['side'] not in ('buy','sell'):
            continue
        key, stamp = item['tradeId'], int(item['ts'])
        price, size = float(item['px']), float(item['sz'])
        if (key.isdigit() and 0 < stamp <= (time.time()+5)*1000 and
                0 < price < math.inf and 0 < size < math.inf):
            rows.append([stamp,price,1 if item['side']=='buy' else -1,size,key])
    return dict(feed=feed,symbol=symbol,rows=rows,stream=bool(packet))


def clean(row):
    t,o,h,l,c,v = row
    o,h,l,c,v = map(float,(o,h,l,c,v or 0))
    if not (0 < l <= min(o,c) <= max(o,c) <= h < math.inf and 0 <= v < math.inf):
        raise ValueError('行情数值异常')
    return [int(t),o,h,l,c,v]


def latest(feed, symbol, tf, *, stream=False, gold=None, exchange=''):
    supplemental = (feed=='sina' and re.fullmatch(r'[A-Z]{1,3}\d{1,4}',symbol)
                    or feed in ('hk','cn'))
    if not supplemental or tf not in PERIOD or tf=='H4':
        return candle_update(feed,symbol,tf,stream,gold,exchange)
    if feed in ('hk','cn'):
        stock_code(feed,symbol)
    # A delayed or unavailable bar provider must not suppress a separate quote.
    try:
        result = candle_update(feed,symbol,tf,stream,gold,exchange)
        if feed in ('hk','cn') and result['forming'] and result['stamp'] and -5<=time.time()-result['stamp']<=60:
            return result
    except (ValueError, IndexError, KeyError, TypeError, OSError):
        result = None
    try:
        price, stamp = direct_quote(feed,symbol)
        now = int(time.time())
        if not -5 <= now-stamp <= 60:
            raise ValueError('报价已过期')
    except (ValueError, IndexError, KeyError, OSError):
        if result is None:
            raise
        return result
    provider = '腾讯证券' if feed in ('cn','hk') else '新浪财经'
    if result is None:
        result = dict(feed=feed,symbol=symbol,tf=tf,provider=provider,now=now,
                      stamp=None,stream=False,forming=None,closed=[])
    result.update(quote=price,quoteStamp=stamp,quoteProvider=provider)
    return result


def candle_update(feed, symbol, tf, stream, gold, exchange):
    if tf not in PERIOD or len(symbol)>32 or (tf=='H4' and feed not in ('okx','swap','tv','mt5')):
        raise ValueError('代码或周期不支持')
    stamp = None
    packet = None
    quote_price = None
    quote_stamp = None
    rows = []
    closed = []
    if feed in ('okx','swap'):
        okx_symbol(feed,symbol)
        interval = {'H1':'1H','H4':'4H','D1':'1D'}.get(tf, MINUTES.get(tf,'')+'m')
        packet = business.read('candle'+interval, symbol) if stream else None
        if packet:
            _, items = packet
            if not any(r[8]=='0' and int(r[0])//1000 <= time.time() < int(r[0])//1000+PERIOD[tf] for r in items):
                packet = None
        if not packet:
            data = fetch('https://www.okx.com/api/v5/market/candles',instId=symbol,bar=interval,limit=3).json()
            if str(data['code']) != '0':
                raise ValueError('行情暂缺')
            items = data['data']
        for item in items:
            row = clean([int(item[0])//1000, *item[1:6]])
            if item[8]=='1':
                closed.append(row)
            elif item[8]=='0':
                rows.append(row)
        provider = 'OKX'
    elif feed in ('mt5','tv') and re.fullmatch(r'[A-Z0-9][A-Z0-9._=!-]{0,31}', symbol):
        rows = snapshot(feed,symbol,tf,exchange,gold,forming=True)
        provider = 'MT5' if feed=='mt5' else 'TradingView'
        if feed=='mt5':
            tick = gold.ticks
            if not tick or not tick['confirmed'] or time.time()-tick['received']>25:
                raise ValueError('MT5 行情中断')
            rows = [rows[-1][:6]]
    elif feed in ('cn','hk','us'):
        code, venue = stock_code(feed,symbol)
        if feed=='cn' or feed=='hk' and tf=='D1':
            ticker = venue.lower()+code
            period = 'day' if tf=='D1' else 'm'+MINUTES[tf]
            if tf=='D1':
                r = fetch('https://web.ifzq.gtimg.cn/appstock/app/fqkline/get',param=f'{ticker},day,,,3,')
            else:
                r = fetch('https://ifzq.gtimg.cn/appstock/app/kline/mkline',param=f'{ticker},{period},,3')
            raw = r.json()['data'][ticker]
            rows = [asian_bar(raw[period][-1],venue,tf,math.inf)]
            stamp = int(datetime.strptime(raw['qt'][ticker][30], '%Y%m%d%H%M%S' if feed=='cn' else
                                           '%Y/%m/%d %H:%M:%S').replace(tzinfo=CN).timestamp())
            provider = '腾讯证券'
        else:
            def recent(url, **params):
                nonlocal stamp, quote_price, quote_stamp
                params['range']='5d' if tf=='D1' else '1d'
                response = fetch(url,**params)
                meta = response.json()['chart']['result'][0]['meta']
                stamp = int(meta['regularMarketTime'])
                if feed=='us':
                    quote_price, quote_stamp = meta.get('regularMarketPrice'), stamp
                return response
            rows = (yahoo_hk(recent,code,tf,math.inf) if feed=='hk' else
                    yahoo_us(recent,code,tf,math.inf,'query1'))
            provider = 'Yahoo Finance'
    elif feed=='sina' and re.fullmatch(r'[A-Z]{1,3}\d{1,4}',symbol):
        daily = tf=='D1'
        method = 'getDailyKLine' if daily else 'getFewMinLine'
        url = 'https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20_DATA=/InnerFuturesNewService.'+method
        import json
        raw = fetch(url,symbol=symbol,**({} if daily else {'type':MINUTES[tf]})).text
        item = json.loads(raw[raw.index('['):raw.rindex(']')+1])[-1]
        t = int(datetime.fromisoformat(item['d']).replace(tzinfo=CN).timestamp())
        rows = [[t if daily else t-PERIOD[tf],*[item[k] for k in ('o','h','l','c','v')]]]
        provider = '新浪财经'
    elif feed=='yahoo' and re.fullmatch('[A-Z0-9]+=F',symbol):
        interval = {'M1':'1m','M5':'5m','M15':'15m','H1':'60m','D1':'1d'}[tf]
        data = fetch('https://query1.finance.yahoo.com/v8/finance/chart/'+quote(symbol,safe='='),
                     range='5d' if tf=='D1' else '1d',interval=interval).json()['chart']['result'][0]
        if data['meta']['symbol'].upper()!=symbol:
            raise ValueError('行情代码不一致')
        stamp = int(data['meta']['regularMarketTime'])
        quote_price, quote_stamp = data['meta'].get('regularMarketPrice'), stamp
        q = data['indicators']['quote'][0]
        rows = [[t,*[q[k][i] for k in ('open','high','low','close','volume')]]
                for i,t in enumerate(data['timestamp']) if tf=='D1' or t%PERIOD[tf]==0]
        provider = 'Yahoo Finance'
    else:
        raise ValueError('当前数据源仅提供已收盘快照')
    now = int(time.time())
    forming = None
    if rows:
        row = clean(rows[-1])
        seconds = PERIOD[tf]
        if tf=='D1' and feed in ('cn','hk','sina','us'):
            seconds = {'cn':19800,'hk':23400,'us':23400,'sina':54900}[feed]
        if row[0] <= now < row[0]+seconds and (stamp is None or stamp>=row[0]):
            forming = row
    result = dict(feed=feed,symbol=symbol,tf=tf,provider=provider,now=packet[0] if packet else now,stamp=stamp,
                stream=bool(packet),
                forming=forming,closed=sorted(closed))
    if quote_price is not None and 0 < quote_price < math.inf and -5 <= now-quote_stamp <= 1800:
        result.update(quote=quote_price,quoteStamp=quote_stamp,quoteProvider=provider)
    return result


def quote_code(feed, symbol):
    if feed in ('cn','hk'):
        code, venue = stock_code(feed, symbol)
        return ('r_hk' if feed=='hk' else venue.lower())+code
    if feed=='sina' and re.fullmatch(r'[A-Z]{1,3}\d{1,4}',symbol):
        return 'nf_'+symbol
    raise ValueError('无效代码')


def quote_lines(feed, symbols):
    base = 'https://hq.sinajs.cn/list=' if feed=='sina' else 'https://qt.gtimg.cn/q='
    tickers = ','.join(quote_code(feed,s) for s in symbols)
    return fetch(base+tickers).content.decode('gbk','replace').splitlines()


def direct_quote(feed, symbol, raw=None):
    ticker = quote_code(feed,symbol)
    if raw is None:
        raw = quote_lines(feed,[symbol])[0]
    if feed in ('hk','cn'):
        if not raw.startswith('v_'+ticker+'="'):
            raise ValueError('股票代码不匹配')
        fields = raw.split('"')[1].split('~')
        price = float(fields[3])
        stamp = datetime.strptime(fields[30],'%Y/%m/%d %H:%M:%S' if feed=='hk' else '%Y%m%d%H%M%S')
    else:
        if not raw.startswith('var hq_str_nf_'+symbol+'="'):
            raise ValueError('期货代码不匹配')
        fields = raw.split('"')[1].split(',')
        if re.fullmatch(r'(IF|IH|IC|IM|T|TF|TS|TL)\d+',symbol):
            price = float(fields[3])
            stamp = datetime.fromisoformat(fields[36]+' '+fields[37])
        else:
            price = float(fields[8])
            stamp = datetime.strptime(fields[17]+fields[1],'%Y-%m-%d%H%M%S')
    if not 0 < price < math.inf:
        raise ValueError('价格异常')
    return price, int(stamp.replace(tzinfo=CN).timestamp())

