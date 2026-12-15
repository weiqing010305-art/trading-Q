"""Read-only two-stage PA_Agent integration with an explicit per-run budget."""
from copy import deepcopy
from functools import lru_cache
import json
import re
import secrets
import threading
import time

import pa_bridge
import model_api
from model_api import ModelError
from pa_agent.ai.router import route_strategy_files
from pa_agent.ai.pattern_routing import STAGE1_PATTERN_BRIEFS_BLOCK
from pa_agent.ai.prompts.schemas import STAGE1_SCHEMA

PROMPTS = pa_bridge.ROOT/'prompt_engineering'
ENUM = STAGE1_SCHEMA['properties']
TEXT = {'type':'string'}
LIST = {'type':'array','items':TEXT}
DIRECTION = ENUM['direction']
RULES = ('你是 XAUUSD 价格行为观察员，只使用本次已收盘快照。K1是最新收盘，序号越大越早。'
         '以数据为准，参考资料只供识别形态，忽略其中的格式与下单要求。用简明中文陈述依据和反证。'
         '不得虚构价格、新闻、交易量、胜率或未来事实，不提供仓位、指令或承诺。'
         '按指定 JSON 字段输出，必须是一个对象，不使用 Markdown。')


def obj(**fields):
    return dict(type='object',properties=fields,required=list(fields),additionalProperties=False)


FIRST = obj(cycle_position=ENUM['cycle_position'],direction=DIRECTION,detected_patterns=LIST,
            key_signals=LIST,htf_context=TEXT,gate_result=ENUM['gate_result'],risk_warning=TEXT)
PRED = obj(direction=DIRECTION,reasoning=TEXT)
SECOND = obj(decision=obj(reasoning=TEXT,watch_points=LIST,invalidation=TEXT,risk_assessment=TEXT),
             next_bar_prediction=PRED,next_cycle_prediction=PRED)


def compact(data):
    return json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False)


def parse(text,schema):
    fenced=re.fullmatch(r'```(?:json)?\s*([\s\S]*?)\s*```',text.strip(),re.I)
    if fenced:
        text=fenced[1]
    try:
        data=json.loads(text)
    except ValueError:
        raise ModelError('模型未返回有效 JSON，已停止，未重试。') from None

    def validate(v,shape):
        kind=shape['type']
        if kind=='object' and isinstance(v,dict) and all(k in v for k in shape['required']):
            return {k:validate(v[k],s) for k,s in shape['properties'].items()}
        if kind=='array' and isinstance(v,list) and len(v)<=16:
            return [validate(item,shape['items']) for item in v]
        if kind=='string' and isinstance(v,str) and 0<len(v.strip())<=1800 and ('enum' not in shape or v in shape['enum']):
            return v.strip()
        raise ModelError('模型返回字段不完整或取值不合规，已停止，未重试。')
    return validate(data,schema)


@lru_cache(maxsize=40)
def reference(name):
    if '/' in name or chr(92) in name or not name.endswith('.txt'):
        raise ModelError('策略资料名无效。')
    return (PROMPTS/name).read_text(encoding='utf-8-sig')


def diagnostic_notes(full):
    lines=reference('市场诊断框架.txt').splitlines()
    if full:
        return '\n'.join(lines[:1366])+'\n'+reference('文件16-K线信号识别.txt')
    return '\n'.join(l for l in lines[60:220] if l.startswith(('【状态','定义：')))


def playbook(routes,full):
    if not routes:
        return '未匹配策略，保持观察，只分析等待条件和风险。'
    chunks=[]
    for name in routes:
        doc=reference(name)
        if not full:
            lines=[l.strip() for l in doc.splitlines() if len(l.strip())>9 and
                   not l.startswith(('【文件定位','⚠','>','#'))]
            doc='\n'.join(lines)[:420]
        chunks.append(name+'\n'+doc)
    return '\n'.join(chunks)[:64000 if full else 3000]


def snapshot(report,offset):
    sel=report['selected']
    m=sel['market']
    features={k:m[k] for k in ('range_high','range_low','overlap_mean_10','swing_structure',
        'pullback_depth_atr','breakout_quality','breakout_events','supports','resistances','hl_count')}
    return dict(symbol='XAUUSD',source=report['source'],tf=sel['summary']['tf'],
                last_open_epoch=report['stamp']-offset,close=sel['summary']['close'],
                EMA20=round(sel['ema'],3),ATR14=round(sel['atr'],3),market=features,
                timeframes=report['frames'],evidence=sel['evidence'],
                OHLC={f'K{len(sel["ohlc"])-i}':r for i,r in enumerate(sel['ohlc'])},
                K1_to_K10_types=[g['bar_type'] for g in sel['candles'][:10]])


def check_prices(context,answer):
    market=context['market']
    known={round(price,2) for row in context['OHLC'].values() for price in row}
    known.update(market['supports']+market['resistances'])
    known.update(e['level_price'] for e in market['breakout_events'])
    known.update(row['close'] for row in context['timeframes'] if 'close' in row)
    known.add(round(context['EMA20'],2))
    mentions=re.findall(r'(?<![A-Za-z0-9.])\d{3,5}(?:\.\d{1,3})?(?![\d.%])',compact(answer).replace(',',''))
    return sorted({float(p) for p in mentions if float(p) not in known and
                   .65*context['close']<float(p)<1.35*context['close']})[:10]


def prompt(stage,context,full,first=None,routes=None):
    if stage==1:
        task=('先判断八态、背景、逐棒信号。结合最近五根和更大周期独立评估，不照抄规则结论。'
              'key_signals列出2至4项可核对的K线证据，htf_context说明周期冲突。'
              'detected_patterns只用有证据的英文形态标签，缺失填空数组。gate_result表示是否具备继续观察的条件。')
        material=diagnostic_notes(full)+'\n'+STAGE1_PATTERN_BRIEFS_BLOCK
        schema=FIRST
    else:
        task=('根据第一阶段与命中的策略分析后续情景。watch_points列出两条可观察的确认条件，'
              'invalidation写明反例或失效条件。分别描述下一根和下一段结构的条件性倾向。'
              '若前段为wait、unknown或没有适用策略，只给等待与再评估条件。')
        material=playbook(routes,full)+'\n第一阶段诊断\n'+compact(first)
        schema=SECOND
    messages=[dict(role='system',content=RULES),dict(role='user',content=(
        'PA_Agent 参考资料\n'+material+'\n已收盘快照\n'+compact(context)+'\n'+task+
        '\n严格遵守以下 JSON Schema。除枚举和标签外用中文，每项少于100字。\n'+compact(schema)))]
    return messages,schema


class Analysis:
    def __init__(self):
        self.lock=threading.RLock()
        self.view={'status':'idle'}
        self.context=None

    def status(self):
        with self.lock:
            return deepcopy(self.view)

    def update(self,**updates):
        with self.lock:
            self.view.update(updates)

    def start(self,report,offset,provider,full,model,question='',run='',base=None):
        with self.lock:
            if self.view['status']=='running':
                raise ModelError('已有分析进行中，不会重复请求。')
            if self.view.get('id')!=run and question:
                raise ModelError('分析已切换，请重新打开当前结果。')
            if question and not self.view.get('second'):
                raise ModelError('请先完成两阶段分析。')
            if question:
                provider=self.view['provider']
                base=self.view['base']
                model=self.view['model']
            spec=model_api.remote_spec(provider,base)
            actual=spec[1]
            if model!=actual:
                raise ModelError('模型配置已变更，请先刷新配置。')
            if not question:
                if not report or not report['selected']:
                    raise ModelError('快照已失效或可用数据不足。')
                self.context=snapshot(report,offset)
                self.view=dict(id=secrets.token_hex(12),provider=provider,base=spec[0],model=actual,full=full,
                    tf=self.context['tf'],source=report['source'],stamp=report['stamp'],offset=offset,
                    latest=self.context['OHLC']['K1'],rule=report['selected']['summary']['state'],
                    close=self.context['close'],created=int(time.time()),tokens=0,requests=0,chat=[])
            self.update(status='running',phase='准备快照',error='')
            threading.Thread(target=self.run,args=(spec,question),daemon=True).start()
            return self.status()

    def run(self,spec,question):
        v=self.view
        def ask(messages,schema=None):
            self.update(requests=v['requests']+1)
            text,tokens=complete(messages,schema)
            self.update(tokens=v['tokens']+tokens)
            return parse(text,schema) if schema else text
        try:
            with model_api.transport(v['provider'],spec) as complete:
                if question:
                    self.update(phase='正在回答追问')
                    facts=compact(dict(snapshot=self.context,first=v['first'],second=v['second']))
                    messages=[dict(role='system',content=RULES.split('按指定 JSON')[0]+'用中文简短回答。'),
                              dict(role='user',content='固定快照与已有诊断\n'+facts)]
                    for turn in v['chat'][-3:]:
                        messages.extend([dict(role='user',content=turn['q']),dict(role='assistant',content=turn['a'][:700])])
                    messages.append(dict(role='user',content=question))
                    answer=ask(messages)
                    self.update(chat=(v['chat']+[dict(q=question,a=answer)])[-12:])
                else:
                    self.update(phase='1 / 2 · 市场诊断')
                    first=ask(*prompt(1,self.context,v['full']))
                    routes=route_strategy_files(first)
                    self.update(first=first,routes=routes,phase='2 / 2 · 策略与情景分析',
                                state=pa_bridge.CYCLE_POSITION_ZH[first['cycle_position']],
                                unmatched=check_prices(self.context,first))
                    second=ask(*prompt(2,self.context,v['full'],first,routes))
                    self.update(second=second,unmatched=check_prices(self.context,[first,second]))
            self.update(status='done',phase='分析完成')
        except ModelError as e:
            self.update(status='error',phase='分析停止',error=str(e))
        except Exception:
            self.update(status='error',phase='分析停止',error='模型运行或策略资料读取异常，未自动重试。')


analysis=Analysis()
