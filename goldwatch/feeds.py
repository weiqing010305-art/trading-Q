"""Read-only XAUUSD broker quotes and sampled depth."""
import json
import logging
import os
import sqlite3
import time
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DB = ROOT / 'local' / 'xauusd.sqlite'
PERIOD = {'M1':60, 'M5':300, 'M15':900, 'H1':3600, 'H4':14400, 'D1':86400}
TFS = tuple(PERIOD)
log = logging.getLogger('goldwatch')
clock = time.time


@contextmanager
def db():
    with closing(sqlite3.connect(DB, timeout=5)) as connection, connection:
        yield connection


def setup():
    DB.parent.mkdir(exist_ok=True)
    with db() as c:
        c.executescript('''
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS ticks (
            ms INTEGER, seq INTEGER, bid REAL, ask REAL, PRIMARY KEY(ms,seq)
        ) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS depth (ts INTEGER PRIMARY KEY, levels TEXT);
        ''')


def order_book(rows):
    result = []
    for kind in (1, 2):
        side = {}
        for row in rows or ():
            if row.type == kind and row.price > 0 and row.volume_dbl > 0:
                side[row.price] = side.get(row.price, 0) + row.volume_dbl
        result.append(sorted(side.items(), reverse=kind == 2))
    if all(result) and result[0][0][0] > result[1][0][0]:
        return result
    return []


def write_market(ts, book, ticks, offset, cleanup=False):
    # MT5 may send several quote events with the same millisecond stamp.
    records = []
    previous, seq = None, 0
    for r in ticks if ticks is not None else ():
        ms = int(r['time_msc']) - offset * 1000
        seq = seq+1 if previous == ms else 0
        previous = ms
        if r['ask'] >= r['bid'] > 0:
            records.append((ms, seq, float(r['bid']), float(r['ask'])))
    with db() as c:
        c.executemany('INSERT OR IGNORE INTO ticks VALUES (?,?,?,?)', records)
        if book:
            c.execute('INSERT OR REPLACE INTO depth VALUES (?,?)', (ts, json.dumps(book)))
        if cleanup:
            cutoff = ts-7*86400
            c.execute('DELETE FROM ticks WHERE ms<?', (cutoff*1000,))
            c.execute('DELETE FROM depth WHERE ts<?', (cutoff,))


def quote_moves(c, start, stop):
    """Yield bid changes in [start, stop), including the preceding tick for direction."""
    lower = start*1000
    prev = c.execute('SELECT ms,bid FROM ticks WHERE ms<? ORDER BY ms DESC,seq DESC LIMIT 1',
                     (lower,)).fetchone()
    for ms, bid in c.execute('SELECT ms,bid FROM ticks WHERE ms>=? AND ms<? ORDER BY ms,seq',
                             (lower,stop*1000)):
        direction = 0
        if prev and ms-prev[0] <= 3000:
            direction = (bid > prev[1]) - (bid < prev[1])
        yield ms//1000, bid, direction
        prev = ms, bid


def footprint_history(stop, period, count):
    """Pack older complete candles by price. The client chooses the visual price step."""
    bars = []
    with db() as c:
        for t, bid, direction in quote_moves(c, stop-period*count, stop):
            stamp = t//period*period
            if not bars or bars[-1]['time'] != stamp:
                bars.append(dict(time=stamp, open=bid, high=bid, low=bid, rows={}))
            bar = bars[-1]
            bar['high'] = max(bar['high'], bid)
            bar['low'] = min(bar['low'], bid)
            bar['close'] = bid
            row = bar['rows'].setdefault(bid, [bid, 0, 0, 0])
            row[direction+2] += 1  # down, flat, up
    for bar in bars:
        bar['rows'] = list(bar['rows'].values())
    return bars


def micro(end, after, window=3600):
    start = max(end-window, min(after, end))
    with db() as c:
        depth = c.execute('SELECT ts,levels FROM depth WHERE ts>? AND ts<=? ORDER BY ts',
                          (start,end)).fetchall()
        # Only send complete buckets, plus an overlapping tail for late MT5 ticks.
        seconds = c.execute("""SELECT ms/1000, count(*), avg(ask-bid), min(bid), max(bid)
                               FROM ticks WHERE ms>=? AND ms<? GROUP BY 1 ORDER BY 1""",
                            ((start+1)*1000, (end+1)*1000)).fetchall()
        bins = c.execute("""SELECT ms/1000, round(bid,1), count(*) FROM ticks
                            WHERE ms>=? AND ms<? GROUP BY 1,2 ORDER BY 1""",
                         ((start+1)*1000,(end+1)*1000)).fetchall()
        tape = c.execute('SELECT ms,bid,ask FROM ticks WHERE ms>=? AND ms<? ORDER BY ms DESC, seq DESC LIMIT 150',
                         ((end-3600)*1000,(end+1)*1000)).fetchall()
        moves = list(quote_moves(c, start+1, end+1))
        latest = c.execute('SELECT max(ts) FROM depth').fetchone()[0]
        first = c.execute('SELECT min(ts) FROM depth').fetchone()[0]
    return dict(end=end, first=first, latest=latest, depth=[[t,json.loads(s)] for t,s in depth],
                seconds=seconds, tape=tape, bins=bins, moves=moves)


def terminal_path():
    """Attach only when the chosen terminal process is already running."""
    import ctypes as ct
    from ctypes import wintypes as wt
    chosen = os.getenv('GOLDWATCH_MT5', r'C:\Program Files\Eagle Trader Global Markets MT5 Terminal\terminal64.exe')
    kernel = ct.WinDLL('kernel32')
    ids, size = (wt.DWORD * 8192)(), wt.DWORD()
    kernel.OpenProcess.restype = wt.HANDLE
    if not kernel.K32EnumProcesses(ids, ct.sizeof(ids), ct.byref(size)):
        return None
    for pid in ids[:size.value // ct.sizeof(wt.DWORD)]:
        h = kernel.OpenProcess(0x1000, False, pid)
        if h:
            try:
                path, n = ct.create_unicode_buffer(2048), wt.DWORD(2048)
                if kernel.QueryFullProcessImageNameW(wt.HANDLE(h), 0, path, ct.byref(n)):
                    if os.path.normcase(path.value) == os.path.normcase(chosen):
                        return chosen
            finally:
                kernel.CloseHandle(wt.HANDLE(h))


def rates_rows(rates):
    return [[int(r['time']),float(r['open']),float(r['high']),float(r['low']),float(r['close']),
             int(r['tick_volume'])] for r in rates]


class Gold:
    def __init__(self):
        self.book = []
        self.book_at = 0
        self.record_error = False
        self.ticks = None
        self.bars = {}
        self.message = '等待 MT5'
        self.symbol = os.getenv('GOLDWATCH_SYMBOL', 'XAUUSD')

    def run(self):
        import MetaTrader5 as mt
        while True:
            subscribed = False
            try:
                path = terminal_path()
                if not path:
                    self.message = 'MT5 未启动'
                    time.sleep(5)
                    continue
                if not mt.initialize(path, timeout=5000):
                    raise RuntimeError('MT5 连接失败')
                if not mt.symbol_info(self.symbol):
                    raise RuntimeError('请核对 MT5 品种名')
                subscribed = mt.market_book_add(self.symbol)
                last = sampled = cleaned = 0
                cursor = None
                while True:
                    info = mt.terminal_info()
                    if not info or not info.connected:
                        raise RuntimeError('MT5 未连接')
                    tick = mt.symbol_info_tick(self.symbol)
                    if not tick or not (tick.ask >= tick.bid > 0):
                        raise RuntimeError('请在 MT5 行情窗口显示品种')
                    if not self.ticks or self.ticks['stamp'] != tick.time_msc:
                        self.ticks = dict(bid=tick.bid, ask=tick.ask, stamp=tick.time_msc, received=clock(),
                                          confirmed=self.ticks is not None)
                    if clock()-last >= 2:
                        for tf in TFS:
                            old = self.bars.get(tf, [])
                            data = mt.copy_rates_from_pos(self.symbol,getattr(mt,'TIMEFRAME_'+tf),0,4 if old else 1501)
                            if data is None or not len(data):
                                self.bars.pop(tf, None)
                                continue
                            tail = rates_rows(data)
                            if old and tail[0][0] > old[-1][0]:
                                self.bars.pop(tf, None)
                                continue
                            self.bars[tf] = ([r for r in old if r[0] < tail[0][0]]+tail)[-1501:]
                        last = clock()
                    now = int(clock())
                    if self.ticks['confirmed'] and clock()-self.ticks['received'] < 25 and now > sampled:
                        self.book = order_book(mt.market_book_get(self.symbol)) if subscribed else []
                        self.book_at = now if self.book else 0
                        sampled = now
                        offset = round((tick.time-self.ticks['received'])/900)*900
                        if abs(tick.time-self.ticks['received']-offset) < 45 and abs(offset) <= 50400:
                            begin = max(tick.time-3600, cursor-2) if cursor else tick.time-3600
                            batch = mt.copy_ticks_from(self.symbol, datetime.fromtimestamp(begin, timezone.utc),
                                                       100000, mt.COPY_TICKS_INFO)
                            try:
                                cleanup = now-cleaned > 3600
                                write_market(now, self.book, batch, offset, cleanup)
                                if cleanup:
                                    cleaned = now
                                if batch is not None and len(batch):
                                    cursor = int(batch[-1]['time'])
                                self.record_error = batch is None
                            except sqlite3.Error:
                                self.record_error = True
                                log.exception('Quote storage failed')
                    self.message = 'MT5 已连接'
                    time.sleep(.45)
            except Exception as e:
                self.message = str(e)
                self.ticks = None
                self.bars = {}
                self.book = []
                if subscribed:
                    mt.market_book_release(self.symbol)
                mt.shutdown()
                time.sleep(6)
