"""Manual chat-completions transport. No outbound requests on load or save."""
import base64
import ctypes as ct
from ctypes import wintypes
from contextlib import contextmanager
import json
import re
import ipaddress
from urllib.parse import urlsplit
from pathlib import Path
import socket
import threading

import requests

LOCAL = Path(__file__).resolve().parent / 'local'
CONFIG = LOCAL / 'pa_api.json'
LOCK = threading.Lock()
BASE = 'https://api.deepseek.com'
MODELS = ('deepseek-flash','deepseek-v4-pro')
PROVIDERS = {
    'deepseek':('DeepSeek',BASE,MODELS),
    'openai':('OpenAI','https://api.openai.com/v1',('gpt-4.1-mini','gpt-4.1','gpt-5-mini')),
    'anthropic':('Anthropic · Claude','https://api.anthropic.com/v1',('claude-sonnet-4-6','claude-opus-4-6')),
    'gemini':('Google · Gemini','https://generativelanguage.googleapis.com/v1beta/openai',('gemini-2.5-flash','gemini-2.5-pro')),
    'qwen':('阿里云百炼 · 通义千问','',('qwen-plus','qwen-max','qwen-flash')),
    'openrouter':('OpenRouter','https://openrouter.ai/api/v1',()),
    'custom':('自定义 · OpenAI 兼容','',()),
}


class ModelError(Exception):
    """Only public, non-secret messages are allowed."""


class OutputError(ModelError):
    """A successful HTTP response without a usable answer."""
    def __init__(self, message, tokens):
        super().__init__(message+' 未自动重试。')
        self.tokens=tokens


class Blob(ct.Structure):
    _fields_ = [('size', wintypes.DWORD), ('data', ct.c_void_p)]


def crypt(value, encrypt):
    buf = ct.create_string_buffer(value)
    src, out = Blob(len(value),ct.addressof(buf)), Blob()
    fn = ct.windll.crypt32.CryptProtectData if encrypt else ct.windll.crypt32.CryptUnprotectData
    if not fn(ct.byref(src),None,None,None,None,1,ct.byref(out)):
        raise ModelError('Windows 密钥保护失败，请用原 Windows 用户重新保存配置。')
    try:
        return ct.string_at(out.data,out.size)
    finally:
        ct.windll.kernel32.LocalFree(ct.c_void_p(out.data))


def _read():
    empty = {'active':'deepseek','profiles':{}}
    try:
        obj=json.loads(CONFIG.read_text(encoding='utf8'))
        if 'profiles' not in obj:
            if obj.get('secret') and obj.get('base')==BASE:
                empty['profiles']['deepseek']=obj
            return empty
        if obj.get('active') not in PROVIDERS or not isinstance(obj.get('profiles'),dict):
            raise ValueError
        return obj
    except FileNotFoundError:
        return empty
    except (OSError,ValueError,AttributeError):
        raise ModelError('模型配置无法读取，请检查本机配置文件。') from None


def endpoint(provider,base):
    if not isinstance(provider,str) or provider not in PROVIDERS:
        raise ModelError('请选择服务商。')
    preset=PROVIDERS[provider][1]
    if preset:
        return preset
    try:
        url=base.strip().rstrip('/').removesuffix('/chat/completions').rstrip('/')
        parts=urlsplit(url)
        host=parts.hostname
        if (not url.startswith('https://') or not host or '.' not in host or
                not re.fullmatch(r'[a-zA-Z0-9.-]+(:[0-9]+)?',parts.netloc) or
                not re.fullmatch(r'[/a-zA-Z0-9._~-]*',parts.path) or
                parts.query or parts.fragment or parts.port==0 or len(url)>320 or
                host.endswith(('.localhost','.local')) or '..' in url):
            raise ValueError
        if provider=='qwen' and not (host.endswith('.maas.aliyuncs.com') or
                host in ('dashscope.aliyuncs.com','dashscope-intl.aliyuncs.com')):
            raise ValueError
        return url
    except (ValueError,AttributeError):
        raise ModelError('请填写对应服务商的 HTTPS Base URL，不含参数、密钥或用户名。') from None


def public_host(base):
    if base in {item[1] for item in PROVIDERS.values()}:
        return
    try:
        addresses=socket.getaddrinfo(urlsplit(base).hostname,None,type=socket.SOCK_STREAM)
        if not addresses or not all(ipaddress.ip_address(row[4][0]).is_global for row in addresses):
            raise ModelError('自定义接口仅支持公网 HTTPS 地址。')
    except OSError:
        raise ModelError('服务商域名无法解析。') from None


def settings():
    with LOCK:
        data=_read()
        profiles={}
        for provider,(name,base,choices) in PROVIDERS.items():
            item=data['profiles'].get(provider,{})
            profiles[provider]=dict(name=name,base=base or item.get('base',''),editable=not base,
                model=item.get('model',choices[0] if choices else ''),models=choices,
                configured=bool(item.get('secret')))
        active=data['active']
        return dict(provider=active,providers=profiles,**profiles[active])


def credential(provider,base,key,profiles):
    if key:
        if not key.isascii() or not key.isprintable() or len(key)>2048:
            raise ModelError('密钥格式有误。')
        return key
    old=profiles.get(provider,{})
    if old.get('base')!=base or not old.get('secret'):
        raise ModelError('首次配置或更换接口地址时，请重新输入对应的密钥。')
    try:
        return crypt(base64.b64decode(old['secret'],validate=True),False).decode()
    except ValueError:
        raise ModelError('凭据无法读取，请重新输入密钥。') from None


def configure(model,key,clear=False,provider='deepseek',base=''):
    if not isinstance(provider,str) or provider not in PROVIDERS:
        raise ModelError('请选择有效的服务商。')
    with LOCK:
        data=_read()
        profiles=data['profiles']
        if clear:
            profiles.pop(provider,None)
            if data['active']==provider:
                data['active']=next(iter(profiles),'deepseek')
        else:
            address=endpoint(provider,base)
            model=model.strip()
            if not re.fullmatch(r'[\w./:@+~-]{1,180}',model):
                raise ModelError('请填写有效的模型 ID。')
            if model.startswith(('sk-','AIza')):
                raise ModelError('模型 ID 栏不能填写密钥。')
            value=credential(provider,address,key.strip(),profiles)
            secret=base64.b64encode(crypt(value.encode(),True)).decode()
            profiles[provider]=dict(base=address,model=model,secret=secret)
            data['active']=provider
        if profiles:
            CONFIG.parent.mkdir(parents=True,exist_ok=True)
            tmp=CONFIG.with_suffix('.tmp')
            tmp.write_text(json.dumps(data),encoding='utf8')
            tmp.replace(CONFIG)
        else:
            CONFIG.unlink(missing_ok=True)
    return settings()


def remote_spec(provider='deepseek',expected_base=None):
    with LOCK:
        data=_read()
        if provider!=data['active']:
            raise ModelError('当前服务商已切换，请检查 API 设置。')
        item=data['profiles'].get(provider)
        if not item:
            raise ModelError('请先配置服务商密钥。')
        base=endpoint(provider,item['base'])
        if expected_base is not None and base!=expected_base:
            raise ModelError('接口地址已更换，请重新确认后再分析。')
        return base,item['model'],credential(provider,base,'',data['profiles'])


def check(provider,base,key):
    base=endpoint(provider,base)
    with LOCK:
        token=credential(provider,base,key.strip(),_read()['profiles'])
    public_host(base)
    headers={'Authorization':'Bearer '+token}
    if provider=='anthropic':
        headers={'x-api-key':token,'anthropic-version':'2023-06-01'}
    try:
        with requests.Session() as session:
            session.trust_env=False
            r=session.get(base+'/models',headers=headers,timeout=(8,15),allow_redirects=False)
            if r.status_code!=200:
                raise ModelError(f'读取模型列表失败，HTTP {r.status_code}。请检查密钥或手动填写模型 ID。')
            models=sorted({row['id'] for row in r.json()['data'] if isinstance(row.get('id'),str)})
            if not models:
                raise ModelError('服务商未列出可用模型，可手动输入模型 ID。')
        return dict(models=models)
    except (requests.RequestException,KeyError,ValueError,TypeError,AttributeError):
        raise ModelError('无法读取模型列表，请检查网络或手动填写模型 ID。') from None


@contextmanager
def transport(provider,spec):
    base,model,key=spec
    public_host(base)
    with requests.Session() as session:
        session.trust_env=False
        # Compatible gateways also carry DeepSeek models under a vendor prefix.
        custom_v4 = provider=='custom' and re.fullmatch(
            r'deepseek-v4(?:\.\d+)?-(?:flash|pro)(?:-official)?',
            model.rsplit('/',1)[-1].lower()) is not None

        def complete(messages,schema=None):
            body=dict(model=model,messages=messages,stream=False)
            if provider=='openai':
                body['max_completion_tokens']=4096
            else:
                body['max_tokens']=8192 if custom_v4 and schema else 4096
            if provider=='deepseek' or custom_v4:
                body['thinking']={'type':'disabled'}
            if schema and (custom_v4 or provider in ('deepseek','openai','gemini')):
                body['response_format']={'type':'json_object'}
            return request_chat(session,base,key,body,structured=bool(schema))
        yield complete


def answer_text(data, body, structured):
    choice=data['choices'][0]
    message=choice.get('message') or {}
    usage=data.get('usage') or {}
    tokens=int(usage.get('total_tokens') or 0)
    reason=choice.get('finish_reason')
    if reason=='content_filter' or message.get('refusal'):
        raise OutputError('服务商过滤或拒绝了本次回答。',tokens)
    content=message.get('content')
    if isinstance(content,list):
        # Only visible text is eligible. Never pass reasoning or tool calls to the UI.
        content=''.join(part['text'] for part in content if isinstance(part,dict)
                        and part.get('type') in ('text','output_text') and isinstance(part.get('text'),str))
    if structured and not content and isinstance(message.get('parsed'),dict):
        content=json.dumps(message['parsed'],ensure_ascii=False,allow_nan=False)
    text=content.strip() if isinstance(content,str) else ''
    if reason in ('length','max_tokens','max_output_tokens'):
        # Some relays report length after a complete JSON object. The caller
        # still validates every required field before using it for analysis.
        if structured and text:
            try:
                if isinstance(json.loads(text),dict):
                    return text,tokens
            except ValueError:
                pass
        limit=body.get('max_tokens',body.get('max_completion_tokens'))
        raise OutputError(f'服务商报告输出被截断（请求上限 {limit} tokens），未使用残缺内容。请检查中转端的输出限制和思考设置。',tokens)
    if not text:
        if message.get('reasoning_content') or message.get('reasoning'):
            raise OutputError('接口只返回了推理内容，没有最终正文。请检查中转端能否关闭思考模式。',tokens)
        if reason in ('tool_calls','function_call'):
            raise OutputError('接口返回了工具调用，未返回分析正文。请检查兼容接口设置。',tokens)
        if content and not isinstance(content,str):
            raise OutputError('接口返回了不支持的正文格式，请检查 Chat Completions 兼容性。',tokens)
        raise OutputError('接口返回空正文，请检查模型和中转服务状态。',tokens)
    return text,tokens


def request_chat(session,base,key,body,*,structured=False):
    try:
        r=session.post(base+'/chat/completions',json=body,headers={'Authorization':'Bearer '+key},
                       timeout=(12,180),allow_redirects=False)
        if r.status_code!=200:
            explanation={400:'请核对模型 ID、上下文长度及 Chat Completions 兼容性',401:'请检查密钥',
                         402:'请检查余额',403:'接口拒绝访问',404:'请检查接口地址与模型 ID',
                         429:'请求受限或额度不足'}.get(r.status_code,'请检查模型服务')
            raise ModelError(f'接口返回 HTTP {r.status_code}，{explanation}。未自动重试。')
        return answer_text(r.json(),body,structured)
    except requests.RequestException:
        raise ModelError('连接失败或响应超时。服务商可能已计费，未自动重试。') from None
    except (ValueError,TypeError,KeyError,IndexError,AttributeError):
        raise ModelError('模型服务未返回标准 Chat Completions 响应。') from None
