from unittest import TestCase
from unittest.mock import patch
from live_market import latest, trades


class LiveMarketTests(TestCase):
    @patch('live_market.time.time', return_value=158)
    @patch('live_market.fetch')
    def test_forming_is_separate(self, fetch, clock):
        fetch.return_value.json.return_value = dict(code='0',data=[
            ['120000','4','7','4','6','123','0','0','0'],
            ['60000','4','5','3','4','167','0','0','1']])
        data=latest('swap','BTC-USDT-SWAP','M1')
        self.assertEqual(data['forming'],[120,4,7,4,6,123])
        self.assertEqual(data['closed'],[[60,4,5,3,4,167]])
        clock.return_value=182
        self.assertIsNone(latest('swap','BTC-USDT-SWAP','M1')['forming'])

    @patch('live_market.fetch')
    def test_trade_identity_and_size(self, fetch):
        sample=dict(instId='BTC-USDT',tradeId='5',ts='5555',px='0.00001',sz='0.002',side='sell')
        fetch.return_value.json.return_value=dict(code='0',data=[sample,
             dict(sample,instId='BTC-USDT-SWAP'),dict(sample,sz='NaN'),dict(sample,side='unknown')])
        result=trades('okx','BTC-USDT','12')
        self.assertEqual(result['rows'],[[5555,0.00001,-1,0.002,'5']])
        self.assertEqual(fetch.call_args.kwargs['after'],'12')

    @patch('live_market.fetch')
    def test_bad_symbols_do_not_reach_feed(self,fetch):
        for args in [('swap','BTC-USDT','M1'),('okx','BTC-USDT-SWAP','M1'),('cn','600519','H4')]:
            with self.assertRaises(ValueError):
                latest(*args)
        with self.assertRaises(ValueError):
            trades('okx','BTC-USDT','foo')
        fetch.assert_not_called()

