"""Local OpenMobius concept search and bounded Goldwatch structure snapshots."""
from functools import lru_cache
import json
import math
from pathlib import Path
import re

from model_api import ModelError

SOURCE = Path(__file__).parent / "vendor/OpenMobius/concepts.jsonl"
EXTRA = {
    "fair_value_gap": "FVG 公允缺口 公允价值缺口 价值缺口",
    "inversion_fair_value_gap": "IFVG 反向缺口 反转缺口 反转FVG",
    "order_block": "OB 订单块 订单区 订单流块",
    "breaker_block": "BB 破坏块 突破块 破位块",
    "unicorn_model": "Unicorn 独角兽",
    "change_of_character": "CHoCH 性格转变 结构转向 方向改变",
    "break_of_structure": "BOS 结构突破",
    "market_structure_shift": "MSS 市场结构转变",
    "liquidity_sweep": "扫高 扫低 扫前高 扫前低 扫完前高 扫完前低 扫过前高 扫过前低 扫流动性 流动性扫取 扫损 扫取",
    "premium_and_discount": "溢价区 折价区 溢折价 溢价 折价",
    "buy_side_liquidity": "BSL 买方流动性",
    "sell_side_liquidity": "SSL 卖方流动性",
    "equal_highs": "EQH 等高",
    "equal_lows": "EQL 等低",
    "asian_session_range": "亚盘 亚洲盘",
    "displacement": "位移",
    "kill_zone": "Killzone 杀戮区",
}
# These are the chart's display conventions, separate from teaching material.
CHART_RULES = {
    "fair_value_gap": "金衡要求三棒缺口至少为 0.12 ATR，中棒实体至少为 0.60 ATR，首次触及便从活动区移除。",
    "inversion_fair_value_gap": "金衡要求收盘穿过原缺口远端至少 0.10 ATR，确认棒之后才统计回测。",
    "order_block": "金衡还要求强位移和同向 FVG。原 OB 的远端一旦被影线触及就移除，教学资料可能采用收盘标准。",
    "breaker_block": "金衡先要求扫取，再要求击穿原 OB 与反向 CHoCH 间隔不超过五根。两者顺序可交换。",
    "unicorn_model": "金衡取同方向 BB 与 FVG 的重叠区，具体边界以图上确认的区域为准。",
    "break_of_structure": "金衡主结构用左右各四根确认摆动点。收盘越界至少 0.10 ATR，且需同向强实体或连续两次越界。",
    "change_of_character": "金衡将与上一次结构方向相反的有效突破标为 CHoCH。单次影线扫取不改变方向。",
    "premium_and_discount": "金衡在保护点和弱端都确认后才画区间，区间中点为均衡价。",
}
ZONE_NAMES = {"FVG", "IFVG", "OB", "BB", "Unicorn"}
EVENT_NAMES = {"BOS", "CHoCH", "扫前高", "扫前低", "反抽", "回踩"}


@lru_cache(maxsize=1)
def corpus():
    cards = {}
    with SOURCE.open(encoding="utf8") as src:
        for line in src:
            card = json.loads(line)
            cards[card["id"]] = card
    return cards


def search(question):
    """Match exact aliases before shorter embedded terms. Keep Latin word boundaries."""
    query = question.strip().casefold()
    ranked = []
    for key, card in corpus().items():
        preferred = [card["name"], *EXTRA.get(key, "").split()]
        best = 0
        for i, name in enumerate(preferred + card["aliases"]):
            term = name.strip().casefold()
            if len(term) < 2 or term not in query or term in ("ict", "smc"):
                continue
            if not re.search(r"(?<![a-z0-9])" + re.escape(term) + r"(?![a-z0-9])", query):
                continue
            score = (100 if term == query else 0) + (30 if i < len(preferred) else 0) + min(len(term), 25)
            best = max(best, score)
        if best:
            ranked.append((best, key))
    ranked.sort(reverse=True)
    return [corpus()[key] for score, key in ranked[:4] if score >= min(30, ranked[0][0] - 3)]


def references(cards):
    return [dict(id=c["id"], name=c["name"], chart_rule=CHART_RULES.get(c["id"]), definition=c["definition"][:330],
                 rules=c["rules"][:2], mistakes=c["mistakes"][:1]) for c in cards]


def local_answer(question):
    cards = [dict(c, chart_rule=CHART_RULES.get(c["id"])) for c in search(question)]
    if not cards and re.fullmatch(r"(?i)(什么是|介绍一下|介绍)?\s*(ict|smc)\s*(是什么|体系|交易法)?[？?。]?", question):
        return dict(count=len(corpus()), cards=[corpus()[k] for k in
                    ("market_structure", "liquidity_sweep", "fair_value_gap")],
                    answer="ICT 是 Inner Circle Trader 的简称，SMC 指 Smart Money Concepts。两者都研究市场结构、流动性和价格失衡。可从下列三张卡入门。图上标记是价格形态，不能证明机构实际持仓。")
    if not cards:
        return dict(count=len(corpus()), cards=[], answer="未匹配到概念。请补充术语，例如 FVG、订单块或流动性扫取。")
    focus = ("mistakes" if re.search("误区|错误|陷阱|误判|注意|假突破", question) else
             "rules" if re.search("识别|判断|确认|条件|形成|怎么|如何|失效|有效", question) else "definition")
    answers = []
    for card in cards:
        value = card[focus] or card["definition"]
        if isinstance(value, list):
            words = set(re.findall("失效|无效|收盘|影线|突破|回补|反转|方向", question))
            value = " ".join(sorted(value, key=lambda s: -sum(w in s for w in words))[:2])
        answers.append(card["name"] + "　" + value[:480] + ("…" if len(value)>480 else ""))
    return dict(count=len(corpus()), cards=cards, answer="\n\n".join(answers))


def structure(raw, context):
    """Accept only chart-produced bounded numbers and labels. K1 must match server OHLC."""
    def require(ok):
        if not ok:
            raise ModelError("ICT 结构与已收盘快照不匹配，请刷新后重试。")

    def price(n):
        require(type(n) in (float, int) and 0 < n < 1e8 and math.isfinite(n))
        return n

    def age(n):
        require(type(n) is int and 0 <= n < count)
        return n

    def group(key, limit):
        data = raw.get(key)
        require(type(data) is list and len(data) <= limit and all(type(r) is dict for r in data))
        return data

    require(type(raw) is dict and raw.get("time") == context["last_open_epoch"]
            and raw.get("ohlc") == list(context["OHLC"]["K1"]))
    count = raw.get("count")
    require(type(count) is int and 40 <= count <= 1500)
    bias = raw.get("bias")
    require(type(bias) is int and bias in (-1, 0, 1))
    result = dict(count=count, bias=bias, events=[], zones=[], levels=[])
    for rows, allowed, key in [(group("events", 8), EVENT_NAMES, "events"),
                                (group("zones", 11), ZONE_NAMES, "zones")]:
        for r in rows:
            name = r.get("name")
            require(type(name) is str and name in allowed and type(r.get("up")) is bool)
            item = dict(name=name, up=r["up"], age=age(r.get("age")))
            if key == "events":
                item.update(price=price(r.get("price")))
            else:
                item.update(top=price(r.get("top")), bottom=price(r.get("bottom")))
                require(item["top"] > item["bottom"])
            result[key].append(item)
    for r in group("levels", 6):
        require(r.get("name") in ("BSL", "SSL"))
        result["levels"].append(dict(name=r["name"], price=price(r.get("price"))))
    if raw.get("range") is not None:
        bounds = raw["range"]
        require(type(bounds) is list and len(bounds)==2)
        low, high = map(price, bounds)
        require(low < high)
        mid = (low + high) / 2
        close = context["close"]
        location = ("区间外" if close < low or close > high else
                    "溢价" if close > mid else "折价" if close < mid else "均衡")
        result["range"] = dict(low=low, high=high, mid=mid, location=location)
    return result


def relevant(facts):
    names = [r["name"] for r in facts["events"][::-1][:3] + facts["zones"][::-1]]
    if facts.get("range"):
        names.append("溢价区")
    names += [r["name"] for r in facts["levels"]] + ["Market Structure", "位移"]
    cards = {}
    for name in names:
        if name in ("回踩", "反抽"):
            continue
        found = search(name)
        if found:
            cards[found[0]["id"]] = found[0]
        if len(cards) == 5:
            break
    return list(cards.values())

