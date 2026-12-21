"""Replay timestamps are exclusive. Never use the final OHLC of an open candle."""
from datetime import datetime, timezone
from functools import lru_cache

from feeds import PERIOD, db, rates_rows, quote_key


def merge(rows, stamp):
    return [stamp, rows[0][1], max(r[2] for r in rows), min(r[3] for r in rows),
            rows[-1][4], sum(r[5] for r in rows), sum(r[6] for r in rows)]


def aggregate(rows, seconds):
    result = []
    for r in rows:
        start = r[0] // seconds * seconds
        if result and result[-1][0] == start:
            last = result[-1]
            last[2] = max(last[2], r[2])
            last[3] = min(last[3], r[3])
            last[4] = r[4]
            last[5] += r[5]
            last[6] += r[6]
        else:
            result.append([start, *r[1:]])
    return result


def partial_minute(start, end):
    if start >= end:
        return None
    with db() as c:
        prices = [p for p, in c.execute(
            'SELECT bid FROM ticks WHERE ms>=? AND (ms,seq)<(?,?) ORDER BY ms,seq',
            (start*1000, *quote_key(end)))]
    if prices:
        return [start, prices[0], max(prices), min(prices), prices[-1], len(prices), 0]


def partial_candle(start, end, rows, tick):
    # Even if a source returned an extra minute, it must not leak into this bar.
    parts = [r for r in rows if start <= r[0] and r[0]+60 <= end]
    if tick and start <= tick[0] < end:
        parts.append(tick)
    return merge(parts, start) if parts else None


@lru_cache(maxsize=6)
def minute_archive(archive, seconds, last):
    data = archive('M1', last, 150000)['rows']
    return aggregate(data, seconds)


def from_minutes(archive, seconds, until, count, last):
    from bisect import bisect_right
    rows = minute_archive(archive, seconds, last)
    i = bisect_right(rows, min(until, last+60-seconds), key=lambda r: r[0])
    return rows[max(0,i-count):i]


def terminal_rows(mt, tf, until, count):
    if not mt.bars.get(tf):
        return []
    import MetaTrader5 as terminal
    rates = terminal.copy_rates_from(mt.symbol, getattr(terminal, 'TIMEFRAME_'+tf),
                                     datetime.fromtimestamp(until, timezone.utc), count)
    if rates is None:
        return []
    return [r for r in rates_rows(rates) if r[0] <= until]


def clock_offset(mt, t):
    h = mt.history
    if hasattr(h, 'offset_at'):
        return h.offset_at(t)
    return h.offset if h.offset is not None else h.last_offset


def replay_bars(tf, end, count, archive, mt, *, preview=True):
    seconds = PERIOD[tf]
    # Archived and recent MT5 bars both carry broker wall time.
    # More recent broker bars must use the same clock correction as stored ticks.
    boundary = archive('M5', 0, 1)['last']
    offset = clock_offset(mt, end) or 0
    recent = boundary is None or end+offset > boundary+300
    cutoff = end + offset
    start = int(cutoff) // seconds * seconds
    until = int(cutoff)-seconds
    start_utc = start-offset
    m1 = archive('M1', 0, 1)
    source = 'archive'
    rows = []
    if recent and mt.history.offset is not None:
        rows = terminal_rows(mt, tf, until, count)
        if rows:
            source = 'mt5'
    if not rows:
        native = archive(tf, until, count)
        if native['last'] is not None and until < native['last']+seconds:
            rows = native['rows']
        elif m1['last'] is not None and m1['first'] <= cutoff <= m1['last']+60+seconds:
            rows = from_minutes(archive, seconds, until, count, m1['last'])
            source = 'minutes'
    closed = []
    for r in rows:
        stamp = r[0]-offset
        if getattr(mt.history, 'observed', None):
            stamp = r[0] - (clock_offset(mt, stamp) or 0)
        if stamp+seconds <= end and (not closed or stamp > closed[-1][0]):
            closed.append([stamp, *r[1:]])
    forming = None
    asof = closed[-1][0]+seconds if closed else None
    if preview and start < cutoff:
        # Use all completed minutes of the active period. For older archives
        # with no M1 coverage, fall back to the smallest available subperiod.
        parts = []
        for lower in ('M1', 'M5', 'M15', 'H1', 'H4'):
            step = PERIOD[lower]
            if step >= seconds:
                break
            if cutoff-start < step:
                continue
            n = int(cutoff-start)//step
            raw = []
            if recent and mt.history.offset is not None:
                raw = terminal_rows(mt, lower, int(cutoff)-step, n)
            if not raw:
                raw = archive(lower, int(cutoff)-step, n)['rows']
            parts = [[r[0]-offset, *r[1:]] for r in raw if r[0]>=start and r[0]+step<=cutoff]
            if parts:
                asof = parts[-1][0]+step
                break
        tail = partial_minute(int(end)//60*60, end)
        forming = partial_candle(start_utc, end, parts, tail)
        if tail:
            asof = end
    return dict(rows=closed, forming=forming, asof=asof, offset=offset, source=source)
