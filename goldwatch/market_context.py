"""Read-only, time-bounded evidence for the dashboard and standalone DSH."""
import json
import math
import shutil
import sqlite3
import subprocess
import time
from collections import defaultdict
from functools import lru_cache

import feeds
from feeds import PERIOD, ROOT


@lru_cache(maxsize=24)
def structure(rows, seconds):
    node = shutil.which('node')
    if not node:
        raise ValueError('后台计算结构需要 Node.js。')
    try:
        result = subprocess.run([node,str(ROOT/'headless_structure.cjs')],
            input=json.dumps(dict(rows=rows,seconds=seconds)).encode(),capture_output=True,
            timeout=8,check=True,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        return json.loads(result.stdout)
    except (OSError,subprocess.SubprocessError,ValueError) as exc:
        raise ValueError('无法计算主结构，请检查 Node.js 与行情数据。') from exc


def latest_report(gold, hub, archive, tf='M15', feed='mt5', symbol='XAUUSD', exchange=''):
    """Select a complete prefix; never replace a requested instrument with another."""
    from pa_bridge import analyze, report
    if tf not in PERIOD or not all(isinstance(v,str) for v in (feed,symbol,exchange)):
        raise ValueError('市场或周期不支持')
    offset = 0
    if feed=='mt5' and symbol=='XAUUSD' and not exchange:
        frames = gold.bars.copy()
        tick = gold.ticks
        offset = gold.history.offset
        if frames.get(tf) and offset is not None:
            rows = frames[tf][:-1]
            if len(rows)<40:
                raise ValueError('MT5 已收盘数据不足 40 根')
            data = report(tf,rows[-1][0],'mt5',frames,archive)
            data['symbol'] = gold.symbol
            data['stale'] = not (tick and tick['confirmed'] and time.time()-tick['received']<25)
        else:
            offset = 0
            rows = archive(tf,0,1500)['rows']
            if len(rows)<40:
                raise ValueError('MT5 未就绪且没有可用黄金历史')
            data = report(tf,rows[-1][0],'archive',{},archive)
            data['stale'] = True
    else:
        history = hub.read(feed,symbol,tf,exchange)
        rows = history['rows']
        if len(rows)<40:
            raise ValueError('已收盘数据不足 40 根')
        selected = analyze(tf,tuple(tuple(r[:5]) for r in rows[-200:]),symbol)
        data = dict(source='market',symbol=symbol,feed=feed,exchange=exchange,
                    stamp=rows[-1][0],frames=[selected['summary']],selected=selected,
                    stale=bool(history.get('stale')))
    if not data['selected']:
        raise ValueError('PA 暂无可用的已收盘快照')
    bars = tuple((int(r[0])-offset,*r[1:5]) for r in rows[-1500:])
    return data,offset,structure(bars,PERIOD[tf])


def summarize(events, stop, kind, unit, step):
    # Events are sorted. Every observation is strictly before the cutoff.
    levels = defaultdict(lambda:[0,0,0])
    minutes = defaultdict(lambda:[0,0,0])
    first = last = None
    count = 0
    for t,price,direction,size in events:
        if not stop-3600 <= t < stop:
            continue
        if first is None:
            first = t
        last = t
        count += 1
        level = round(math.floor(price/step+1e-7)*step,8)
        levels[level][direction+1] += size
        minutes[t//60*60][direction+1] += size
    if not count:
        return dict(available=False,cutoff=stop,reason='截止点前一小时没有可用逐笔样本，不能推断订单流。')
    down,flat,up = [round(sum(v),8) for v in zip(*minutes.values())]
    top = sorted(levels,key=lambda k:sum(levels[k]),reverse=True)[:8]
    return dict(available=True,kind=kind,unit=unit,cutoff=stop,first=first,last=last,samples=count,
                minutesObserved=len(minutes),down=down,flat=flat,up=up,delta=round(up-down,8),
                priceStep=step,topLevels=[[k,*[round(n,8) for n in levels[k]]] for k in top],
                recentMinutes=[[k,*[round(n,8) for n in v]] for k,v in list(minutes.items())[-12:]],
                columns='价格下沿或分钟起点UTC秒、下调/主动卖、持平、上调/主动买。Delta 为上减下。仅统计截止前一小时内已采集样本，缺口不补零。')


def gold_footprint(stop):
    with feeds.db() as db:
        data = summarize(((t,p,d,1) for t,p,d in feeds.quote_moves(db,stop-3600,stop)),
                         stop,'MT5 买价变动次数，不是成交量或主动买卖','次',.1)
        depth = db.execute('SELECT ts,levels FROM depth WHERE ts>=? AND ts<? ORDER BY ts DESC LIMIT 1',
                           (stop-60,stop)).fetchone()
    if data['available']:
        day = (stop-1+28800)//86400*86400-28800
        prefix = feeds.cvd_prefix(stop,start=day)
        data.update(cvd=prefix['total'],cvdFirst=prefix['first'],cvdStart=day,
                    cvdBasis='北京时间当日零点起已记录的报价净上调次数，可能缺段')
    if depth:
        asks,bids = json.loads(depth[1])
        data['book'] = dict(time=depth[0],asks=asks[:5],bids=bids[:5])
    return data


def footprint(report, offset):
    tf = report['selected']['summary']['tf']
    stop = min(int(time.time()),int(report['stamp'])-offset+PERIOD[tf])
    feed = report.get('feed')
    try:
        if report['source'] in ('mt5','replay','archive'):
            return gold_footprint(stop)
        if feed in ('okx','swap'):
            from live_market import trades
            rows = trades(feed,report['symbol'],before_ms=stop*1000)['rows']
            rows.sort(key=lambda r:r[0])
            price = rows[-1][1] if rows else 1
            step = 10**max(-8,math.floor(math.log10(price))-4)
            return summarize(((t//1000,p,d,q) for t,p,d,q,_ in rows),stop,
                'OKX 主动成交样本，至多 300 笔','张' if feed=='swap' else '基础币',step)
    except (OSError,sqlite3.Error,ValueError,KeyError,IndexError,TypeError):
        return dict(available=False,cutoff=stop,reason='逐笔或深度数据暂不可用，禁止推测。')
    return dict(available=False,cutoff=stop,reason='该源未提供逐笔方向，不用 K 线推算足迹。')
