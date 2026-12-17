"""Goldwatch: loopback-only dashboard."""
import logging
import os
import json
import urllib.request
import sys
import time
import threading
import webbrowser
from contextlib import asynccontextmanager
from functools import lru_cache

import pyarrow.parquet as pq
import uvicorn
from fastapi import FastAPI, HTTPException, Query, Body, Request
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse
import model_api
from feeds import ROOT, Gold, TFS, micro, setup, footprint_history

mt = Gold()
PORT = 8876
URL = f'http://127.0.0.1:{PORT}'
STOP = ROOT / 'local' / 'stop.request'


@asynccontextmanager
async def lifespan(app):
    setup()
    threading.Thread(target=mt.run, daemon=True).start()
    if '--open' in sys.argv:
        threading.Timer(1, lambda: webbrowser.open(URL)).start()
    yield


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=['127.0.0.1', 'localhost'])


@lru_cache(maxsize=len(TFS))
def history(tf):
    path = ROOT.parent / 'data' / 'mt5' / 'gold_20y' / f'XAUUSD_{tf}.parquet'
    columns = ['time','open','high','low','close','tick_volume']
    if 'real_volume' in pq.read_schema(path).names:
        columns.append('real_volume')
    return pq.read_table(path, columns=columns)


@app.get('/api/bars')
def bars(tf:str='M15', until:int=0, size:int=Query(650,ge=1,le=2000)):
    import numpy as np
    if tf not in TFS:
        raise HTTPException(400)
    try:
        d = history(tf)
    except FileNotFoundError:
        return dict(rows=[], first=None, last=None, total=0)
    ts = d['time'].to_numpy()
    end = int(np.searchsorted(ts, until, 'right')) if until else len(ts)
    start = max(end-size,0)
    return dict(rows=list(zip(*(col.to_pylist() for col in d.slice(start, end-start).columns))),
                first=int(ts[0]), last=int(ts[-1]), total=len(ts))


@app.get('/api/market')
def market(source: str, symbol: str, tf: str, exchange: str = ''):
    from markets import market_data
    try:
        return market_data(source,symbol.strip().upper(),tf,exchange.upper(),mt)
    except ValueError as exc:
        raise HTTPException(400,str(exc)[:90]) from None
    except Exception:
        logging.exception('Market snapshot unavailable')
        raise HTTPException(502,'行情源暂不可用，请核对品种、网络及授权') from None


@app.get('/api/older')
def older(tf: str, before: int = Query(gt=0, lt=10**10)):
    """Page backwards from an exclusive broker timestamp, without a second terminal."""
    from datetime import datetime, timezone
    from feeds import rates_rows, PERIOD
    archived = bars(tf, before-1, 1500)
    if mt.symbol == 'XAUUSD' and archived['last'] and before <= archived['last']+PERIOD[tf]:
        return archived
    if mt.bars.get(tf):
        import MetaTrader5 as terminal
        stop = datetime.fromtimestamp(before-1, timezone.utc)
        rates = terminal.copy_rates_from(mt.symbol, getattr(terminal,'TIMEFRAME_'+tf), stop, 1500)
        if rates is not None and len(rates):
            return dict(rows=[r for r in rates_rows(rates) if r[0]<before])
    if mt.symbol == 'XAUUSD' and archived['last'] and before-archived['last'] <= 4*86400:
        return archived
    raise HTTPException(503, 'MT5 history unavailable')


@app.get('/api/state')
def state(tf:str='M15'):
    if tf not in TFS:
        raise HTTPException(400)
    now=time.time()
    tick=mt.ticks
    live=bool(tick and tick['confirmed'] and now-tick['received']<25 and tf in mt.bars)
    return dict(now=now, gold=dict(symbol=mt.symbol, msg=mt.message,
              book=mt.book if live and now-mt.book_at<5 else [], at=mt.book_at, recordError=mt.record_error,
              tick=tick, live=live, rows=mt.bars.get(tf,[])[-600:], daily=mt.bars.get('D1',[])[-2:]))


@app.get('/api/micro')
def quotes(after:int=0, end:int=0, window:int=3600):
    return micro(min(int(time.time()),end or int(time.time())), after,
                 14400 if window == 14400 else 3600)


@app.get('/api/tick-history')
def tick_history(start: int, end: int):
    if start <= 0 or end <= start or end-start > 200*3600:
        raise HTTPException(400, 'Invalid history range')
    return mt.history.request(start, end)


@app.get('/api/footprint')
def footprint(stop: int, period: int, count: int, depth: bool = False):
    if period not in (1, 3, 5, 10, 30, 60, 180, 300, 900, 1800, 3600) or not 1 <= count <= 200:
        raise HTTPException(400, 'Invalid footprint range')
    stop = min(stop, int(time.time())) // period * period
    if stop <= 0:
        raise HTTPException(400, 'Invalid footprint time')
    return footprint_history(stop, period, count, depth)


@app.get('/api/health')
def health():
    return dict(app='goldwatch', pid=os.getpid())


@app.exception_handler(model_api.ModelError)
async def model_failure(request, exc):
    return JSONResponse({'detail':str(exc)},status_code=400)


def local_ui(request):
    if (request.headers.get('origin') not in (URL,f'http://localhost:{PORT}') or
            request.headers.get('x-goldwatch') != 'pa' or
            request.headers.get('content-type','').split(';')[0]!='application/json'):
        raise HTTPException(403)


@app.get('/api/ai')
def model_status():
    from pa_llm import analysis
    return JSONResponse(dict(config=model_api.settings(),job=analysis.status()),
                        headers={'Cache-Control':'no-store'})


@app.post('/api/ai/config')
async def model_config(request: Request):
    local_ui(request)
    try:
        data = await request.json()
        return model_api.configure(data.get('model',''),data.get('key',''),data.get('clear') is True,
                                   data.get('provider','deepseek'),data.get('base',''))
    except (ValueError,AttributeError,TypeError):
        raise HTTPException(400,'配置格式有误') from None
    except OSError:
        raise HTTPException(500,'本机凭据保存失败') from None


@app.post('/api/ai/check')
def model_check(request: Request,payload: dict = Body(...)):
    local_ui(request)
    return model_api.check(payload.get('provider','deepseek'),payload.get('base',''),payload.get('key',''))


@app.post('/api/ai/run')
def model_start(request: Request, payload: dict = Body(...)):
    local_ui(request)
    from pa_llm import analysis
    if payload.get('action')=='follow':
        question=payload.get('question','')
        if not isinstance(question,str) or not 0<len(question.strip())<=600:
            raise HTTPException(400,'追问需为 1 至 600 字。')
        return analysis.start(None,0,'',False,'',question.strip(),payload.get('run'))
    if payload.get('action')!='analyze' or not payload.get('base'):
        raise HTTPException(400,'请选择模型。')
    tf,ts,source=payload.get('tf'),payload.get('stamp'),payload.get('source')
    offset=payload.get('offset',0)
    if type(ts)!=int or type(offset)!=int or abs(offset)>50400 or not isinstance(tf,str):
        raise HTTPException(400,'快照时间无效。')
    result=pa(tf,ts,source)
    if not result['selected'] or result['selected']['summary']['close']!=payload.get('close'):
        raise HTTPException(409,'快照已变化，请重新选择。')
    return analysis.start(result,offset if source=='mt5' else 0,payload.get('provider'),
                          payload.get('full') is True,payload.get('model'),base=payload['base'])


@app.get('/api/pa')
def pa(tf: str, stamp: int, source: str):
    if tf not in TFS or source not in ('mt5','archive') or not 0 < stamp < 10**10:
        raise HTTPException(400)
    from pa_bridge import report
    return report(tf, stamp, source, mt.bars.copy() if source == 'mt5' else {}, bars)


@lru_cache(maxsize=1)
def public_data():
    from macro import PublicData
    return PublicData()


@app.get('/api/brief')
def brief():
    from macro import MODEL
    now = time.time()
    tick, frames = mt.ticks, mt.bars.copy()
    live = bool(tick and tick['confirmed'] and now-tick['received']<25 and frames)
    rows = {tf:frames.get(tf,[])[-201:-1] if live else bars(tf,0,200)['rows'] for tf in TFS}
    return dict(live=live, frames=rows, sources=public_data().snapshot(), model=bool(MODEL), now=now)


@app.post('/api/explain')
def explain(request: Request, summary: str = Body(...,embed=True,max_length=1500)):
    if request.headers.get('origin') not in (URL,f'http://localhost:{PORT}'):
        raise HTTPException(403)
    from macro import explain as local_explain
    return dict(text=local_explain(summary))


def running():
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(URL+'/api/health',timeout=2) as r:
            return json.load(r).get('app') == 'goldwatch'
    except (OSError, ValueError):
        return False


def watch_stop(server):
    while not server.should_exit:
        if STOP.exists():
            server.should_exit = True
            return
        time.sleep(0.5)


class DashboardFiles(StaticFiles):
    """Revalidate the local UI on navigation, including cached 304 responses."""
    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        if path in ('', '.') or path.endswith(('.html', '.css', '.js')):
            response.headers['Cache-Control'] = 'no-cache'
        return response


app.mount('/', DashboardFiles(directory=ROOT/'static', html=True),name='pages')
if __name__ == '__main__':
    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(message)s')
    if '--stop' in sys.argv:
        if running():
            STOP.touch()
    elif running():
        if '--open' in sys.argv:
            webbrowser.open(URL)
    else:
        STOP.unlink(missing_ok=True)
        server = uvicorn.Server(uvicorn.Config(app, host='127.0.0.1',port=PORT,access_log=False))
        threading.Thread(target=watch_stop, args=(server,),daemon=True).start()
        server.run()
