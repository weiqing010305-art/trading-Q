"""Shared closed-bar store. A failed refresh never advances a rule or a series."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import json
import math
import re
import sqlite3
import threading
import time

from feeds import PERIOD, ROOT
from markets import market_data

UNIVERSE = {
    'mt5': [('XAUUSD', '现货黄金')],
    'cn': [('600519','贵州茅台'),('300750','宁德时代'),('002594','比亚迪'),('000001','平安银行'),('688981','中芯国际'),('601318','中国平安')],
    'hk': [('00700','腾讯控股'),('09988','阿里巴巴'),('01810','小米集团'),('03690','美团'),('00981','中芯国际'),('01211','比亚迪股份')],
    'us': [('NVDA','英伟达'),('AAPL','苹果'),('TSLA','特斯拉'),('MSFT','微软'),('QQQ','纳指 ETF'),('SPY','标普 ETF')],
    'sina': [('AU0','沪金主连'),('AG0','沪银主连'),('CU0','沪铜主连'),('SC0','原油主连'),('RB0','螺纹钢主连'),('I0','铁矿石主连'),('M0','豆粕主连'),('IF0','沪深300主连')],
    'yahoo': [('GC=F','美黄金'),('CL=F','WTI 原油'),('ES=F','标普 500 期货'),('NQ=F','纳指 100 期货')],
    'okx': [('BTC-USDT','比特币'),('ETH-USDT','以太坊'),('SOL-USDT','Solana'),('XRP-USDT','瑞波币')],
}
UNIVERSE['swap'] = [(symbol+'-SWAP', name+'永续') for symbol, name in UNIVERSE['okx']]
PROVIDERS = {'mt5':'MT5','yahoo':'Yahoo Finance','sina':'新浪财经','okx':'OKX','swap':'OKX','tv':'TradingView'}


class Hub:
    def __init__(self, gold, path=None, loader=market_data):
        self.gold, self.loader = gold, loader
        self.path = path or ROOT / 'local' / 'market-hub.sqlite'
        self.guard = threading.Lock()
        self.locks = [threading.Lock() for _ in range(127)]
        self.pending = set()
        self.pool = ThreadPoolExecutor(5, thread_name_prefix='overview')
        self.ready = False

    def setup(self):
        with self.guard:
            if self.ready:
                return
            self.path.parent.mkdir(exist_ok=True)
            with closing(sqlite3.connect(self.path)) as db:
                db.executescript("""
                    PRAGMA journal_mode=WAL;
                    CREATE TABLE IF NOT EXISTS series (
                        id TEXT PRIMARY KEY, payload TEXT, fetched INTEGER, retry INTEGER DEFAULT 0
                    );
                    CREATE TABLE IF NOT EXISTS candles (
                        id TEXT, provider TEXT, stamp INTEGER, o REAL,h REAL,l REAL,c REAL,v REAL,
                        PRIMARY KEY(id,provider,stamp)
                    ) WITHOUT ROWID;
                """)
            self.ready = True

    def cached(self, key):
        self.setup()
        with closing(sqlite3.connect(self.path)) as db:
            saved = db.execute('SELECT payload,fetched,retry FROM series WHERE id=?', (key,)).fetchone()
        if not saved:
            return None, 0
        payload, fetched, retry = saved
        data = json.loads(payload) if payload else None
        if data:
            data.update(fetched=fetched, stale=bool(retry))
        return data, retry

    def read(self, source, symbol, tf, exchange='', *, fresh=False):
        if (source not in UNIVERSE and source != 'tv' or tf not in PERIOD or
                not re.fullmatch(r'[A-Z0-9][A-Z0-9._=!-]{0,31}', symbol) or
                (not re.fullmatch('[A-Z0-9_]{1,24}', exchange) if source == 'tv' else bool(exchange))):
            raise ValueError('请核对市场、代码、周期和交易所')
        key = ':'.join((source, symbol, tf, exchange))
        with self.locks[hash(key) % len(self.locks)]:
            prev, retry = self.cached(key)
            now = int(time.time())
            if retry > now:
                if prev and not fresh:
                    return prev
                raise ValueError('行情暂不可用，稍后自动重试')
            if prev and not retry and now-prev['fetched'] < 25:
                return prev
            try:
                if source == 'mt5' and symbol == 'XAUUSD':
                    bars = self.gold.bars.get(tf, [])
                    offset = self.gold.history.offset
                    if len(bars)<2 or offset is None or self.gold.symbol != symbol:
                        raise ValueError('等待 MT5 行情及时间校准')
                    data = dict(source=source,symbol=symbol,tf=tf,exchange='',summary=None,
                                rows=[[r[0]-offset,*r[1:]] for r in bars[-801:-1]])
                else:
                    data = self.loader(source, symbol, tf, exchange, self.gold)
                provider = data.setdefault('provider', PROVIDERS.get(source, source))
                rows = data['rows']
                if (not rows or (data['source'], data['symbol'], data['tf'], data['exchange']) !=
                        (source, symbol, tf, exchange) or any(
                        not all(math.isfinite(v) for v in r[:6]) or not 0<r[3]<=min(r[1],r[4])<=max(r[1],r[4])<=r[2]
                        or r[5]<0 or r[0]>time.time() or i and r[0]<=rows[i-1][0] for i,r in enumerate(rows))):
                    raise ValueError('行情序列异常')
                if prev and rows[-1][0] < prev['rows'][-1][0]:
                    raise ValueError('新行情早于本地记录')
            except Exception:
                with closing(sqlite3.connect(self.path)) as db, db:
                    db.execute('INSERT INTO series(id,retry) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET retry=excluded.retry',
                               (key, now+30))
                if prev and not fresh:
                    return dict(prev, stale=True)
                raise
            stamp = int(time.time())
            with closing(sqlite3.connect(self.path)) as db, db:
                db.execute('INSERT OR REPLACE INTO series VALUES(?,?,?,0)', (key,json.dumps(data,allow_nan=False),stamp))
                db.executemany('INSERT OR REPLACE INTO candles VALUES(?,?,?,?,?,?,?,?)',
                               ((key, provider, *r[:6]) for r in rows))
            return dict(data, fetched=stamp, stale=False)

    def _fetch(self, key):
        try:
            self.read(*key)
        except Exception:
            pass  # A failed provider gets a retry time and a visible error state.
        finally:
            with self.guard:
                self.pending.discard(key)

    def overview(self, tf='D1', refresh=True):
        if tf not in ('M15','D1'):
            raise ValueError('请选择 M15 或 D1')
        items = []
        now = int(time.time())
        for source, instruments in UNIVERSE.items():
            for symbol, name in instruments:
                key = (source, symbol, tf)
                data, retry = self.cached(':'.join((*key,'')))
                due = not data or retry or now-data['fetched'] >= (300 if tf=='D1' else 60)
                with self.guard:
                    if refresh and due and retry<=now and key not in self.pending:
                        self.pending.add(key)
                        self.pool.submit(self._fetch, key)
                    loading = key in self.pending
                item = dict(source=source,symbol=symbol,name=name,loading=loading,stale=bool(due and (data or not loading)))
                if data:
                    rows=data['rows']
                    prices=[r[4] for r in rows[-20:]]
                    item.update(price=prices[-1], change=(prices[-1]/prices[-2]-1)*100 if len(prices)>1 else None,
                                prices=prices, stamp=rows[-1][0], provider=data['provider'],fetched=data['fetched'])
                items.append(item)
        return dict(items=items,tf=tf,now=now)

