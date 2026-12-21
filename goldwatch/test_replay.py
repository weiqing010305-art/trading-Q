"""Replay boundaries tested without MT5 or access to the dashboard database."""
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import feeds
import replay
import replay_tools


class ReplayTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        db = patch.object(feeds, 'DB', Path(tmp.name)/'local.sqlite')
        db.start()
        self.addCleanup(db.stop)
        feeds.setup()
        self.mt = SimpleNamespace(history=SimpleNamespace(offset=7200, last_offset=7200))

    def test_clock_match_requires_multiple_distinct_complete_minutes(self):
        self.assertIsNone(feeds.history_offset([]))
        t = 1700000040
        ticks = [dict(time_msc=(t+60*i)*1000, bid=100+i, ask=101+i) for i in range(12)]
        feeds.write_market(0, None, ticks, 0)
        minutes = [[t+7200+i*60,0,0,0,100+i] for i in range(12)]
        self.assertEqual(feeds.history_offset(minutes), 7200)
        self.assertIsNone(feeds.history_offset(minutes[:4]))
        duplicate = [[r[0]+3600,*r[1:]] for r in minutes]
        self.assertIsNone(feeds.history_offset(minutes+duplicate))

    def test_each_step_and_rewind_exclude_future_prices(self):
        start = 1796104800  # 14:00 Beijing
        raw = start+7200
        def archive(*args):
            return dict(first=1,last=100,rows=[])

        def history(mt, tf, until, count):
            if tf == 'M1':
                # Deliberately return one more minute than requested.
                return [[raw+i*60,100+i,101+i,99+i,100+i,5,0] for i in range(60)]
            seconds = feeds.PERIOD[tf]
            current = (until+seconds)//seconds*seconds
            return [[current-seconds,10,12,8,11,1,0],
                    [current,11,9999,1,9999,900,0]]

        def at(tf, n, seconds=0):
            return replay.replay_bars(tf,start+60*n+seconds,100,archive,self.mt)

        feeds.write_market(0, None, [
            dict(time_msc=(start+58*60)*1000+800,bid=168,ask=169),
            dict(time_msc=(start+58*60+1)*1000,bid=9000,ask=9001)],0)
        with patch.object(replay,'terminal_rows',history):
            for tf,minute in [('M5',55),('M15',45),('H1',0)]:
                before = at(tf,58)
                self.assertEqual(before['forming'],[start+minute*60,100+minute,158,99+minute,157,5*(58-minute),0])
                self.assertEqual(before['rows'][-1][4],11)
                current = at(tf,58,1)
                self.assertEqual(current['forming'][4],168)
                self.assertEqual(current['forming'][2],168)
                self.assertEqual(at(tf,59)['forming'][4],158)
                self.assertEqual(at(tf,58),before)
                self.assertIsNone(at(tf,60)['forming'])
            self.assertEqual(at('M1',58,1)['forming'][4],168)
            self.assertIsNone(at('M1',58)['forming'])

    def test_tick_cursor_and_micro_exclude_later_sequences(self):
        start = 1796104800
        ms = start*1000 + 7
        ticks = [dict(time_msc=ms, bid=p, ask=p+1) for p in (100,101,999)]
        feeds.write_market(0,None,ticks,0)
        one = replay_tools.step_tick(start,1)
        two = replay_tools.step_tick(one,1)
        self.assertGreater(two,one)
        self.assertEqual(replay_tools.step_tick(two,-1),one)
        self.assertEqual(replay.partial_minute(start,two)[4],101)
        self.assertEqual(feeds.micro(start-1,0,slim=True,cursor=two)['tape'][0][1],101)
        self.assertEqual([r[1] for r in replay_tools.tape(one,two)['rows']],[101])
        self.assertEqual(replay_tools.tape(two,two)['prev'][1],101)
        self.assertEqual(replay_tools.tape(start,start+1,2)['more'],True)

    def test_clock_observations_override_fallback(self):
        history = feeds.TickHistory()
        history.last_offset = 7200
        history.observed[10] = 10800
        self.assertEqual(history.offset_at(10*86400),10800)
        self.assertEqual(history.offset_at(12*86400),7200)

    def test_nondefault_retention_is_used_during_cleanup(self):
        with feeds.db() as c:
            c.execute("INSERT INTO preferences VALUES ('depth_days',30)")
        feeds.write_market(100,[[[1,10]],[[.9,10]]],None,0)
        feeds.write_market(10*86400,None,None,0,True)
        with feeds.db() as c:
            self.assertEqual(c.execute('SELECT count(*) FROM depth').fetchone()[0],1)
        feeds.write_market(32*86400,None,None,0,True)
        with feeds.db() as c:
            self.assertEqual(c.execute('SELECT count(*) FROM depth').fetchone()[0],0)

    def test_offline_aggregation_has_no_future_extrema(self):
        start = 1796104800
        raw = start+7200
        minutes = [[raw+i*60,50,55,45,50+i,5,0] for i in range(61)]
        minutes[59][2] = 9999
        def archive(tf, until, count):
            if tf!='M1':
                return dict(first=1,last=100,rows=[])
            return dict(first=raw,last=minutes[-1][0],
                        rows=[r for r in minutes if not until or r[0]<=until][-count:])
        self.mt.history.offset = None
        result = replay.replay_bars('M15',start+58*60,100,archive,self.mt)
        self.assertEqual(len(result['rows']),3)
        self.assertEqual(result['rows'][-1][0], start+1800)
        self.assertEqual(result['forming'],[start+2700,50,55,45,107,65,0])
        self.assertEqual(result['asof'], start+58*60)


if __name__ == '__main__':
    unittest.main()
