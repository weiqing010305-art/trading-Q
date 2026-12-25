"""Launch the user's DSH Web with the Goldwatch read-only MCP overlay."""
from collections import OrderedDict
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import threading
import time

from feeds import ROOT

PORT = 3081
URL = f'http://127.0.0.1:{PORT}'
READY = ROOT / 'local' / 'dsh-bridge.ready'
_lock = threading.Lock()
_reports = OrderedDict()
_process = None


def command():
    cli = Path.home() / 'deepseek-harness/apps/cli/lib/bin.js'
    node = shutil.which('node')
    if cli.is_file() and node:
        args = [node, str(cli)]
    else:
        dsh = shutil.which('dsh')
        if not dsh:
            raise ValueError('未找到 DSH，请检查 DeepSeek Harness 与 Node.js 安装。')
        args = [dsh]
    return args + ['web','--patch',str(ROOT/'analysis.cordis.yml'),
                   '--host','127.0.0.1','--port',str(PORT),'--no-open']


def listening():
    try:
        with socket.create_connection(('127.0.0.1', PORT),timeout=.3):
            return True
    except OSError:
        return False


def connected():
    try:
        return time.time()-READY.stat().st_mtime < 9 and listening()
    except OSError:
        return False


def start():
    global _process
    with _lock:
        if connected():
            return
        if _process is None or _process.poll() is not None:
            if listening():
                raise ValueError('3081 端口已占用，尚未确认金衡插件连接。')
            READY.parent.mkdir(exist_ok=True)
            with (READY.parent/'dsh.log').open('ab') as log:
                _process = subprocess.Popen(command(), cwd=ROOT.parent, stdin=subprocess.DEVNULL,
                    stdout=log, stderr=subprocess.STDOUT, creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    for _ in range(100):
        if connected():
            return
        if _process.poll() is not None:
            raise ValueError('DSH 启动失败，请查看 goldwatch/local/dsh.log。')
        time.sleep(.2)
    raise ValueError('DSH 正在启动或插件未就绪，请稍后重试。')


def describe(result, offset, live, evidence):
    selected = result['selected']
    report = dict(source=result['source'], symbol=result.get('symbol','XAUUSD'),
                  feed=result.get('feed',result['source']),exchange=result.get('exchange',''),
                  tf=selected['summary']['tf'],stamp=result['stamp']-offset,created=int(time.time()),
                  pa=selected['summary'], frames=result['frames'],ohlc=selected['ohlc'],
                  offset=offset,live=live, basis='stamp 为所选 K 线 UTC 起点秒，PA 原始时间需减 offset。ohlc 为截至该点最近 40 根已收盘开高低收。报价单独取样，不是收盘信号。')
    report.update(evidence)
    return report


def pin(result, offset, live, evidence=None):
    key = secrets.token_hex(8)
    report = describe(result,offset,live,evidence or {})
    with _lock:
        _reports[key] = report
        while len(_reports)>16:
            _reports.popitem(last=False)
    return key


def chart(key, gold):
    with _lock:
        report = _reports.get(key)
    if not report or time.time()-report['created'] > 1800:
        raise ValueError('图表已过期，请重新连接。')
    data = dict(report, quote=None)
    if not report['live']:
        return data
    if report['source']=='mt5':
        tick = gold.ticks
        if tick and tick['confirmed'] and time.time()-tick['received']<25:
            data['quote'] = dict(price=tick['bid'],received=tick['received'],provider='MT5')
    elif report['source']=='market':
        from live_market import latest
        try:
            info = latest(report['feed'],report['symbol'],report['tf'],gold=gold,
                          exchange=report['exchange'],stream=True)
            price = info.get('quote') or (info['forming'] or [None]*5)[4]
            if price:
                stamp = info.get('quoteStamp') or info['stamp']
                data['quote'] = dict(price=price,stamp=stamp,received=info['now'],
                    provider=info.get('quoteProvider',info['provider']),stream=info['stream'],
                    status='时间未核实' if not stamp else '延迟' if time.time()-stamp>60 else '最新报价')
        except (OSError,ValueError,KeyError,IndexError,TypeError,RuntimeError):
            pass
    return data
