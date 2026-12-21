"""Read-only historical quotes and coverage for the desktop replay."""
import time

from feeds import db, DB, depth_days, quote_key
from replay import clock_offset, terminal_rows


def tape(start, end, limit=20000):
    with db() as c:
        rows = c.execute("""SELECT ms,bid,ask,seq FROM ticks
            WHERE (ms,seq)>=(?,?) AND (ms,seq)<(?,?) ORDER BY ms,seq LIMIT ?""",
            (*quote_key(start), *quote_key(end), limit+1)).fetchall()
        prev = c.execute("""SELECT ms,bid,ask,seq FROM ticks WHERE (ms,seq)<(?,?)
            ORDER BY ms DESC,seq DESC LIMIT 1""", quote_key(start)).fetchone()
    return dict(rows=rows[:limit], more=len(rows)>limit, prev=prev)


def step_tick(at, direction):
    with db() as c:
        # Moving backwards excludes the last visible tick.
        if direction > 0:
            row = c.execute("SELECT ms,seq FROM ticks WHERE (ms,seq)>=(?,?) ORDER BY ms,seq LIMIT 1",
                            quote_key(at)).fetchone()
        else:
            row = c.execute("""SELECT ms,seq FROM ticks WHERE (ms,seq)<(?,?)
                            ORDER BY ms DESC,seq DESC LIMIT 1 OFFSET 1""", quote_key(at)).fetchone()
    return (row[0]*1000+row[1]+1)/1e6 if row else None


def coverage(start, span, history, mt):
    import numpy as np
    cells = 144
    step = span//cells
    stop = start+span
    now = int(time.time())
    offset = clock_offset(mt, start+span//2) or 0
    flags = [0]*cells
    def mark(times, period):
        for t in times:
            t = int(t)-offset
            if t >= now or t+period <= start or t >= stop:
                continue
            for j in range(max(0,(t-start)//step), min(cells,(min(t+period,now)-start+step-1)//step)):
                flags[j] |= 1

    last = 0
    for tf, period in [('M5',300), ('M1',60)]:
        try:
            times = history(tf)['time'].to_numpy()
        except FileNotFoundError:
            continue
        last = max(last, times[-1])
        a,b = np.searchsorted(times, [start+offset-period+1,stop+offset])
        mark(times[a:b],period)
    if mt.history.offset is not None and stop+offset>last:
        tf, period = ('M1',60) if span<=86400 else ('M15',900)
        rows = terminal_rows(mt,tf,min(now,stop)+offset,span//period+2)
        mark((r[0] for r in rows),period)
    with db() as c:
        for i in range(cells):
            lo,hi = start+i*step,start+(i+1)*step
            if lo>now:
                break
            if c.execute('SELECT 1 FROM ticks WHERE ms>=? AND ms<? LIMIT 1',(lo*1000,hi*1000)).fetchone():
                flags[i] |= 2
            if c.execute('SELECT 1 FROM depth WHERE ts>=? AND ts<? LIMIT 1',(lo,hi)).fetchone():
                flags[i] |= 4
        days = depth_days(c)
    return dict(flags=flags, days=days, mb=round(DB.stat().st_size/1048576,1), offset=offset,
                measured=(start+span//2)//86400 in mt.history.observed)


def next_open(at, history, mt):
    """Only skip gaps bracketed by known bar times."""
    import numpy as np
    offset = clock_offset(mt,at) or 0
    raw = int(at)+offset
    for tf,seconds in [('M1',60),('M5',300)]:
        try:
            ts = history(tf)['time'].to_numpy()
        except FileNotFoundError:
            continue
        if raw>ts[-1] and mt.history.offset is not None:
            rows = terminal_rows(mt,tf,min(raw+4*86400,int(time.time())+offset),4*86400//seconds+2)
            ts = [r[0] for r in rows]
        i = np.searchsorted(ts,raw,side='right')
        if 0<i<len(ts):
            if ts[i-1]+seconds<=raw:
                return int(ts[i])-offset+seconds
            return at
    return at
