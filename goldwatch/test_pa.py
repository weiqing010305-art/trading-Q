import hashlib
import json
import unittest

import app
import pa_bridge as pa
from pa_agent.ai.local_cycle_forecast import classify_cycle
from pa_agent.ai.market_features import compute_simple_market_features
from pa_agent.ai.kline_features import compute_kline_geometry_features
from pa_agent.ai.decision_nodes import judge_direction


class AgentTests(unittest.TestCase):
    def test_pinned_upstream(self):
        manifest=json.loads((pa.ROOT/'manifest.json').read_text(encoding='utf8'))
        self.assertEqual(manifest['commit'],'51e9036b4fa61e518547ccbb8113d4e482942ab7')
        for path, digest in manifest['files'].items():
            self.assertEqual(hashlib.sha256((pa.ROOT/path).read_bytes()).hexdigest(),digest,path)

    def test_native_results_and_order(self):
        for tf in app.TFS:
            rows=app.bars(tf,0,200)['rows']
            data=app.pa(tf,rows[-1][0],'archive')
            json.dumps(data,allow_nan=False)
            result=data['selected']
            frame=pa.frame_for(tf,[r[:5] for r in rows])
            self.assertTrue(all(b.closed and b.volume==0 and b.seq==i and b.ts_open==rows[-i][0]*1000
                                for i,b in enumerate(frame.bars,1)))
            self.assertEqual(result['summary']['cycle'],classify_cycle(frame))
            self.assertEqual(result['summary']['direction'],judge_direction(frame)[0])
            market=compute_simple_market_features(frame)
            self.assertEqual(result['market']['supports'],market.supports)
            self.assertEqual(result['market']['resistances'],market.resistances)
            self.assertEqual(result['candles'][0]['bar_type'],compute_kline_geometry_features(frame)[0].bar_type)
            for ev in market.breakout_events:
                self.assertEqual(result['candles'][ev.trigger_seq-1]['stamp'],rows[-ev.trigger_seq][0])
            for f in data['frames']:
                if not f.get('unavailable'):
                    self.assertLessEqual(f['stamp']+pa.PERIOD[f['tf']],data['cutoff'])

    def test_forming_and_future_excluded(self):
        rows=app.bars('M15',0,240)['rows']
        def run(feed,stamp):
            return pa.report('M15',stamp,'mt5',{'M15':feed},lambda *_:self.fail('mixed archive'))
        stamp=rows[-2][0]
        base=run(rows,stamp)
        self.assertIsNotNone(base['selected'])
        changed=rows[:-1]+[(rows[-1][0],4000,8000,1,1000,0)]
        self.assertEqual(base,run(changed,stamp))
        self.assertIsNone(run(rows,rows[-1][0])['selected'])
        self.assertEqual(run(rows[:201],rows[199][0]),run(rows,rows[199][0]))
        self.assertIsNone(run(rows[:39],rows[37][0])['selected'])

    def test_false_breakout_confirmation(self):
        # Include cents so upstream infers the same price increment as XAUUSD.
        bars=[(1700000000+900*i,100.01,101,99,100,5) for i in range(60)]
        bars += [(1700054000,100,103,99,102,2),(1700054900,102,102,99,100,9)]
        def snapshot(end):
            return pa.report('M15',bars[end][0],'archive',{},
                       lambda tf,ts,n:dict(rows=[r for r in bars if r[0]<=ts] if tf=='M15' else []))['selected']
        before,after=snapshot(-2),snapshot(-1)
        self.assertEqual(before['market']['breakout_quality'],'close_breakout')
        self.assertEqual(after['market']['breakout_quality'],'failed')
        ev=after['market']['breakout_events'][0]
        self.assertEqual((ev['event'],ev['trigger_seq']),('failed',1))
        bars.extend((bars[61][0]+i*900,100,101,99,100,1) for i in range(1,16))
        older=snapshot(-1)
        self.assertEqual(older['summary']['eventSeq'],16)
        self.assertEqual(older['candles'][15]['stamp'],bars[61][0])

    def test_invalid_requests(self):
        for args in [('EURUSD',100,'archive'),('M5',0,'mt5'),('H1',100,'custom')]:
            with self.assertRaises(app.HTTPException):
                app.pa(*args)


if __name__=='__main__':
    unittest.main()
