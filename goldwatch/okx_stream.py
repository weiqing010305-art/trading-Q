"""Demand-driven OKX public channels, shared by all local charts."""
from collections import deque
import json
import logging
import threading
import time
from urllib.parse import urlsplit
from urllib.request import getproxies, proxy_bypass

import websocket


def proxy_options(host):
    proxy = urlsplit(getproxies().get('https',''))
    if proxy.hostname and not proxy_bypass(host):
        return dict(http_proxy_host=proxy.hostname, http_proxy_port=proxy.port or 80)
    return {}


class Stream:
    def __init__(self, endpoint):
        self.url = 'wss://ws.okx.com/ws/v5/' + endpoint
        self.lock = threading.Lock()
        self.wanted = {}
        self.data = {}
        self.worker = None
        self.stop = threading.Event()

    def read(self, channel, symbol, max_age=6):
        key = (channel, symbol)
        with self.lock:
            now = time.monotonic()
            if self.stop.is_set() or key not in self.wanted and len(self.wanted) >= 96:
                return None
            self.wanted[key] = now + 30
            if not self.worker or not self.worker.is_alive():
                self.worker = threading.Thread(target=self.run, daemon=True, name=self.url.split('/')[-1])
                self.worker.start()
            packet = self.data.get(key)
            if packet and now - packet[0] < max_age:
                return packet[1], list(packet[2])

    def accept(self, msg):
        arg = msg.get('arg', {})
        key = (arg.get('channel'), arg.get('instId'))
        rows = msg.get('data')
        if not rows:
            return
        with self.lock:
            if key not in self.wanted:
                return
            previous = self.data.get(key)
            if key[0] == 'trades-all':
                values = previous[2] if previous else deque(maxlen=500)
                values.extendleft(rows)
            elif key[0] == 'books5':
                values = rows[:1]
            else:
                bars = {int(r[0]): r for r in previous[2]} if previous else {}
                for row in rows:
                    t = int(row[0])
                    if row[8] in ('0','1') and (t not in bars or bars[t][8] != '1'):
                        bars[t] = row
                values = [bars[t] for t in sorted(bars, reverse=True)[:4]]
            self.data[key] = (time.monotonic(), int(time.time()), values)

    def active(self):
        with self.lock:
            now = time.monotonic()
            for key in list(self.wanted):
                if self.wanted[key] <= now:
                    del self.wanted[key]
                    self.data.pop(key, None)
            if not self.wanted:
                self.worker = None
            return set(self.wanted)

    def run(self):
        backoff = 1
        while not self.stop.is_set() and self.active():
            ws = None
            try:
                options = proxy_options('ws.okx.com')
                ws = websocket.create_connection(self.url, timeout=6, **options)
                ws.settimeout(1)
                subscribed = set()
                seen = check = time.monotonic()
                ping = False
                while not self.stop.is_set():
                    if time.monotonic() >= check:
                        active = self.active()
                        if not active:
                            return
                        for op, keys in [('unsubscribe', subscribed-active), ('subscribe', active-subscribed)]:
                            if keys:
                                args = [dict(channel=c, instId=s) for c,s in keys]
                                ws.send(json.dumps(dict(op=op, args=args)))
                        subscribed = active
                        check = time.monotonic()+0.5
                    try:
                        raw = ws.recv()
                    except websocket.WebSocketTimeoutException:
                        idle = time.monotonic()-seen
                        if idle > 24:
                            raise TimeoutError()
                        if idle > 15 and not ping:
                            ws.send('ping')
                            ping = True
                        continue
                    if not raw:
                        raise ConnectionError()
                    seen, ping = time.monotonic(), False
                    if raw != 'pong':
                        msg = json.loads(raw)
                        if msg.get('data'):
                            backoff = 1
                            self.accept(msg)
            except Exception as exc:
                logging.warning('OKX %s disconnected (%s)', self.url, type(exc).__name__)
                with self.lock:
                    self.data.clear()
                self.stop.wait(backoff)
                backoff = min(20, backoff*2)
            finally:
                if ws:
                    ws.close(timeout=1)


business = Stream('business')
public = Stream('public')

