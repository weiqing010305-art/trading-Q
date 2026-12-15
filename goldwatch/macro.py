"""Goldwatch V4: public context, separate from MT5 prices and factor inputs."""
import csv
import io
import json
import math
import os
import re
import threading
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from pathlib import Path
from xml.etree import ElementTree as ET
from zoneinfo import ZoneInfo

import requests
from bs4 import BeautifulSoup

EAST = ZoneInfo('America/New_York')
CACHE = Path(__file__).parent / 'local' / 'brief'
TREASURY = 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml'
CFTC = 'https://www.cftc.gov/files/dea/history/fut_disagg_txt_{}.zip'
FED = 'https://www.federalreserve.gov/json/calendar.json'
NY = 'https://www.newyorkfed.org/research/calendars/i-{}.html'
BEA = 'https://www.bea.gov/news/schedule'
MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split()


def fetch(url):
    r = requests.get(url, timeout=(4, 10))
    r.raise_for_status()
    return r.content


def treasury(raw, real):
    field = 'TC_10YEAR' if real else 'BC_10YEAR'
    rows = {}
    for node in ET.fromstring(raw).iterfind('.//{*}properties'):
        d = node.findtext('{*}NEW_DATE')
        y = node.findtext('{*}' + field)
        if d and y and math.isfinite(float(y)):
            rows[date.fromisoformat(d[:10]).isoformat()] = float(y)
    return sorted(rows.items())


def positions(raw):
    rows = {}
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        member = next(i for i in archive.infolist() if i.filename.lower().endswith('.txt'))
        if member.file_size > 64*1024*1024:
            raise ValueError('archive size')
        with archive.open(member) as f:
            reader = csv.reader(io.TextIOWrapper(f, encoding='latin1'))
            names = [s.strip() for s in next(reader)]
            code, day, longs, shorts, oi = [names.index(k) for k in (
                'CFTC_Contract_Market_Code', 'Report_Date_as_YYYY-MM-DD',
                'M_Money_Positions_Long_All', 'M_Money_Positions_Short_All', 'Open_Interest_All')]
            for r in reader:
                if r and r[code].strip() == '088691' and r[0].startswith('GOLD -'):
                    a, b, total = int(r[longs]), int(r[shorts]), int(r[oi])
                    rows[date.fromisoformat(r[day].strip()).isoformat()] = [a-b, a, b, total]
    return [[d, *rows[d]] for d in sorted(rows)]


def series(kind, today):
    result = []
    limit = 26 if kind == 'cot' else 60
    for year in (today.year, today.year-1):
        try:
            if kind == 'cot':
                batch = positions(fetch(CFTC.format(year)))
            else:
                real = kind == 'real'
                key = 'daily_treasury_' + ('real_' if real else '') + 'yield_curve'
                url = f'{TREASURY}?data={key}&field_tdr_date_value={year}'
                batch = treasury(fetch(url), real)
        except Exception:
            if not result and (year != today.year or today.month != 1):
                raise
            continue
        result = [r for r in batch if r[0] <= today.isoformat()] + result
        if len(result) >= limit:
            break
    return result[-limit:]


def event(day, hour, label):
    t = datetime.combine(day, datetime.strptime(hour, '%H:%M').time(), tzinfo=EAST)
    return [int(t.timestamp()), label]


def ny_month(raw, month):
    soup = BeautifulSoup(raw, 'html.parser')
    expected = month.strftime('%B %Y').lower()
    if not any(h.get_text(strip=True).lower() == expected for h in soup.select('.ts-data-table-head')):
        raise ValueError('month mismatch')
    labels = {'Employment Situation':'非农就业报告', 'Consumer Price Index':'消费者物价指数 CPI',
              'Producer Price Index':'生产者物价指数 PPI', 'Advance Retail Sales':'零售销售',
              'Initial Claims':'初请失业金人数', 'Job Openings':'职位空缺 JOLTS',
              'Michigan Consumer Survey':'密歇根消费者调查'}
    events = []
    for cell in soup.select('.ts-accordion-content'):
        match = re.match(r'^(\d{1,2})\b', cell.parent.get_text(' ', strip=True))
        if not match:
            continue
        day = month.replace(day=int(match[1]))
        for link in cell.select('a'):
            text = link.get_text(' ', strip=True)
            label = next((v for k,v in labels.items() if text.startswith(k)), None)
            if not label:
                continue
            for sibling in link.next_siblings:
                if getattr(sibling, 'name', '') == 'a':
                    break
                clock = re.search(r'\((\d\d?:\d\d)\)', str(sibling))
                if clock:
                    events.append(event(day, clock[1], label))
                    break
    return events


def ny_calendar(today):
    month = today.replace(day=1)
    events = []
    for m in [month, (month+timedelta(days=32)).replace(day=1)]:
        try:
            key = MONTHS[m.month-1]+str(m.year)[-2:]
            events.extend(ny_month(fetch(NY.format(key)), m))
        except Exception:
            if m == month:
                raise
    return events


def fed_calendar(raw):
    labels = {'FOMC Meeting':'美联储利率决议', 'FOMC Minutes':'美联储会议纪要',
              'FOMC Press Conference':'美联储新闻发布会'}
    events = []
    for r in json.loads(raw)['events']:
        label = labels.get(r.get('title'))
        if not label or not r.get('time') or not re.fullmatch(r'\d{4}-\d{2}',r.get('month','')):
            continue
        clock = r['time'].replace('.', '').upper().strip()
        if not re.fullmatch(r'\d{1,2}:\d\d [AP]M', clock):
            continue
        try:
            day = date.fromisoformat(r['month']+'-'+r['days'].split('-')[-1].strip().zfill(2))
        except ValueError:
            continue
        events.append(event(day, datetime.strptime(clock,'%I:%M %p').strftime('%H:%M'),label))
    return sorted(events)[-40:]


def bea_calendar(raw):
    soup = BeautifulSoup(raw,'html.parser')
    events = []
    for tr in soup.select('tr.scheduled-releases-type-press'):
        title = tr.select_one('.release-title').get_text(strip=True)
        label = '个人收入与支出 · PCE' if title.startswith('Personal Income and Outlays') else (
            '美国国内生产总值 GDP' if title.startswith('GDP') else None)
        if not label:
            continue
        year = re.search(r'Year (\d{4})', tr.find_parent('table').get_text(' ', strip=True))
        if year:
            raw_time = tr.select_one('.scheduled-date').get_text(' ',strip=True)
            ts = datetime.strptime(year[1]+' '+raw_time,'%Y %B %d %I:%M %p')
            events.append(event(ts.date(), ts.strftime('%H:%M'), label))
    return events


def releases(today):
    rows = bea_calendar(fetch(BEA))
    if today.month >= 11:
        try:
            rows.extend(bea_calendar(fetch(BEA+'/next-year')))
        except Exception:
            if not rows:
                raise
    return rows


SOURCES = {
    'ny': ny_calendar, 'fed': lambda d: fed_calendar(fetch(FED)), 'bea': releases,
    'nominal': lambda d: series('nominal', d), 'real': lambda d: series('real', d),
    'cot': lambda d: series('cot', d)
}


class PublicData:
    """One worker per pending source, atomic cache writes and bounded retries."""
    def __init__(self, root=CACHE):
        self.root = root
        self.lock = threading.Lock()
        self.pool = ThreadPoolExecutor(4, thread_name_prefix='brief')
        self.items = {}
        for key in SOURCES:
            try:
                item = json.loads((root/(key+'.json')).read_text(encoding='utf8'))
                if isinstance(item.get('rows'),list) and isinstance(item.get('at'),int):
                    self.items[key] = item
            except (OSError, ValueError, AttributeError):
                pass

    def update(self, key):
        try:
            today = datetime.now(EAST).date()
            rows = SOURCES[key](today)
            if not rows:
                raise ValueError('no verified rows')
            item = dict(at=int(time.time()), rows=sorted(rows))
            self.root.mkdir(parents=True, exist_ok=True)
            temp = self.root / (key+'.tmp')
            temp.write_text(json.dumps(item, ensure_ascii=False, allow_nan=False),encoding='utf8')
            temp.replace(self.root / (key+'.json'))
        except Exception as e:
            item = {**self.items[key], 'error':type(e).__name__, 'failed':int(time.time()), 'busy':False}
        with self.lock:
            self.items[key] = item

    def snapshot(self):
        with self.lock:
            for key in SOURCES:
                item = self.items.setdefault(key, dict(at=0,rows=[]))
                if not item.get('busy') and time.time()-max(item['at']+14400,item.get('failed',0)+900)>0:
                    item['busy'] = True
                    self.pool.submit(self.update, key)
            return {k:v.copy() for k,v in self.items.items()}


MODEL = os.getenv('GOLDWATCH_LOCAL_MODEL','').strip()
MODEL_LOCK = threading.Lock()


def explain(summary):
    """Only an explicitly configured, already installed local model can be used."""
    if not MODEL or 'cloud' in MODEL.lower() or not MODEL_LOCK.acquire(blocking=False):
        return None
    try:
        with requests.Session() as session:
            session.trust_env = False
            def call(path, body, timeout):
                r = session.post('http://127.0.0.1:11434/api/'+path, json=body,
                                 timeout=timeout, allow_redirects=False)
                if r.status_code != 200:
                    raise ValueError('local inference unavailable')
                return r.json()
            info = call('show',dict(model=MODEL),4)
            if info.get('remote_host') or info.get('remote_model') or not info.get('model_info'):
                return None
            result = call('generate',dict(model=MODEL,stream=False,prompt=summary,
                system='只用输入事实写一段120字以内中文黄金盯盘摘要。区分已收盘数据和排期。禁止预测、买卖建议或编造数据。',
                options=dict(temperature=0,num_predict=240)),60)
            return result['response'].strip()[:600]
    except (KeyError,ValueError,requests.RequestException):
        return None
    finally:
        MODEL_LOCK.release()
