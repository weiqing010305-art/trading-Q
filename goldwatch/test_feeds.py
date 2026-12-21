from pathlib import Path
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import feeds


class FeedTests(unittest.TestCase):
    def test_rate_volume_fields(self):
        row = dict(time=60, open=10, high=12, low=9, close=11, tick_volume=123, real_volume=17)
        self.assertEqual(feeds.rates_rows([row])[0], [60,10,12,9,11,123,17])
        row['real_volume'] = 0
        self.assertEqual(feeds.rates_rows([row])[0][5:], [123,0])

    def test_history_priority(self):
        history = feeds.TickHistory()
        with patch.object(feeds, 'clock', return_value=100*3600):
            history.request(90*3600, 100*3600, False)
            history.request(91*3600, 93*3600)
            self.assertEqual(history.todo.popitem()[0], 92)
            history.done[92] = 11
            status = history.request(91*3600, 93*3600)
            self.assertEqual(status['pending'], 1)
            self.assertEqual(status['revision'], 11)
            self.assertNotIn(92, history.todo)

    def test_book(self):
        def level(kind, p, v):
            return SimpleNamespace(type=kind, price=p, volume_dbl=v)
        self.assertEqual(feeds.order_book([level(1,101,100),level(2,100,100),level(2,99,50),
                                           level(1,103,55),level(1,103,10)]),
                         [[(101,100),(103,65)],[(100,100),(99,50)]])
        self.assertFalse(feeds.order_book([level(2,100,1)]))
        self.assertFalse(feeds.order_book([level(1,99,1),level(2,100,1)]))

    def test_cvd_prefix(self):
        with tempfile.TemporaryDirectory() as td, patch.object(feeds, 'DB', Path(td)/'test.sqlite'):
            feeds.setup()
            ticks = [dict(time_msc=t*1000, bid=p, ask=p+1)
                     for t,p in [(57598,95),(57599,98),(57600,99),(57601,100),(57602,99),(57660,98)]]
            feeds.write_market(57660, None, ticks, 0)
            self.assertEqual(feeds.cvd_prefix(57600), dict(total=0, first=None))
            self.assertEqual(feeds.cvd_prefix(57602), dict(total=2, first=57600))
            self.assertEqual(feeds.cvd_prefix(57661)['total'], 1)

    def test_footprint_history(self):
        with tempfile.TemporaryDirectory() as td, patch.object(feeds, 'DB', Path(td)/'test.sqlite'):
            feeds.setup()
            ticks = [dict(time_msc=t*1000, bid=p, ask=p+1)
                     for t,p in [(59,98),(60,99),(61,100),(61,99),(62,99),(120,110)]]
            feeds.write_market(60, [[[101,1]],[[99,1]]], ticks, 0)
            bars = feeds.footprint_history(120, 60, 1)
            self.assertEqual(bars, [dict(time=60, open=99, high=100, low=99, close=99,net=1,minDelta=0,maxDelta=2,
                                         rows=[[99,1,1,1],[100,0,0,1]])])
            page = feeds.footprint_history(120, 60, 1, depth=True)
            self.assertEqual(page, dict(bars=bars, depth=[[60, [[[101,1]],[[99,1]]]]]))
            self.assertEqual(feeds.footprint_history(60, 3, 1, depth=True)['depth'], [])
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
            self.assertFalse(feeds.micro(101,0)['depth'])
            self.assertTrue(feeds.micro(101,0)['tape'])
            feeds.write_market(31*86400,[],None,0,True)
            self.assertFalse(feeds.micro(101,0)['tape'])


if __name__=='__main__':
    unittest.main()
