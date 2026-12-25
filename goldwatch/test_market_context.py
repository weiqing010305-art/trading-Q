"""No browser, broker, paid model or external network needed."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from types import SimpleNamespace

import app
import feeds
import harness_bridge
import market_context as context


class BackgroundTests(TestCase):
    def test_cutoff_and_clock(self):
        with TemporaryDirectory() as folder, patch.object(feeds,'DB',Path(folder)/'quotes.sqlite'):
            feeds.setup()
            ticks = [dict(time_msc=t*1000,bid=p,ask=p+1) for t,p in
                     [(57596,10),(57597,11),(57598,10),(57599,12),(57600,99)]]
            feeds.write_market(57599,[[[13,2]],[[12,1]]],ticks,0)
            feeds.write_market(57600,[[[100,2]],[[99,1]]],None,0)
            data=context.footprint(dict(source='mt5',stamp=57600-60+7200,selected=dict(summary=dict(tf='M1'))),7200)
            self.assertEqual((data['cutoff'],data['samples'],data['delta'],data['cvd']),(57600,4,1,1))
            self.assertEqual(data['book']['time'],57599)
            self.assertFalse(context.gold_footprint(50000)['available'])

    def test_headless_uses_closed_prefix(self):
        history=app.bars('M15',0,151)['rows']
        frames={'M15':[[t+7200,*r] for t,*r in history]}
        gold=SimpleNamespace(symbol='XAUUSD',bars=frames,ticks=None,history=SimpleNamespace(offset=7200))
        report,offset,raw=context.latest_report(gold,None,None)
        self.assertEqual(raw['time'],history[-2][0])
        self.assertEqual(raw['ohlc'],list(history[-2][1:5]))
        self.assertEqual(report['stamp']-offset,raw['time'])
        self.assertTrue(report['stale'])
        frames['M15'][-1][4]=999999
        self.assertEqual(context.latest_report(gold,None,None)[2],raw)

    @patch.object(harness_bridge,'ANALYSIS',True)
    @patch.object(harness_bridge,'request_json')
    def test_query_without_id(self,request):
        def call(args):
            return harness_bridge.respond(dict(id=10,method='tools/call',params=dict(name='market_analysis',arguments=args)))
        for args in [dict(id='x'),dict(symbol='../'),dict(tf='D1&refresh=1'),dict(feed='watch')]:
            self.assertIn('error',call(args))
        request.assert_not_called()
        request.return_value=dict(symbol='XAUUSD')
        result=call({})['result']
        self.assertFalse(result['isError'])
        self.assertEqual(json.loads(result['content'][0]['text'])['symbol'],'XAUUSD')
        self.assertIn('symbol=XAUUSD',request.call_args.args[0])
