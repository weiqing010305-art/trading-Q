from unittest import TestCase
from unittest.mock import patch
from okx_stream import Stream
from live_market import latest
from overview_quotes import overlay


class StreamTests(TestCase):
    def test_symbol_isolation_confirmation_and_expiry(self):
        stream = Stream('business')
        key = ('candle1m','BTC-USDT')
        stream.wanted[key] = float('inf')
        def send(symbol, close, final):
            stream.accept(dict(arg=dict(channel=key[0],instId=symbol),
                               data=[['60000','2','5','1',close,'10','0','0',final]]))
        send('BTC-USDT','4','0')
        send('BTC-USDT','3','1')
        send('BTC-USDT','2','0')
        send('ETH-USDT','5','1')
        self.assertEqual(list(stream.data),[key])
        self.assertEqual(stream.data[key][2][0][4],'3')
        stream.wanted[key] = 0
        self.assertFalse(stream.active())
        self.assertFalse(stream.data)

    @patch('live_market.fetch')
    @patch('live_market.business.read')
    @patch('live_market.time.time',return_value=135)
    def test_push_and_rest_fallback(self,clock,read,fetch):
        bars = [['120000','2','5','1','4','10','0','0','0'],
                ['60000','2','5','1','3','10','0','0','1']]
        read.return_value = (134,bars)
        info = latest('okx','BTC-USDT','M1',stream=True)
        self.assertTrue(info['stream'])
        self.assertEqual(info['forming'][4],4)
        self.assertEqual(info['closed'][0][4],3)
        fetch.assert_not_called()
        read.return_value = None
        fetch.return_value.json.return_value = dict(code='0',data=bars)
        self.assertFalse(latest('okx','BTC-USDT','M1',stream=True)['stream'])
        fetch.assert_called_once()

    def test_board_history_is_immutable_and_lag_explicit(self):
        history = [90,100]
        item = dict(prices=history,stamp=60,source='okx',stale=False)
        info = dict(provider='OKX',now=130,stamp=None,stream=True,tf='M1',forming=[120,101,110,100,105,3])
        overlay(item,info,131)
        self.assertEqual(item['price'],105)
        self.assertAlmostEqual(item['change'],5)
        self.assertEqual(history,[90,100])
        self.assertEqual(item['status'],'推送')
        other = dict(stale=False,source='us')
        overlay(other,dict(info,stamp=10,stream=False),131)
        self.assertTrue(other['stale'])
        self.assertEqual(other['status'],'延迟')
        untouched = dict(stale=True,source='us')
        overlay(untouched,info,160)
        self.assertNotIn('price',untouched)

    @patch('live_market.time.time', return_value=1797908674)
    @patch('live_market.fetch')
    def test_stock_quote_survives_bar_outage(self,fetch,clock):
        from unittest.mock import Mock
        fields = ['']*31
        fields[3],fields[30] = '1514.99','20261222110430'
        line = ('v_sh600519="'+'~'.join(fields)+'";').encode()
        fetch.side_effect = [OSError('501'),Mock(content=line)]
        info = latest('cn','600519','D1')
        self.assertEqual(info['quote'],1514.99)
        self.assertIsNone(info['forming'])
        self.assertFalse(info['closed'])
