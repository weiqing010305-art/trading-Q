"""Read-only bridge for the pinned, offline PA_Agent analysis modules."""
import json
import math
import sys
from dataclasses import asdict
from functools import lru_cache
from pathlib import Path
from feeds import PERIOD

ROOT = Path(__file__).resolve().parent / 'vendor' / 'PA_Agent'
COMMIT = json.loads((ROOT / 'manifest.json').read_text(encoding='utf8'))['commit']
sys.path.insert(0, str(ROOT))
from pa_agent.data.base import KlineFrame, KlineBar
from pa_agent.data.snapshot import compute_indicators
from pa_agent.ai.cycle_enums import CYCLE_POSITION_ZH
from pa_agent.ai.decision_nodes import judge_direction, judge_momentum_strength
from pa_agent.ai.kline_features import compute_kline_geometry_features
from pa_agent.ai.local_cycle_forecast import derive_forecast, VERSION
from pa_agent.ai.market_features import compute_simple_market_features
from pa_agent.ai.trend_context import build_trend_context

LABEL = {'M1':'1m', 'M5':'5m', 'M15':'15m', 'H1':'1h', 'H4':'4h', 'D1':'1d'}
WINDOW = 200


def frame_for(tf, rows, symbol='XAUUSD'):
    # Do not pass broker tick counts to PA_Agent as traded volume.
    bars = []
    for seq, (t, o, h, l, c) in enumerate(reversed(rows), 1):
        if not all(map(math.isfinite, (o,h,l,c))) or not 0 < l <= min(o,c) <= max(o,c) <= h:
            raise ValueError('invalid OHLC')
        if bars and t*1000 >= bars[-1].ts_open:
            raise ValueError('invalid time order')
        bars.append(KlineBar(seq, int(t)*1000, o, h, l, c, 0, closed=True))
    return KlineFrame(symbol, LABEL[tf], tuple(bars), compute_indicators(bars),
                      int(rows[-1][0]+PERIOD[tf])*1000)


@lru_cache(maxsize=128)
def analyze(tf, rows, symbol='XAUUSD'):
    frame = frame_for(tf, rows, symbol)
    features = compute_simple_market_features(frame)
    direction, vote = judge_direction(frame)
    trend = build_trend_context(frame, direction)
    momentum = judge_momentum_strength(frame, direction)
    forecast = derive_forecast(frame)
    cycle = forecast['current_cycle']
    # Upstream can fall back to older events within the 40-bar window.
    candles = compute_kline_geometry_features(frame, limit=40)
    summary = dict(tf=tf, count=len(rows), stamp=rows[-1][0], close=rows[-1][4],
                   cycle=cycle, state=CYCLE_POSITION_ZH[cycle].split(' (')[0],
                   direction=direction, background=trend['background_direction'],
                   conflict=trend['conflict'], quality=features.breakout_quality,
                   eventSeq=min((e.trigger_seq for e in features.breakout_events), default=None))
    return dict(summary=summary, ohlc=[r[1:5] for r in rows[-40:]], evidence=forecast['evidence'], vote=vote.reason,
                momentum=momentum.answer, momentumReason=momentum.reason,
                ema=frame.indicators.ema20[0], atr=frame.indicators.atr14[0],
                market=asdict(features), candles=[dict(asdict(g),stamp=rows[-g.seq][0])
                                                for g in candles])


def report(tf, stamp, source, frames, archive):
    """Bound every native timeframe by the selected closed bar's nominal end."""
    cutoff = stamp + PERIOD[tf]
    summaries = []
    selected = None
    for key, seconds in PERIOD.items():
        until = cutoff-seconds
        if source == 'archive':
            data = archive(key, until, WINDOW)
            raw = data['rows']
            # Native archives may end on different dates. Do not reuse an expired snapshot.
            if data.get('last') is not None and until >= data['last']+seconds:
                raw = []
        else:
            # MT5 position 0 is still forming, even if the quote is stalled.
            raw = [r for r in frames.get(key, [])[:-1] if r[0] <= until][-WINDOW:]
        rows = tuple(tuple(r[:5]) for r in raw)
        if len(rows)<40 or (key==tf and rows[-1][0]!=stamp):
            summaries.append(dict(tf=key, count=len(rows), unavailable=True))
            continue
        try:
            result = analyze(key, rows)
        except (ValueError, ArithmeticError):
            summaries.append(dict(tf=key, count=len(rows), unavailable=True))
            continue
        summaries.append(result['summary'])
        if key==tf:
            selected=result
    return dict(engine='PA_Agent', commit=COMMIT, version=VERSION, source=source,
                stamp=stamp, cutoff=cutoff, frames=summaries, selected=selected)
