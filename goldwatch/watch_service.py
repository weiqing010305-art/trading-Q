"""Server-side close-cross alerts, independent from browser tabs."""
import base64
from contextlib import closing, contextmanager
from datetime import datetime
import hashlib
import hmac
import json
import math
import re
import sqlite3
import threading
import time

import requests

from feeds import PERIOD
from market_hub import UNIVERSE
from markets import CN
from model_api import crypt
from stock_quotes import stock_code


def deliver(config, text):
    hook, secret = config
    body = {'msg_type':'text', 'content':{'text':text}}
    if secret:
        stamp = str(int(time.time()))
        sign = hmac.new((stamp+'\n'+secret).encode(), b'', hashlib.sha256).digest()
        body.update(timestamp=stamp, sign=base64.b64encode(sign).decode())
    r = requests.post(hook, json=body, timeout=(3,5), allow_redirects=False)
    if r.status_code != 200:
        return False
    result = r.json()
    return result.get('code',result.get('StatusCode')) == 0


def rule_key(data):
    feed, symbol, tf, direction = [data.get(k) for k in ('source','symbol','tf','direction')]
    if not all(isinstance(v,str) for v in (feed,symbol,tf,direction)):
        raise ValueError('请填写完整预警条件')
    if feed not in UNIVERSE or tf not in PERIOD or direction not in ('up','down'):
        raise ValueError('不支持的市场或周期')
    if tf=='H4' and feed not in ('okx','swap','mt5'):
        raise ValueError('该市场不提供 H4')
    if feed in ('cn','hk','us'):
        stock_code(feed,symbol)
    else:
        pattern={'mt5':'XAUUSD','sina':r'[A-Z]{1,3}\d{1,4}','yahoo':r'[A-Z0-9]+=F',
                 'okx':'[A-Z0-9]+-[A-Z0-9]+','swap':'[A-Z0-9]+-(USDT|USDC|USD)-SWAP'}[feed]
        if len(symbol)>32 or not re.fullmatch(pattern, symbol):
            raise ValueError('请核对预警标的')
    price = data.get('price')
    if type(price) not in (float,int) or not 0<price<1e13 or not math.isfinite(price):
        raise ValueError('请填写有效价格')
    return feed,symbol,tf,direction,price


class Watch:
    def __init__(self, hub):
        self.hub=hub
        self.event=threading.Event()
        self.stop=threading.Event()
        self.last_run=None

    @contextmanager
    def db(self):
        with closing(sqlite3.connect(self.hub.path,timeout=5)) as db, db:
            db.row_factory=sqlite3.Row
            yield db

    def setup(self):
        self.hub.setup()
        with self.db() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS channel (id INTEGER PRIMARY KEY, config BLOB);
                CREATE TABLE IF NOT EXISTS watches (
                    id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT, symbol TEXT, tf TEXT, direction TEXT,
                    price REAL, feishu INTEGER, enabled INTEGER DEFAULT 1, stamp INTEGER, last REAL,
                    state TEXT DEFAULT '等待首根基准', UNIQUE(source,symbol,tf,direction,price));
                CREATE TABLE IF NOT EXISTS events (
                    id INTEGER PRIMARY KEY, rule INTEGER, stamp INTEGER, created INTEGER, message TEXT, delivery TEXT,
                    UNIQUE(rule,stamp));
                UPDATE events SET delivery='发送状态未知' WHERE delivery='待发送';
            """)

    def summary(self):
        with self.db() as db:
            return dict(configured=bool(db.execute('SELECT 1 FROM channel').fetchone()),lastRun=self.last_run,
                        rules=[dict(r) for r in db.execute('SELECT * FROM watches ORDER BY id DESC')],
                        events=[dict(r) for r in db.execute('SELECT * FROM events ORDER BY id DESC LIMIT 80')])

    def change(self, body):
        action=body.get('action')
        with self.db() as db:
            if action=='configure':
                hook,secret=body.get('hook',''),body.get('secret','')
                if not isinstance(hook,str) or not re.fullmatch(r'https://open\.feishu\.cn/open-apis/bot/v2/hook/[a-zA-Z0-9_-]{10,100}',hook):
                    raise ValueError('请填写飞书群自定义机器人的完整 HTTPS Webhook')
                if not isinstance(secret,str) or len(secret)>256:
                    raise ValueError('签名密钥格式错误')
                protected=crypt(json.dumps([hook,secret]).encode(), True)
                db.execute('INSERT OR REPLACE INTO channel VALUES(1,?)',(protected,))
                db.execute('UPDATE watches SET feishu=0')
            elif action=='disconnect':
                db.execute('DELETE FROM channel')
                db.execute('UPDATE watches SET feishu=0')
            elif action=='add':
                values=rule_key(body)
                push=body.get('feishu') is True
                if push and not db.execute('SELECT 1 FROM channel').fetchone():
                    raise ValueError('请先配置飞书机器人')
                if db.execute('SELECT count(*) FROM watches').fetchone()[0]>=48:
                    raise ValueError('最多保留 48 条规则')
                try:
                    db.execute('INSERT INTO watches(source,symbol,tf,direction,price,feishu) VALUES(?,?,?,?,?,?)',(*values,push))
                except sqlite3.IntegrityError:
                    raise ValueError('已添加相同条件') from None
            elif action in ('remove','toggle','push') and type(body.get('id')) is int:
                if action=='push' and not db.execute('SELECT 1 FROM channel').fetchone():
                    raise ValueError('请先配置飞书机器人')
                db.execute({'remove':'DELETE FROM watches WHERE id=?',
                            'toggle':"UPDATE watches SET enabled=1-enabled, stamp=NULL,last=NULL,state='等待首根基准' WHERE id=?",
                            'push':'UPDATE watches SET feishu=1-feishu WHERE id=?'}[action], (body['id'],))
            else:
                raise ValueError('未知设置')
        self.event.set()
        return self.summary()

    def check(self, rule, data):
        if data.get('stale'):
            return
        rows=data['rows']
        pending=None
        with self.db() as db:
            db.execute('BEGIN IMMEDIATE')
            r=db.execute('SELECT * FROM watches WHERE id=? AND enabled=1',(rule['id'],)).fetchone()
            if not r:
                return
            latest,price=rows[-1][0],rows[-1][4]
            # First valid reading is a baseline. Never replay historical alerts on creation.
            if r['stamp'] is not None and latest<=r['stamp']:
                db.execute("UPDATE watches SET state='监控中' WHERE id=?", (r['id'],))
                return
            if r['stamp'] is not None and any(row[0]==r['stamp'] for row in rows):
                prev=r['last']
                for bar in rows:
                    if bar[0]<=r['stamp']:
                        continue
                    value=bar[4]
                    hit=(prev<r['price']<=value if r['direction']=='up' else prev>r['price']>=value)
                    prev=value
                    if not hit:
                        continue
                    label='上穿' if r['direction']=='up' else '下穿'
                    stamp=datetime.fromtimestamp(bar[0],CN).strftime('%Y-%m-%d %H:%M')
                    msg=(f"金衡预警 · {r['symbol']} · {r['tf']}\n{stamp} 开盘的 K 线收盘价 {value} "
                         f"{label} {r['price']}\n北京时间 · {data['provider']} · 仅供观察")
                    # Persist recovered crossings but never broadcast a long-expired bar.
                    push=bool(r['feishu'] and bar[0]==latest and
                              time.time()-latest <= PERIOD[r['tf']]+1800)
                    cur=db.execute('INSERT OR IGNORE INTO events(rule,stamp,created,message,delivery) VALUES(?,?,?,?,?)',
                                   (r['id'],bar[0],int(time.time()),msg,'待发送' if push else '本地'))
                    if cur.rowcount and push:
                        pending=cur.lastrowid,msg
            db.execute("UPDATE watches SET stamp=?,last=?,state='监控中' WHERE id=?",(latest,price,r['id']))
        if pending:
            event_id,msg=pending
            with self.db() as db:
                cfg=db.execute('SELECT config FROM channel,watches WHERE watches.id=? AND enabled=1 AND feishu=1',(r['id'],)).fetchone()
            try:
                sent=cfg and deliver(json.loads(crypt(cfg[0],False)),msg)
            except Exception:
                sent=False
            with self.db() as db:
                db.execute('UPDATE events SET delivery=? WHERE id=?',('已推送' if sent else '发送失败',event_id))

    def run(self):
        while not self.stop.is_set():
            self.event.clear()
            try:
                rules=self.summary()['rules']
                for r in rules:
                    if self.stop.is_set():
                        return
                    if not r['enabled']:
                        continue
                    try:
                        data=self.hub.read(r['source'],r['symbol'],r['tf'],fresh=True)
                        self.check(r,data)
                    except Exception:
                        with self.db() as db:
                            db.execute("UPDATE watches SET state='数据不可用' WHERE id=?", (r['id'],))
                self.last_run=int(time.time())
            except sqlite3.Error:
                pass
            self.event.wait(30)

