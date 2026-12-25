"""Public stock bars. Timestamps are UTC seconds at the start of the bar."""
from datetime import datetime, timedelta, timezone
import re
import time
from zoneinfo import ZoneInfo

import requests

from feeds import PERIOD


CHINA = timezone(timedelta(hours=8))
NEW_YORK = ZoneInfo("America/New_York")
MINUTES = {"M1": 1, "M5": 5, "M15": 15, "H1": 60, "D1": 101}


def stock_code(market, symbol):
    if market == "cn":
        match = re.fullmatch(r"([034689][0-9]{5})(?:\.(SH|SZ|BJ))?", symbol)
        if match:
            code, suffix = match.groups()
            venue = "SH" if code[0] == "6" else "SZ" if code[0] in "03" else "BJ"
            if suffix is None or suffix == venue:
                return code, venue
        raise ValueError("请输入六位 A 股代码，如 600519、000001 或 920599.BJ")
    if market == "hk":
        match = re.fullmatch(r"([0-9]{1,5})(?:\.HK)?", symbol)
        if not match or not int(match[1]):
            raise ValueError("请输入港股代码，如 700 或 00700.HK")
        return match[1].zfill(5), "HK"
    if market == "us" and re.fullmatch(r"[A-Z][A-Z0-9]{0,9}(?:[.-][A-Z]{1,2})?", symbol):
        return symbol.replace(".", "-"), "US"
    raise ValueError("请输入美股代码，如 AAPL、NVDA 或 BRK.B")


def asian_bar(fields, venue, tf, now):
    stamp, op, close, high, low, volume = fields[:6]
    if tf == "D1":
        day = datetime.strptime(stamp, "%Y-%m-%d").replace(tzinfo=CHINA)
        start = day.replace(hour=9, minute=30)
        end = day.replace(hour=16 if venue == "HK" else 15)
    else:
        fmt = "%Y%m%d%H%M" if stamp.isdigit() else "%Y-%m-%d %H:%M"
        end = datetime.strptime(stamp, fmt).replace(tzinfo=CHINA)
        start = end - timedelta(seconds=1800 if tf == "M30" else PERIOD[tf])
    if end.timestamp() <= now:
        return [int(start.timestamp()), op, high, low, close, float(volume) * (1 if venue == "HK" else 100)]


def hk_hours(rows, now):
    # Rebuild from 30-minute bars so a 60-minute bar never spans the lunch break.
    by_time = {r[0]: r for r in rows}
    for t, row in sorted(by_time.items()):
        start = datetime.fromtimestamp(t, CHINA)
        if (start.hour, start.minute) == (11, 30):
            yield row
        elif (start.hour, start.minute) in ((9, 30), (10, 30), (13, 0), (14, 0), (15, 0)):
            tail = by_time.get(t + 1800)
            if tail and t + 3600 <= now:
                yield [t, row[1], max(float(row[2]), float(tail[2])),
                       min(float(row[3]), float(tail[3])), tail[4], row[5] + tail[5]]


def eastmoney(fetch, code, venue, tf, now):
    market = {"HK": 116, "SH": 1, "SZ": 0, "BJ": 0}[venue]
    hourly = venue == "HK" and tf == "H1"
    data = fetch("https://push2his.eastmoney.com/api/qt/stock/kline/get",
                 secid=f"{market}.{code}", klt=30 if hourly else MINUTES[tf], fqt=0,
                 lmt=800, end=20500101, fields1="f1,f2,f3,f4,f5,f6",
                 fields2="f51,f52,f53,f54,f55,f56").json()["data"]
    if not data or data["code"] != code or data["market"] != market:
        raise ValueError("东方财富未返回匹配代码")
    parsed = (asian_bar(s.split(","), venue, "M30" if hourly else tf, now)
              for s in data["klines"])
    rows = [r for r in parsed if r]
    return list(hk_hours(rows, now)) if hourly else rows


def tencent(fetch, code, venue, tf, now):
    ticker = venue.lower() + code
    if tf == "D1":
        period = "day"
        response = fetch("https://web.ifzq.gtimg.cn/appstock/app/fqkline/get",
                         param=f"{ticker},day,,,640,")
    else:
        period = "m" + str(MINUTES[tf])
        response = fetch("https://ifzq.gtimg.cn/appstock/app/kline/mkline",
                         param=f"{ticker},{period},,800")
    data = response.json()["data"][ticker][period]
    return [row for b in data if (row := asian_bar(b, venue, tf, now))]


def yahoo_us(fetch, code, tf, now, host):
    interval, span = {"M1": ("1m", "5d"), "M5": ("5m", "1mo"), "M15": ("15m", "1mo"),
                      "H1": ("60m", "3mo"), "D1": ("1d", "2y")}[tf]
    response = fetch(f"https://{host}.finance.yahoo.com/v8/finance/chart/{code}",
                     interval=interval, range=span, includePrePost="false")
    data = response.json()["chart"]["result"][0]
    meta = data["meta"]
    if (meta["symbol"].upper() != code or meta["exchangeTimezoneName"] != "America/New_York"
            or meta["currency"] != "USD" or meta["instrumentType"] not in ("EQUITY", "ETF")):
        raise ValueError("未匹配到美元计价的美股或 ETF")
    q = data["indicators"]["quote"][0]
    rows = []
    for i, t in enumerate(data["timestamp"]):
        local = datetime.fromtimestamp(t, NEW_YORK)
        opening = local.replace(hour=9, minute=30, second=0)
        closing = local.replace(hour=16, minute=0, second=0)
        if tf == "D1":
            t = int(opening.timestamp())
            end = closing.timestamp()
        else:
            # Yahoo sometimes appends a last-trade snapshot with a non-bar timestamp.
            if not opening <= local < closing or (t - opening.timestamp()) % PERIOD[tf]:
                continue
            end = min(t + PERIOD[tf], closing.timestamp())
        if end <= now:
            rows.append([t, *[q[k][i] for k in ("open", "high", "low", "close", "volume")]])
    return rows[-800:]


def yahoo_hk(fetch, code, tf, now):
    symbol = f"{int(code):04d}.HK"
    minutes = 30 if tf == "H1" else MINUTES[tf]
    data = fetch(f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}",
                 range="5d" if minutes == 1 else "1mo", interval=f"{minutes}m",
                 includePrePost="false").json()["chart"]["result"][0]
    meta = data["meta"]
    if meta["symbol"] != symbol or meta["exchangeTimezoneName"] != "Asia/Hong_Kong":
        raise ValueError("港股代码不匹配")
    quote = data["indicators"]["quote"][0]
    rows = []
    for i, t in enumerate(data["timestamp"]):
        local = datetime.fromtimestamp(t, CHINA)
        start = local.hour * 60 + local.minute
        if not (570 <= start < 720 or 780 <= start < 960):
            continue
        if t % (minutes * 60) or t + minutes * 60 > now:
            continue
        values = [quote[k][i] for k in ("open", "high", "low", "close", "volume")]
        if None not in values:
            rows.append([t, *values])
    return list(hk_hours(rows, now))[-800:] if tf == "H1" else rows[-800:]


def stock_bars(fetch, market, symbol, tf):
    if tf not in MINUTES:
        raise ValueError("股票支持 M1、M5、M15、H1 和 D1")
    code, venue = stock_code(market, symbol)
    now = time.time()
    if market == "us":
        sources = [("Yahoo Finance", lambda host=host: yahoo_us(fetch, code, tf, now, host))
                   for host in ("query1", "query2")]
    else:
        sources = [("东方财富", lambda: eastmoney(fetch, code, venue, tf, now))]
        if market == "cn" or tf == "D1":
            sources.append(("腾讯证券", lambda: tencent(fetch, code, venue, tf, now)))
        else:
            sources.append(("Yahoo Finance", lambda: yahoo_hk(fetch, code, tf, now)))
    for provider, read in sources:
        try:
            rows = read()
            if rows:
                return rows, provider
        except (requests.RequestException, KeyError, TypeError, IndexError, ValueError):
            continue
    raise ValueError("暂无已完成 K 线，请核对股票代码、切换周期或稍后重试")
