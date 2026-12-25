"""Market lookup and per-instrument snapshots for the shared chart."""
from concurrent.futures import ThreadPoolExecutor
from collections import OrderedDict
from threading import Lock
import json
import re

import requests
from feeds import PERIOD
from markets import fetch
from stock_quotes import stock_code

_pool = ThreadPoolExecutor(max_workers=6)
_lock = Lock()
_snapshots = OrderedDict()


def remember(data):
    key = tuple(data[k] for k in ('source', 'symbol', 'exchange', 'tf'))
    with _lock:
        _snapshots[key] = tuple(tuple(r[:5]) for r in data['rows'])
        _snapshots.move_to_end(key)
        if len(_snapshots) > 96:
            _snapshots.popitem(last=False)


def remember_confirmed(data):
    key = (data['feed'],data['symbol'],'',data['tf'])
    with _lock:
        rows = _snapshots.get(key)
        if rows:
            tail = tuple(tuple(row[:5]) for row in data['closed'] if row[0]>rows[-1][0])
            if tail:
                _snapshots[key] = (rows+tail)[-800:]


def diagnosis(tf, stamp, feed, symbol, exchange):
    from pa_bridge import analyze, COMMIT, VERSION
    if tf not in PERIOD:
        raise ValueError('无效周期')
    with _lock:
        rows = _snapshots.get((feed, symbol, exchange, tf), ())
    sample = tuple(r for r in rows if r[0] <= stamp)[-200:]
    if not sample or sample[-1][0] != stamp:
        raise ValueError('快照已过期，请刷新当前图表')
    selected = analyze(tf, sample, symbol) if len(sample) >= 40 else None
    return dict(engine='PA_Agent', commit=COMMIT, version=VERSION, source='market',
                symbol=symbol, feed=feed, exchange=exchange, stamp=stamp,
                cutoff=stamp+PERIOD[tf], frames=[selected['summary']] if selected else [],
                selected=selected)


def _lookup(market, query):
    result = []
    try:
        response = requests.get('https://smartbox.gtimg.cn/s3/',
                                params={'q': query, 't': 'gp' if market == 'cn' else market},
                                headers={'User-Agent': 'Mozilla/5.0'}, timeout=(2, 3))
        response.raise_for_status()
        match = re.search(r'v_hint=(".*?")\s*;?\s*$', response.content.decode('gbk', 'replace'))
        if not match:
            return result
        for line in json.loads(match[1]).split('^'):
            parts = line.split('~')
            if len(parts) < 5:
                continue
            venue, code, name, _, kind = parts[:5]
            if market == 'cn' and (venue not in ('sh', 'sz', 'bj') or not kind.startswith('GP')):
                continue
            if market != 'cn' and (venue != market or kind != 'GP'):
                continue
            code = re.sub(r'\.(OQ|N|AM|O|PK)$', '', code.upper()) if market == 'us' else code
            try:
                stock_code(market, code)
            except ValueError:
                continue
            result.append([market, code, name[:45]])
    except (requests.RequestException, ValueError):
        pass
    return result[:10]


def search(query, market):
    if not re.fullmatch(r'[\w. \-]{1,32}', query):
        return []
    tasks = [_pool.submit(_lookup, m, query) for m in ('cn', 'hk', 'us') if market in ('all', m)]
    return [row for task in tasks for row in task.result()]


def book(feed, symbol, include_tape=True):
    if feed in ('okx', 'swap') and re.fullmatch(r'[A-Z0-9]+-[A-Z0-9]+(?:-SWAP)?', symbol):
        if symbol.endswith('-SWAP') != (feed == 'swap'):
            raise ValueError('合约类型不匹配')
        base = 'https://www.okx.com/api/v5/market/'
        from okx_stream import public
        packet = public.read('books5',symbol,3) if not include_tape else None
        data = packet[1][0] if packet else fetch(base+'books', instId=symbol, sz=10).json()['data'][0]
        from live_market import trades
        tape = trades(feed,symbol)['rows'][:30] if include_tape else []
        return dict(asks=[r[:2] for r in data['asks']], bids=[r[:2] for r in data['bids']],
                    time=int(data['ts'])/1000, stream=bool(packet),
                    tape=[[t//1000,'buy' if side>0 else 'sell',p,v] for t,p,side,v,_ in tape])
    if feed == 'cn':
        code, venue = stock_code(feed, symbol)
        ticker = venue.lower()+code
        raw = fetch('https://qt.gtimg.cn/q='+ticker).content.decode('gbk', 'replace')
        fields = raw.split('"')[1].split('~')
        if not raw.startswith('v_'+ticker+'=') or fields[2] != code:
            raise ValueError('盘口标的不匹配')
        def levels(i):
            return [[fields[k], fields[k+1]] for k in range(i, i+10, 2) if float(fields[k] or 0)>0]
        return dict(asks=levels(19), bids=levels(9), stamp=fields[30], tape=[])
    raise ValueError('当前行情源只提供 K 线与成交量')
