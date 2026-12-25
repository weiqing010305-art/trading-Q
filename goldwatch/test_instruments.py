from unittest import TestCase
from unittest.mock import Mock, patch
from datetime import datetime

from instruments import remember, diagnosis, search, book
from stock_quotes import CHINA, yahoo_hk


class InstrumentTests(TestCase):
    @patch('instruments.requests.get')
    def test_lookup(self, get):
        get.return_value.content = b'v_hint="hk~00700~\\u817e\\u8baf~tx~GP^hk~11111~other~a~QZ"'
        self.assertEqual(search('腾讯', 'hk'), [['hk', '00700', '腾讯']])
        self.assertEqual(search('腾讯', 'unknown'), [])
        get.assert_called_once()

    @patch('instruments.fetch')
    def test_five_levels(self, fetch):
        fields = ['0'] * 31
        fields[2] = '000001'
        fields[9:13] = ['10', '99', '9.99', '101']
        fields[19:21] = ['10.01', '88']
        fetch.return_value.content = ('v_sz000001="'+'~'.join(fields)+'";').encode()
        self.assertEqual(book('cn', '000001')['bids'][0], ['10', '99'])
        self.assertEqual(book('cn', '000001')['asks'], [['10.01', '88']])
        with self.assertRaises(ValueError):
            book('cn', '600519')

    @patch('pa_bridge.analyze')
    def test_diagnosis_cannot_read_another_chart_or_future_bar(self, analyze):
        analyze.return_value = {'summary': {'tf': 'M1'}}
        remember(dict(source='us', symbol='TEST', exchange='', tf='M1',
                      rows=[[60*i, 1, 2, 1, 2, 30] for i in range(1, 51)]))
        result = diagnosis('M1', 2400, 'us', 'TEST', '')
        self.assertEqual(result['symbol'], 'TEST')
        self.assertEqual(analyze.call_args.args[1][-1][0], 2400)
        self.assertEqual(analyze.call_args.args[2], 'TEST')
        for feed, symbol in [('mt5', 'TEST'), ('us', 'OTHER')]:
            with self.assertRaises(ValueError):
                diagnosis('M1', 2400, feed, symbol, '')

    def test_hk_lunch_excluded(self):
        fetch = Mock()
        times = [int(datetime(2025, 2, 10, h, m, tzinfo=CHINA).timestamp())
                 for h, m in [(11, 30), (12, 0), (12, 30), (13, 0), (13, 30)]]
        fetch.return_value.json.return_value = {'chart': {'result': [{
            'meta': {'symbol': '0700.HK', 'exchangeTimezoneName': 'Asia/Hong_Kong'},
            'timestamp': times, 'indicators': {'quote': [
                {k: [1]*5 for k in ('open', 'high', 'low', 'close', 'volume')}]}
        }]}}
        rows = yahoo_hk(fetch, '00700', 'H1', times[-1]+1800)
        self.assertEqual([(r[0], r[5]) for r in rows], [(times[0], 1), (times[3], 2)])
