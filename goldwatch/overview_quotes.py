"""Latest quotes for the overview. Never persist a forming bar as history."""
from concurrent.futures import ThreadPoolExecutor
import threading
import time

from feeds import PERIOD
from live_market import latest, direct_quote, quote_code, quote_lines


def overlay(item, data, now):
    if not data or now-data['now'] > (6 if data['stream'] else 20):
        return
    row = data['forming']
    stamp = data.get('quoteStamp') or data['stamp']
    direct = data.get('quote') is not None
    if not direct and (not row or row[0] <= item.get('stamp',0) or now >= row[0]+PERIOD[data['tf']]):
        return
    price = data['quote'] if direct else row[4]
    delayed = stamp is not None and not -5 <= now-stamp <= 60
    prices = item.get('prices',[])
    base = prices[-1] if prices and not item['stale'] else None
    if data.get('closed') and data['closed'][-1][0] > item.get('stamp',0):
        last = data['closed'][-1]
        prices = prices+[last[4]]
        item['stamp'] = last[0]
        base = last[4]
    if direct and (stamp <= item.get('stamp',0) or data['tf']!='D1' and stamp < item.get('stamp',0)+PERIOD[data['tf']]):
        base = None
    if prices and not direct and row[0]-item['stamp'] > PERIOD[data['tf']] and item['source'] in ('okx','swap'):
        base = None
    item.update(price=price, change=(price/base-1)*100 if base else None,
                prices=(prices+[price])[-20:], quoteAt=stamp or data['now'],
                provider=data.get('quoteProvider',data['provider']), fetched=data['now'],
                status='延迟' if delayed else '推送' if data['stream'] else '最新报价' if stamp else '轮询',
                stale=delayed, loading=False)


class Quotes:
    def __init__(self):
        self.pool = ThreadPoolExecutor(8,thread_name_prefix='quotes')
        self.lock = threading.Lock()
        self.due = {}
        self.cache = {}

    def update(self, key):
        data = None
        delay = 12
        try:
            data = latest(*key,stream=True)
            delay = 0.6 if data['stream'] else 3 if data['forming'] or data.get('quote') else 25
        except Exception:
            pass  # Leave the closed price visible until a successful refresh.
        finally:
            with self.lock:
                self.cache[key] = data
                self.due[key] = time.monotonic()+delay

    def batch(self, feed, symbols):
        results = {}
        try:
            lines = {line.partition('=')[0]:line for line in quote_lines(feed,symbols)}
            prefix = 'var hq_str_' if feed=='sina' else 'v_'
            for symbol in symbols:
                try:
                    price, stamp = direct_quote(feed,symbol,lines[prefix+quote_code(feed,symbol)])
                    now = int(time.time())
                    if -5 <= now-stamp <= 60:
                        results[symbol] = dict(now=now,stamp=stamp,quote=price,forming=None,
                            provider='新浪财经' if feed=='sina' else '腾讯证券',stream=False)
                except (KeyError, IndexError, ValueError):
                    continue
        finally:
            with self.lock:
                self.cache[feed] = results
                self.due[feed] = time.monotonic()+(2 if results else 10)

    def apply(self, board, gold):
        now = board['now']
        tf = board['tf']
        batches = {}
        for feed in ('cn','hk','sina'):
            symbols = [i['symbol'] for i in board['items'] if i['source']==feed]
            with self.lock:
                if symbols and time.monotonic() >= self.due.get(feed,0):
                    self.due[feed] = float('inf')
                    self.pool.submit(self.batch,feed,symbols)
                batches[feed] = self.cache.get(feed,{})
        for item in board['items']:
            key = item['source'], item['symbol'], tf
            if key[0] in batches:
                quote = batches[key[0]].get(key[1])
                if quote:
                    overlay(item,dict(quote,tf=tf),now)
                continue
            if key[0] == 'mt5':
                tick = gold.ticks
                if tick and gold.symbol == key[1] and tick['confirmed'] and now-tick['received'] < 25:
                    overlay(item,dict(now=now, stamp=int(tick['received']),quote=tick['bid'],
                                      provider='MT5',tf=tf,stream=True,forming=None),now)
                continue
            with self.lock:
                if time.monotonic() >= self.due.get(key,0):
                    self.due[key] = float('inf')
                    self.pool.submit(self.update,key)
                data = self.cache.get(key)
            overlay(item,data,now)
        return board
