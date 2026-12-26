"""Read-only DSH stdio bridge. Live tools require the explicit analysis overlay."""
from http.client import HTTPConnection, HTTPException
import json
import os
import sys
import re
import threading
from urllib.parse import urlencode
import time
from pathlib import Path

ANALYSIS = __name__ == "__main__" and sys.argv[1:] == ["--analysis"]

TOOL = {
    "name": "market_overview",
    "description": "金衡代表标的的本地收盘快照。仅限样本，非实时报价，缓存或缺失项不得用于排名。",
    "inputSchema": {
        "type": "object", "additionalProperties": False,
        "properties": {"timeframe": {"type": "string", "enum": ["D1", "M15"]}},
    },
    "annotations": {"readOnlyHint": True},
}


CHART = dict(name='market_chart', description='读取金衡用户选定的图表、40 根已收盘 OHLC、足迹、PA、ICT 结构和独立报价。需用户提供图表编号。不可交易。',
             annotations=dict(readOnlyHint=True),inputSchema=dict(type='object',additionalProperties=False,
             properties=dict(id=dict(type='string',pattern='^[a-f0-9]{16}$')),required=['id']))
FEEDS = ('mt5','okx','swap','cn','hk','us','sina','yahoo','tv')
FRAMES = ('M1','M5','M15','H1','H4','D1')
DIRECT = dict(name='market_analysis',
    description='直接读取足迹、盘口、PA 价格行为和 ICT 主结构，无须打开图表或提供编号。默认 MT5 XAUUSD M15。OKX 现货用 okx 和 BTC-USDT。确认截止时间，stale 仅作历史参考，报价次数不是成交量。',
    annotations=dict(readOnlyHint=True),
    inputSchema=dict(type='object',additionalProperties=False,properties=dict(
        feed=dict(type='string',enum=list(FEEDS)),symbol=dict(type='string',maxLength=32),
        tf=dict(type='string',enum=list(FRAMES)),exchange=dict(type='string',maxLength=24))))
LIVE = dict(TOOL,description='金衡实时市场总览。仅为代表标的，收盘、延迟及缓存不可当作实时行情。')


def request_json(path):
    client = HTTPConnection('127.0.0.1', int(os.environ.get('GOLDWATCH_PORT', '8876')), timeout=16)
    try:
        client.request('GET',path)
        response = client.getresponse()
        if response.status!=200:
            raise ValueError()
        return json.loads(response.read(256*1024))
    finally:
        client.close()


def signal_ready():
    marker = Path(__file__).parent/'local'/'dsh-bridge.ready'
    marker.parent.mkdir(exist_ok=True)
    marker.write_text('market_analysis',encoding='ascii')
    while True:
        marker.touch()
        time.sleep(3)


def snapshot(tf):
    if tf not in ("D1", "M15"):
        raise ValueError()
    if ANALYSIS:
        for attempt in range(5):
            data = request_json('/api/overview?refresh=true&tf='+tf)
            if sum(bool(i.get('quoteAt')) for i in data['items']) >= 8 or attempt==4:
                break
            time.sleep(1)
        keys = ('source','symbol','name','provider','price','change','stamp','fetched','stale','status','quoteAt')
        return dict(timeframe=tf,now=data['now'],
                    basis='change 为相对上根收盘的百分比。时间为 Unix 秒。无 status 表示收盘或缺失。轮询和推送的 quoteAt 可能是接收时间。缺失、缓存、延迟不参与实时排名。',
                    items=[{k:i.get(k) for k in keys} for i in data['items']])
    data = request_json('/api/overview?refresh=false&tf='+tf)
    fields = ("source", "symbol", "name", "provider", "price", "change", "stamp", "fetched", "stale")
    return dict(timeframe=tf, now=data["now"],
                basis="代表标的，涨跌幅为相邻收盘价变化百分比，stamp 为 K 线起点的 Unix 秒。"
                      "缺失或 stale 的条目不可当作当前数据。请先打开相应周期的市场总览更新缓存。",
                items=[{key: row.get(key) for key in fields} for row in data["items"]])


def respond(request):
    if not isinstance(request, dict):
        return {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid request"}}
    if "id" not in request:
        return
    reply = {"jsonrpc": "2.0", "id": request["id"]}
    method, params = request.get("method"), request.get("params", {})
    if not isinstance(params, dict):
        reply["error"] = {"code": -32602, "message": "Invalid params"}
    elif method == "initialize":
        reply["result"] = dict(protocolVersion="2025-11-25", capabilities={"tools": {}},
                               serverInfo={"name": "goldwatch", "version": "1.0.0"})
    elif method == "ping":
        reply["result"] = {}
    elif method == "tools/list":
        reply["result"] = {"tools": [LIVE,CHART,DIRECT] if ANALYSIS else [TOOL]}
    elif method == "tools/call":
        args = params.get("arguments", {})
        if ANALYSIS and params.get('name')=='market_analysis':
            if not isinstance(args,dict) or not all(isinstance(v,str) for v in args.values()):
                reply['error'] = dict(code=-32602,message='Invalid arguments')
                return reply
            query = dict(feed='mt5',symbol='XAUUSD',tf='M15',exchange='')
            if set(args)-query.keys():
                reply['error'] = dict(code=-32602,message='Unknown field')
                return reply
            query.update(args)
            if (query['feed'] not in FEEDS or query['tf'] not in FRAMES
                    or not re.fullmatch('[A-Z0-9][A-Z0-9._=!-]{0,31}',query['symbol'])
                    or not re.fullmatch('[A-Z0-9_]{0,24}',query['exchange'])):
                reply['error'] = dict(code=-32602,message='Invalid market or timeframe')
                return reply
            try:
                content = json.dumps(request_json('/api/ai/context?'+urlencode(query)),ensure_ascii=False,allow_nan=False)
                error = False
            except (OSError, HTTPException, ValueError):
                error,content = True,'后台读取失败。请核对金衡本地服务、市场、代码与周期，不要猜测数据。'
            reply['result'] = dict(content=[dict(type='text',text=content)],isError=error)
        elif ANALYSIS and params.get('name')=='market_chart':
            if not isinstance(args,dict) or set(args)!={'id'} or not isinstance(args['id'],str) or not re.fullmatch('[a-f0-9]{16}',args['id']):
                reply['error'] = dict(code=-32602,message='Invalid chart id')
                return reply
            try:
                content = json.dumps(request_json('/api/ai/dsh/chart/'+args['id']),ensure_ascii=False,allow_nan=False)
                error = False
            except (OSError, HTTPException, ValueError):
                error,content = True,'图表已过期或金衡未运行。请在金衡 AI 分析中重新连接。'
            reply['result'] = dict(content=[dict(type='text',text=content)],isError=error)
        elif (params.get("name") != TOOL["name"] or not isinstance(args, dict) or
                set(args) - {"timeframe"} or args.get("timeframe", "D1") not in ("M15", "D1")):
            reply["error"] = {"code": -32602, "message": "Invalid market tool or arguments"}
        else:
            try:
                content = json.dumps(snapshot(args.get("timeframe", "D1")), ensure_ascii=False, allow_nan=False)
                error = False
            except (OSError, HTTPException, ValueError, KeyError, TypeError, AttributeError):
                error, content = True, "金衡本地服务不可用或返回无效数据"
            reply["result"] = {"content": [{"type": "text", "text": content}], "isError": error}
    else:
        reply["error"] = {"code": -32601, "message": "Method not found"}
    return reply


if __name__ == "__main__":
    ready = False
    for line in sys.stdin.buffer:
        try:
            request = json.loads(line)
            result = respond(request)
            if ANALYSIS and not ready and isinstance(request,dict) and request.get('method')=='tools/list':
                threading.Thread(target=signal_ready,daemon=True).start()
                ready = True
        except ValueError:
            result = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}}
        if result is not None:
            print(json.dumps(result, ensure_ascii=True), flush=True)

