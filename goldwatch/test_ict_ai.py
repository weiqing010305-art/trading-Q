"""No model credentials or external services needed."""
from contextlib import contextmanager
import json
import time
import unittest
from unittest.mock import patch, MagicMock

import app
import ict_knowledge as kb
import pa_llm as llm
from test_ai import STAGE1, STAGE2

ICT_RESULT = dict(direction="bearish", reasoning="观察上方压力", evidence=["K1 收盘"],
                  watch_points=["等待回测"], invalidation="收回前高", risk="缺少跟随")


@contextmanager
def fake_transport(provider, spec):
    def answer(messages, schema=None):
        results = {id(llm.FIRST): STAGE1, id(llm.SECOND): STAGE2, id(llm.ICT): ICT_RESULT}
        return (json.dumps(results[id(schema)]) if schema else "固定资料回答"), 100
    yield answer


class TestResearch(unittest.TestCase):
    def test_glossary(self):
        self.assertEqual(len(kb.corpus()),346)
        self.assertEqual(kb.search("IFVG 如何确认？")[0]["id"], "inversion_fair_value_gap")
        self.assertEqual(kb.search("订单块的误区")[0]["id"], "order_block")
        self.assertEqual({c["id"] for c in kb.search("BOS 和 CHoCH 有何区别")},
                         {"break_of_structure", "change_of_character"})
        self.assertFalse(kb.search("今日天气如何"))
        self.assertIn("三根", kb.local_answer("如何识别 FVG")["answer"])

    def test_local_only(self):
        req = MagicMock(headers={"origin":app.URL, "x-goldwatch":"pa","content-type":"application/json"})
        with patch("model_api.remote_spec", side_effect=AssertionError):
            result = app.knowledge(req, {"question":"扫流动性"})
            self.assertIn("liquidity_sweep",result.body.decode())

    def test_verdict(self):
        for d, label in [("neutral","方向未决"), ("bullish","方向一致"), ("bearish","方向分歧")]:
            cross = llm.cross_check(STAGE1, STAGE2, dict(ICT_RESULT,direction=d))
            self.assertEqual(cross["verdict"], label)
            self.assertEqual(cross["gate"], "wait")

    def test_guard(self):
        context = dict(OHLC={"K1":[110,120,90,100]}, last_open_epoch=123)
        raw = dict(time=123,ohlc=[110,120,90,100],count=40,bias=1,events=[],zones=[],levels=[])
        self.assertEqual(kb.structure(raw,context)["count"],40)
        for override in [dict(time=122),dict(ohlc=[110,121,90,100]),dict(count=1501),
                         dict(events=[dict(name="BOS", up=True, age=-1, price=110)]),
                         dict(levels=[dict(name="SSL",price=float("nan"))])]:
            with self.assertRaises(llm.ModelError):
                kb.structure({**raw, **override},context)

    @patch("model_api.remote_spec",return_value=("https://example.org","mock","fake"))
    def test_independent_jobs(self, _):
        report=app.pa("M15",app.bars("M15",0,1)["last"],"archive")
        raw=dict(time=report["stamp"],ohlc=list(report["selected"]["ohlc"][-1]),count=50,
                 bias=-1,events=[dict(name="BOS",up=False,price=3100,age=2)],zones=[],levels=[])
        for mode, n in [("ict",1),("dual",3)]:
            job=llm.Analysis()
            calls=[]
            @contextmanager
            def record(provider,spec):
                with fake_transport(provider,spec) as complete:
                    def tracked(messages,schema):
                        calls.append(messages[1]["content"])
                        return complete(messages,schema)
                    yield tracked

            def wait():
                for _ in range(300):
                    view=job.status()
                    if view["status"]!="running":
                        self.assertEqual(view["status"],"done",view)
                        return view
                    time.sleep(.01)
                self.fail("timeout")

            with patch("model_api.transport", record):
                job.start(report,0,"deepseek",mode=="dual","mock",mode=mode,structure=raw,opening="请解释确认条件")
                view=wait()
                self.assertEqual(len(calls),n)
                self.assertTrue(all("请解释确认条件" in t for t in calls))
                self.assertEqual(view["requests"],n)
                self.assertTrue(all("footprint" in t for t in calls))
                self.assertIn("OpenMobius",calls[-1])
                self.assertNotIn("PA_Agent",calls[-1])
                self.assertNotIn(STAGE1["key_signals"][0],calls[-1])
                self.assertNotIn("timeframes",calls[-1])
                self.assertEqual(bool(view["cross"]),mode=="dual")
                self.assertTrue(all("OpenMobius" not in t for t in calls[:-1]))
                job.start(None,0,"",False,"","IFVG 为什么失效？",view["id"])
                self.assertEqual(wait()["chat"][0]["a"],"固定资料回答")
                self.assertIn("inversion_fair_value_gap",calls[-1])

