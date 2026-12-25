import base64
import hashlib
import hmac
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import time
import unittest
from unittest.mock import Mock, patch

from harness_bridge import respond, snapshot
from market_hub import Hub
from watch_service import Watch, deliver, rule_key


def sample(*pairs):
    return dict(source='us', symbol='AAPL', tf='M15', exchange='', provider='test',
                rows=[[stamp, price, price, price, price, 1] for stamp, price in pairs])


class HubTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.loader = Mock(return_value=sample((100, 90), (200, 99)))
        self.hub = Hub(None, Path(temp.name)/'test.sqlite', self.loader)
        self.addCleanup(self.hub.pool.shutdown)
        self.watch = Watch(self.hub)
        self.watch.setup()
        self.rule = dict(action='add', source='us', symbol='AAPL', tf='M15', price=100, direction='up')

    def test_store_and_rollback(self):
        key = ('us', 'AAPL', 'M15')
        with patch('market_hub.time.time', return_value=300):
            self.assertFalse(self.hub.read(*key)['stale'])
            self.hub.read(*key)
            self.loader.assert_called_once()
            board = self.hub.overview('M15', False)
            apple = next(i for i in board['items'] if i['symbol']=='AAPL')
            self.assertAlmostEqual(apple['change'], 10)
            self.assertFalse(apple['stale'])
            self.assertFalse(self.hub.pending)
        with patch('market_hub.time.time', return_value=400):
            self.loader.return_value = sample((100, 50))
            cached = self.hub.read(*key)
            self.assertTrue(cached['stale'])
            self.assertEqual(cached['rows'][-1][4], 99)
            with self.assertRaises(ValueError):
                self.hub.read(*key, fresh=True)
            self.assertEqual(self.loader.call_count, 2)
        with patch('market_hub.time.time', return_value=500):
            self.loader.return_value = sample((200, 99), (300, 110))
            self.assertFalse(self.hub.read(*key, fresh=True)['stale'])
        with self.watch.db() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM candles').fetchone()[0], 3)

    def test_bad_identity(self):
        with self.assertRaises(ValueError):
            self.hub.read('us', 'AAPL:M1', 'D1')
        self.loader.assert_not_called()
        with self.assertRaises(ValueError):
            self.hub.read('us', 'NVDA', 'M15')
        for diff in [dict(tf='H4'), dict(price=float('nan')), dict(symbol='XYZ/ABC'),
                     dict(source='okx', symbol='BTC-USDT-SWAP')]:
            with self.assertRaises(ValueError):
                rule_key({**self.rule, **diff})

    def test_recovery_and_pause(self):
        rule = self.watch.change(self.rule)['rules'][0]
        with self.assertRaises(ValueError):
            self.watch.change(self.rule)
        self.watch.check(rule, sample((100, 91), (200, 130), (300, 90)))
        self.watch.check(rule, dict(sample((300, 90), (400, 101)), stale=True))
        self.assertFalse(self.watch.summary()['events'])
        restored = Watch(self.hub)
        restored.setup()
        bars = sample((300, 90), (400, 100), (500, 102))
        restored.check(rule, bars)
        restored.check(rule, bars)
        self.assertEqual([e['stamp'] for e in restored.summary()['events']], [400])
        restored.check(rule, sample((100, 91)))
        self.assertEqual(restored.summary()['rules'][0]['stamp'], 500)
        toggle = dict(action='toggle', id=rule['id'])
        restored.change(toggle)
        restored.check(rule, sample((500, 102), (600, 80)))
        restored.change(toggle)
        restored.check(rule, sample((600, 80), (700, 102)))
        self.assertEqual(len(restored.summary()['events']), 1)

    @patch('watch_service.crypt', side_effect=lambda value, encrypt: value)
    @patch('watch_service.deliver', return_value=True)
    def test_channel_permission_and_expiry(self, send, crypt):
        with self.assertRaises(ValueError):
            self.watch.change(dict(self.rule, feishu=True))
        with self.assertRaises(ValueError):
            self.watch.change(dict(action='configure',hook='https://example.com'))
        cfg = dict(action='configure',hook='https://open.feishu.cn/open-apis/bot/v2/hook/fakehook1234',secret='hidden')
        state = self.watch.change(cfg)
        self.assertNotIn('hidden', json.dumps(state))
        self.assertNotIn('fakehook', json.dumps(state))
        rule = self.watch.change(dict(self.rule, feishu=True, direction='down'))['rules'][0]
        self.watch.check(rule, sample((100, 105)))
        self.watch.check(rule, sample((100, 105), (200, 99)))
        send.assert_not_called()
        now = int(time.time())
        bars = sample((200, 99), (now-1800, 110), (now-900, 90))
        self.watch.check(rule, bars)
        self.watch.check(rule, bars)
        send.assert_called_once()
        self.assertEqual([e['delivery'] for e in self.watch.summary()['events']], ['已推送', '本地'])
        self.assertFalse(self.watch.change(cfg)['rules'][0]['feishu'])
        self.assertFalse(self.watch.change(dict(action='disconnect'))['configured'])

    @patch('watch_service.requests.post')
    def test_signature_and_failure(self, post):
        post.return_value.status_code = 200
        post.return_value.json.return_value = {'code':0}
        self.assertTrue(deliver(('unused', 'test'), 'hello'))
        body = post.call_args.kwargs['json']
        expected = hmac.new((body['timestamp']+'\ntest').encode(), b'', hashlib.sha256).digest()
        self.assertEqual(base64.b64decode(body['sign']), expected)
        self.assertFalse(post.call_args.kwargs['allow_redirects'])
        post.return_value.json.return_value = {'code':1}
        self.assertFalse(deliver(('unused',''), 'hello'))

    @patch('harness_bridge.HTTPConnection')
    def test_cache_only_bridge(self, connection):
        def call(method, **params):
            return respond(dict(id=3, method=method, params=params))
        self.assertIn('tools', call('initialize')['result']['capabilities'])
        self.assertIsNone(respond({'method':'notifications/initialized'}))
        self.assertEqual(len(call('tools/list')['result']['tools']), 1)
        self.assertIn('error', call('tools/call',name='market_overview',arguments={'url':'bad'}))
        self.assertIn('error', call('tools/call',name='watch'))
        with self.assertRaises(ValueError):
            snapshot('M15&refresh=true')
        connection.assert_not_called()
        response = connection.return_value.getresponse.return_value
        response.status = 200
        response.read.return_value = b'{"now":1,"items":[{"symbol":"AAPL","secret":"hidden"}]}'
        data = call('tools/call', name='market_overview')['result']
        self.assertFalse(data['isError'])
        self.assertNotIn('hidden',str(data))
        connection.return_value.request.assert_called_once_with('GET','/api/overview?refresh=false&tf=D1')

