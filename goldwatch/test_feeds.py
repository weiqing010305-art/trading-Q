import itertools
import json
from pathlib import Path
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import feeds


class FeedTests(unittest.TestCase):
    def test_book(self):
        def level(kind, p, v):
            return SimpleNamespace(type=kind, price=p, volume_dbl=v)
        self.assertEqual(feeds.order_book([level(1,101,100),level(2,100,100),level(2,99,50),
                                           level(1,103,55),level(1,103,10)]),
                         [[(101,100),(103,65)],[(100,100),(99,50)]])
        self.assertFalse(feeds.order_book([level(2,100,1)]))
        self.assertFalse(feeds.order_book([level(1,99,1),level(2,100,1)]))

    def test_footprint_history(self):
        with tempfile.TemporaryDirectory() as td, patch.object(feeds, 'DB', Path(td)/'test.sqlite'):
            feeds.setup()
            ticks = [dict(time_msc=t*1000, bid=p, ask=p+1)
                     for t,p in [(59,98),(60,99),(61,100),(61,99),(62,99),(120,110)]]
            feeds.write_market(60, [[[101,1]],[[99,1]]], ticks, 0)
            bars = feeds.footprint_history(120, 60, 1)
            self.assertEqual(bars, [dict(time=60, open=99, high=100, low=99, close=99,
                                         rows=[[99,1,1,1],[100,0,0,1]])])
            self.assertFalse(feeds.micro(7200, 0)['depth'])
            long_view = feeds.micro(7200, 0, 14400)
            self.assertEqual(len(long_view['depth']), 1)
            self.assertEqual(len(long_view['moves']), 6)

    def test_quote_replay(self):
        with tempfile.TemporaryDirectory() as td, patch.object(feeds, 'DB', Path(td)/'test.sqlite'):
            feeds.setup()
            book=[[[101,200]],[[100,200]]]
            rows=[dict(time_msc=7300000,bid=100,ask=101),
                  dict(time_msc=7300000,bid=101,ask=102),
                  dict(time_msc=7301000,bid=200,ask=202)]
            for _ in range(2):
                feeds.write_market(100,book,rows,7200)
            feeds.write_market(101,book,None,7200)
            past=feeds.micro(100,0)
            self.assertEqual(past['seconds'],[(100,2,1,100,101)])
            self.assertEqual(len(past['tape']),2)
            self.assertEqual(past['moves'],[(100,100,0),(100,101,1)])
            self.assertEqual(feeds.micro(101,100)['moves'],[(101,200,1)])
            self.assertEqual(feeds.micro(101,0)['moves'][-1],(101,200,1))
            self.assertEqual(len(past['depth']),1)
            self.assertEqual(sum(r[2] for r in past['bins']),2)
            self.assertEqual(len(feeds.micro(101,100)['seconds']),1)
            feeds.write_market(700000,[],None,0,True)
            self.assertFalse(feeds.micro(101,0)['tape'])


class SignalTests(unittest.TestCase):
    def test_agreement(self):
        import signals
        self.assertEqual(sum(bool(signals.consensus(x)) for x in
                         itertools.product([-1,0,1],repeat=4)),2)
        self.assertIsNone(signals.consensus([1,1,1]))

    def test_reference_cases(self):
        import signals
        p=feeds.ROOT.parent/'exports/mt5/validation/m15_mtf'
        refs=json.loads((p/'reference.json').read_text())
        with (p/'fixtures.txt').open() as f:
            self.assertEqual(int(f.readline()),len(refs))
            for case in refs:
                kind,n=map(int,f.readline().split())
                rows=[list(map(float,f.readline().split())) for _ in range(n)]
                tf=('D1','H4','H1','M15')[kind]
                candles=tuple(tuple(r[1:]) for r in rows)
                expected=case['factor'][-1]
                self.assertAlmostEqual(signals.factor(tf,candles),expected,places=5,msg=case['label'])
                if 'history' in case['label']:
                    bars=[[r[0],0,*r[1:],0] for r in rows]+[[10**10,1,999,1,700,0]]
                    res=signals.calculate({tf:bars})
                    self.assertEqual(res['rows'][kind]['stamp'],rows[-1][0])
                    self.assertAlmostEqual(res['rows'][kind]['score'],expected,places=5)


if __name__=='__main__':
    unittest.main()
