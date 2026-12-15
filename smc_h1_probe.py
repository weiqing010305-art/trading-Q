"""Offline Goldwatch event study. Run with the quant project's Python and Node on PATH."""
import json
import subprocess
from pathlib import Path

import pandas as pd


PROJECT = Path(__file__).resolve().parent
JS = r"""
const fs = require('node:fs');
const assert = require('node:assert/strict');
const src = fs.readFileSync('goldwatch/static/structure.js', 'utf8');
const inspect = new Function(src + '\nreturn inspectStructure;')();
const bars = JSON.parse(fs.readFileSync(0, 'utf8'));
const events = inspect(bars).events;
// Check that truncating future bars preserves all earlier signals at sample cutoffs.
for (const fraction of [.25, .5, .75, .95]) {
  const end = Math.floor(fraction * bars.length);
  assert.deepEqual(inspect(bars.slice(0, end)).events, events.filter(e => e.index < end));
}
process.stdout.write(JSON.stringify(events));
"""


def sample(bars, events, hold):
    """One ounce per trade, independent tests per setup, no overlapping positions within a test."""
    names = {"扫前高": "扫高低", "扫前低": "扫高低", "回踩": "回踩或反抽", "反抽": "回踩或反抽"}
    free_at = {}
    rows = []
    for event in events:
        i = event["index"]
        entry, exit_at = i + 1, i + 1 + hold
        name = names.get(event["name"], event["name"])
        if bars.date.iat[i].year < 2020 or entry < free_at.get(name, 0) or exit_at >= len(bars):
            continue
        side = 1 if event["up"] else -1
        gross = side * (bars.open.iat[exit_at] - bars.open.iat[entry])
        rows.append((name, bars.date.iat[entry].year, side, gross))
        free_at[name] = exit_at
    return pd.DataFrame(rows, columns=["setup", "year", "side", "gross"])


def main():
    bars = pd.read_parquet(PROJECT / "data/mt5/gold_20y/XAUUSD_H1.parquet")
    bars["date"] = pd.to_datetime(bars.time, unit="s")
    bars = bars.loc[bars.date.dt.year >= 2019].reset_index(drop=True)
    assert bars.time.is_monotonic_increasing and bars.time.is_unique
    ohlc = bars[["time", "open", "high", "low", "close"]]
    assert ohlc.notna().all().all()
    result = subprocess.run(["node", "-e", JS], cwd=PROJECT, check=True,
                            input=ohlc.to_json(orient="values").encode(), stdout=subprocess.PIPE)
    events = json.loads(result.stdout)
    print("Last H1 bar", bars.date.iat[-1], " | 4 prefix checks passed")
    for hold in (3, 6, 12):
        trades = sample(bars, events, hold)
        print(f"\nHolding {hold} bars | mean USD/oz | assumed round-trip costs")
        trades["net"] = trades.gross - 0.30
        stats = trades.groupby("setup").gross.agg(["size", "mean"])
        for cost in (0.30, 0.60):
            stats[f"net_{cost:.2f}"] = stats["mean"] - cost
        print(stats.round(3))
        if hold == 6:
            print("At $0.30 cost, average net per trade by entry year")
            print(trades.pivot_table(index="year", columns="setup", values="net").round(3))
            trades["period"] = trades.year.ge(2025).map({False: "2020-24", True: "2025+"})
            print(trades.groupby(["setup", "period"]).net.agg(["size", "mean", "median"]).round(3))
            print(trades.groupby(["setup", "side"]).net.agg(["size", "mean"]).round(3))


if __name__ == "__main__":
    main()
