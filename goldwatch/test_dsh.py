import json
from unittest import TestCase
from unittest.mock import patch

import dsh_link
import harness_bridge as bridge


class HarnessTests(TestCase):
    @patch.object(bridge,'ANALYSIS',True)
    @patch.object(bridge,'request_json')
    def test_chart_is_scoped(self,request):
        tools = bridge.respond(dict(id=1,method='tools/list'))['result']['tools']
        self.assertEqual([t['name'] for t in tools],['market_overview','market_chart','market_analysis'])
        def call(**args):
            return bridge.respond(dict(id=2,method='tools/call',params=dict(name='market_chart',arguments=args)))
        for bad in [dict(id='../account'),dict(id='a'*16,url='x'),dict(id=1),{}]:
            self.assertIn('error',call(**bad))
        request.assert_not_called()
        request.return_value = dict(symbol='BTC-USDT')
        self.assertFalse(call(id='a'*16)['result']['isError'])
        request.assert_called_once_with('/api/ai/dsh/chart/'+'a'*16)

    @patch.object(bridge,'ANALYSIS',True)
    @patch.object(bridge,'request_json')
    def test_live_overview_filters_fields(self,request):
        request.return_value = dict(now=1,items=[dict(quoteAt=1,private='hidden',status='推送')]*8)
        result = bridge.snapshot('M15')
        self.assertNotIn('hidden',json.dumps(result))
        self.assertEqual(result['items'][0]['quoteAt'],1)
        request.assert_called_once_with('/api/overview?refresh=true&tf=M15')

    @patch('dsh_link.time.time',return_value=1500)
    def test_pinned_cutoff_and_expiry(self,clock):
        sample = dict(source='market',feed='okx',symbol='BTC-USDT',stamp=1000,frames=[],
                      selected=dict(summary=dict(tf='M15'),ohlc=[[1,2,1,2]]*40),private='hidden')
        key = dsh_link.pin(sample,0,False)
        report = dsh_link.chart(key,None)
        self.assertNotIn('private',report)
        self.assertIsNone(report['quote'])
        clock.return_value += 1801
        with self.assertRaises(ValueError):
            dsh_link.chart(key,None)
