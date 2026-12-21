"""Read-only XAUUSD broker quotes and sampled depth."""
import json
import logging
import os
import sqlite3
import threading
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
        CREATE TABLE IF NOT EXISTS clock_log (symbol TEXT, day INTEGER, skew INTEGER, PRIMARY KEY(symbol,day));
        CREATE TABLE IF NOT EXISTS preferences (name TEXT PRIMARY KEY, value INTEGER);
        CREATE TABLE IF NOT EXISTS broker_clock (symbol TEXT PRIMARY KEY, offset INTEGER);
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


def depth_days(c):
    row = c.execute("SELECT value FROM preferences WHERE name='depth_days'").fetchone()
    return row[0] if row and row[0] in (7, 30, 90) else 7


def quote_key(t):
    # Cursor is exclusive. Within one millisecond, use sequence as a tie-break.
    return divmod(round(t * 1_000_000), 1000)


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
            c.execute('DELETE FROM ticks WHERE ms<?', ((ts-30*86400)*1000,))
            c.execute('DELETE FROM depth WHERE ts<?', (ts-depth_days(c)*86400,))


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


def cvd_prefix(stop):
    """Net bid moves since Beijing midnight, excluding the first visible tick."""
    start = (stop + 28800) // 86400 * 86400 - 28800
    total = 0
    first = None
    with db() as c:
        for stamp, _, direction in quote_moves(c, start, stop):
            if first is None:
                first = stamp
            total += direction
    return dict(total=total, first=first)


def footprint_history(stop, period, count, depth=False):
    """Pack older complete candles by price. The client chooses the visual price step."""
    bars = []
    with db() as c:
        for t, bid, direction in quote_moves(c, stop-period*count, stop):
            stamp = t//period*period
            if not bars or bars[-1]['time'] != stamp:
                bars.append(dict(time=stamp, open=bid, high=bid, low=bid, rows={}))
            bar = bars[-1]
            bar['net'] = bar.get('net',0)+direction
            bar['maxDelta'] = max(bar.get('maxDelta',0),bar['net'])
            bar['minDelta'] = min(bar.get('minDelta',0),bar['net'])
            bar['high'] = max(bar['high'], bid)
            bar['low'] = min(bar['low'], bid)
            bar['close'] = bid
            row = bar['rows'].setdefault(bid, [bid, 0, 0, 0])
            row[direction+2] += 1  # down, flat, up
    for bar in bars:
        bar['rows'] = list(bar['rows'].values())
    if not depth:
        return bars
    # Keep every second through M1. For longer candles retain the last
    # recorded book in each of at most 60 time buckets per candle.
    stride = max(1, period // 60)
    with db() as c:
        frames = c.execute('''SELECT ts,levels FROM depth WHERE ts IN
            (SELECT max(ts) FROM depth WHERE ts>=? AND ts<? GROUP BY ts/?)
            ORDER BY ts''', (stop-period*count, stop, stride))
        return dict(bars=bars, depth=[[t, json.loads(levels)] for t, levels in frames])


def micro(end, after, window=3600, slim=False, cursor=None):
    start = max(end-window, min(after, end))
    with db() as c:
        depth = c.execute('SELECT ts,levels FROM depth WHERE ts>? AND ts<=? ORDER BY ts',
                          (start,end)).fetchall()
        # Only send complete buckets, plus an overlapping tail for late MT5 ticks.
        seconds = [] if slim else c.execute("""SELECT ms/1000, count(*), avg(ask-bid), min(bid), max(bid)
                               FROM ticks WHERE ms>=? AND ms<? GROUP BY 1 ORDER BY 1""",
                            ((start+1)*1000, (end+1)*1000)).fetchall()
        bins = [] if slim else c.execute("""SELECT ms/1000, round(bid,1), count(*) FROM ticks
                            WHERE ms>=? AND ms<? GROUP BY 1,2 ORDER BY 1""",
                         ((start+1)*1000,(end+1)*1000)).fetchall()
        tape = c.execute('SELECT ms,bid,ask FROM ticks WHERE ms>=? AND ms<? ORDER BY ms DESC, seq DESC LIMIT 150',
                         ((end-3600)*1000,(end+1)*1000)).fetchall()
        moves = list(quote_moves(c, start+1, end+1))
        if cursor is not None and cursor > end+1:
            lower = (end+1)*1000
            tail = c.execute("SELECT ms,bid,ask FROM ticks WHERE ms>=? AND (ms,seq)<(?,?) ORDER BY ms,seq",
                             (lower, *quote_key(cursor))).fetchall()
            prev = tape[0] if tape else None
            for tick in tail:
                ms, bid, _ = tick
                direction = (bid > prev[1]) - (bid < prev[1]) if prev and ms-prev[0]<=3000 else 0
                moves.append((end+1, bid, direction))
                prev = tick
            tape = (tail[::-1]+tape)[:150]
        latest = c.execute('SELECT max(ts) FROM depth').fetchone()[0]
        first = c.execute('SELECT min(ts) FROM depth').fetchone()[0]
        first_tick = c.execute('SELECT min(ms)/1000 FROM ticks').fetchone()[0]
        last_tick = c.execute('SELECT max(ms)/1000 FROM ticks').fetchone()[0]
    return dict(end=end, first=first, latest=latest, firstTick=first_tick, latestTick=last_tick,
                depth=[[t,json.loads(s)] for t,s in depth],
                seconds=seconds, tape=tape, bins=bins, moves=moves)


def history_offset(minutes):
    """Recover broker clock over a market closure from overlapping, closed Bid minutes."""
    if not minutes:
        return None
    prices = {r[0]: r[4] for r in minutes[:-1]}
    with db() as c:
        ms = c.execute('SELECT max(ms) FROM ticks').fetchone()[0]
        if not ms:
            return None
        end = ms//60000*60
        observed = {}
        for t, bid in c.execute('SELECT ms/60000*60,bid FROM ticks WHERE ms>=? AND ms<? ORDER BY ms,seq',
                                ((end-900)*1000, end*1000)):
            observed[t] = bid
    if len(set(observed.values())) < 4:
        return None
    matches = [offset for offset in range(-50400, 50401, 900)
               if sum(prices.get(t+offset) == bid for t,bid in observed.items())
               >= max(5, len(observed)*0.8)]
    return matches[0] if len(matches)==1 else None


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
             int(r['tick_volume']),int(r['real_volume'])] for r in rates]


class TickHistory:
    """One worker per terminal connection. Recent hours first, visible hours first of all."""
    def __init__(self):
        self.lock = threading.Lock()
        self.todo = {}
        self.done = {}
        self.failed = {}
        self.active = None
        self.offset = None
        self.last_offset = None
        self.observed = {}
        self.logged = None
        self.started = False

    def request(self, start, end, priority=True):
        now = int(clock())
        start, end = max(start, now-30*86400), min(end, now)
        hours = range(start//3600, (end+3599)//3600) if start < end else ()
        with self.lock:
            for h in hours:
                if h in self.done or h == self.active or self.failed.get(h, 0) > now:
                    continue
                if priority or h not in self.todo:
                    self.todo.pop(h, None)
                    self.todo[h] = True
            return dict(ready=self.offset is not None,
                        pending=sum(h in self.todo or h == self.active for h in hours),
                        failed=sum(h in self.failed for h in hours),
                        revision=sum(self.done.get(h, 0) for h in hours))

    def offset_at(self, stamp):
        return self.observed.get(int(stamp)//86400, self.offset if self.offset is not None else self.last_offset)

    def connect(self, mt, symbol, offset):
        day = int(clock())//86400
        if self.logged != (day, offset):
            with db() as c:
                c.execute('INSERT OR REPLACE INTO clock_log VALUES (?,?,?)', (symbol,day,offset))
            self.observed[day] = offset
            self.logged = day, offset
        if self.last_offset != offset:
            with db() as c:
                c.execute('INSERT OR REPLACE INTO broker_clock VALUES (?,?)', (symbol,offset))
            self.last_offset = offset
        self.offset = offset
        if not self.started:
            now = int(clock())
            self.request(now-7*86400, now, False)
            self.started = True
            threading.Thread(target=self.run, args=(mt, symbol), daemon=True).start()

    def run(self, mt, symbol):
        while True:
            with self.lock:
                offset = self.offset
                hour = self.todo.popitem()[0] if self.todo and offset is not None else None
                self.active = hour
            if hour is None:
                time.sleep(.4)
                continue
            try:
                start = hour*3600
                end = min(start+3600, int(clock()))
                shift = self.offset_at(start)
                stamp = lambda t: datetime.fromtimestamp(t+shift, timezone.utc)
                batch = mt.copy_ticks_range(symbol, stamp(start), stamp(end), mt.COPY_TICKS_INFO)
                if batch is None or offset != self.offset:
                    raise RuntimeError('MT5 history unavailable')
                # Use half-open hours, even when the terminal includes the last endpoint.
                batch = batch[(batch['time_msc'] >= (start+shift)*1000) &
                              (batch['time_msc'] < (end+shift)*1000)]
                write_market(end, None, batch, shift)
                with self.lock:
                    self.done[hour] = len(batch)+1
                    self.failed.pop(hour, None)
            except Exception:
                log.exception('MT5 tick history failed for hour %s', hour)
                with self.lock:
                    self.failed[hour] = int(clock())+60
            finally:
                with self.lock:
                    self.active = None
            time.sleep(.08)


class Gold:
    def __init__(self):
        self.book = []
        self.book_at = 0
        self.record_error = False
        self.history = TickHistory()
        self.ticks = None
        self.bars = {}
        self.message = '等待 MT5'
        self.symbol = os.getenv('GOLDWATCH_SYMBOL', 'XAUUSD')

    def run(self):
        import MetaTrader5 as mt
        with db() as c:
            self.history.observed = dict(c.execute("SELECT day,skew FROM clock_log WHERE symbol=?", (self.symbol,)))
            saved = c.execute('SELECT offset FROM broker_clock WHERE symbol=?', (self.symbol,)).fetchone()
            self.history.last_offset = saved[0] if saved else None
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
                last = sampled = cleaned = checked_offset = 0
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
                    if self.history.offset is None and now-checked_offset>60:
                        checked_offset = now
                        recovered = history_offset(self.bars.get('M1'))
                        if recovered is not None:
                            self.history.connect(mt, self.symbol, recovered)
                    if self.ticks['confirmed'] and clock()-self.ticks['received'] < 25 and now > sampled:
                        self.book = order_book(mt.market_book_get(self.symbol)) if subscribed else []
                        self.book_at = now if self.book else 0
                        sampled = now
                        offset = round((tick.time-self.ticks['received'])/900)*900
                        if abs(tick.time-self.ticks['received']-offset) < 45 and abs(offset) <= 50400:
                            self.history.connect(mt, self.symbol, offset)
                            begin = max(tick.time-3600, cursor-2) if cursor else tick.time-3600
                            batch = mt.copy_ticks_from(self.symbol, datetime.fromtimestamp(begin, timezone.utc),
                                                       100000, mt.COPY_TICKS_INFO)
                            try:
                                cleanup = now-cleaned > 3600
                                write_market(now, self.book, batch, offset, cleanup)
                                if cleanup:
                                    with self.history.lock:
                                        self.history.done = {h:n for h,n in self.history.done.items()
                                                             if h*3600 >= now-30*86400}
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
                self.history.offset = None
                self.message = str(e)
                self.ticks = None
                self.bars = {}
                self.book = []
                if subscribed:
                    mt.market_book_release(self.symbol)
                mt.shutdown()
                time.sleep(6)
