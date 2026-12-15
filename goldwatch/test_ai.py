import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch, MagicMock
import threading
import time

import model_api as api
import app
import pa_llm as llm

STAGE1 = dict(cycle_position='normal_channel',direction='bullish',detected_patterns=['breakout_test'],
              key_signals=['有回测'],htf_context='背景中性',gate_result='wait',risk_warning='等待确认')
PRED = dict(direction='neutral',reasoning='等待收盘')
STAGE2 = dict(decision=dict(reasoning='区间整理',watch_points=['收盘位置'],invalidation='跌破后未收回',
                           risk_assessment='缺少跟随'),next_bar_prediction=PRED,next_cycle_prediction=PRED)


def reply(obj):
    msg=obj if isinstance(obj,str) else json.dumps(obj)
    return MagicMock(status_code=200,json=lambda:dict(choices=[dict(message=dict(content=msg),finish_reason='stop')],
                                                      usage={'total_tokens':100}))


class TestModel(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        cfg=patch.object(api,'CONFIG',Path(self.temp.name)/'conf.json')
        cfg.start()
        self.addCleanup(cfg.stop)
        self.report=app.pa('M15',app.bars('M15',0,1)['last'],'archive')
        self.job=llm.Analysis()

    def enable(self):
        api.configure(api.MODELS[0],'test-fake-token')

    def launch(self):
        self.job.start(self.report,0,'deepseek',False,api.MODELS[0])

    def wait(self):
        for _ in range(150):
            if self.job.status()['status']!='running':
                return self.job.status()
            time.sleep(.02)
        self.fail('model timeout')

    def test_secret_local(self):
        self.enable()
        self.assertNotIn('test-fake-token',api.CONFIG.read_text())
        self.assertNotIn('test-fake-token',str(api.settings()))
        api.configure(api.MODELS[1],'')
        self.assertEqual(api.remote_spec(),('https://api.deepseek.com',api.MODELS[1],'test-fake-token'))
        api.configure('','',True)
        self.assertFalse(api.settings()['configured'])
        with self.assertRaises(api.ModelError):
            self.launch()

    @patch('requests.Session.post')
    def test_two_calls_and_chat(self,post):
        self.enable()
        post.side_effect=[reply(STAGE1),reply(STAGE2),reply('等待跟随')]
        self.launch()
        view=self.wait()
        self.assertEqual(view['status'],'done',view)
        self.assertEqual(view['requests'],2)
        self.assertIn('文件18-突破失败与突破测试.txt',view['routes'])
        self.assertIn('文件18-突破失败与突破测试.txt',post.call_args_list[1].kwargs['json']['messages'][1]['content'])
        self.assertEqual(view['tokens'],200)
        self.job.start(None,0,'',False,'','证据？',view['id'])
        view=self.wait()
        self.assertEqual(view['chat'][0]['a'],'等待跟随')
        self.assertEqual(len(post.call_args_list),3)
        for call in post.call_args_list:
            self.assertEqual(call.args,('https://api.deepseek.com/chat/completions',))
            self.assertFalse(call.kwargs['allow_redirects'])
            self.assertEqual(call.kwargs['headers']['Authorization'],'Bearer test-fake-token')
            self.assertNotIn('test-fake-token',str(call.kwargs['json']))
        self.assertNotIn('test-fake-token',str(view))

    @patch('requests.Session.post')
    def test_invalid_result_no_second_call(self,post):
        self.enable()
        post.return_value=reply('not json')
        self.launch()
        self.assertEqual(self.wait()['status'],'error')
        self.assertEqual(post.call_count,1)

    @patch('requests.Session.post')
    def test_stop_on_auth_error(self,post):
        self.enable()
        post.return_value=MagicMock(status_code=401)
        self.launch()
        self.assertIn('401',self.wait()['error'])
        self.assertEqual(post.call_count,1)

    @patch('requests.Session.post')
    def test_concurrent(self,post):
        self.enable()
        gate=threading.Event()
        def hold(*args,**kw):
            gate.wait(timeout=1)
            return reply('not json')
        post.side_effect=hold
        self.launch()
        with self.assertRaises(api.ModelError):
            self.launch()
        gate.set()
        self.wait()
        self.assertEqual(post.call_count,1)

    def test_cross_origin_rejected(self):
        for h in [{},{'origin':'https://other.test','content-type':'application/json','x-goldwatch':'pa'}]:
            with self.assertRaises(app.HTTPException):
                app.local_ui(MagicMock(headers=h))

    def test_profiles_independent_and_migrate(self):
        self.enable()
        old=json.loads(api.CONFIG.read_text())['profiles']['deepseek']
        api.CONFIG.write_text(json.dumps(old))
        self.assertTrue(api.settings()['configured'])
        cfg=api.configure('gpt-4.1','openai-test',provider='openai')
        self.assertTrue(cfg['providers']['deepseek']['configured'])
        self.assertNotIn('openai-test',str(cfg))
        with self.assertRaises(api.ModelError):
            api.remote_spec('deepseek')
        self.assertEqual(api.remote_spec('openai')[2],'openai-test')
        api.configure(api.MODELS[0],'',provider='deepseek')
        self.assertEqual(api.remote_spec()[2],'test-fake-token')
        api.configure('','',True,'openai')
        self.assertTrue(api.settings()['configured'])
        self.assertFalse(api.settings()['providers']['openai']['configured'])

    def test_custom_binding(self):
        api.configure('test/model','fake-key',provider='custom',base='https://example.com/v1/chat/completions')
        self.assertEqual(api.remote_spec('custom')[0],'https://example.com/v1')
        with self.assertRaises(api.ModelError):
            api.configure('test/model','',provider='custom',base='https://different.example.com/v1')
        with self.assertRaises(api.ModelError):
            api.remote_spec('custom','https://different.example.com/v1')
        for address in ('http://example.com','https://test@example.com','https://a.b/?key=test'):
            with self.assertRaises(api.ModelError):
                api.endpoint('custom',address)
        with self.assertRaises(api.ModelError):
            api.public_host('https://127.0.0.1')

    @patch('requests.Session.post')
    def test_provider_options_and_follow_lock(self,post):
        for provider in ('openai','anthropic','gemini','openrouter','qwen','custom'):
            base='https://test.maas.aliyuncs.com/compatible-mode/v1'
            with patch('model_api.public_host'):
                cfg=api.configure('test-id','key-'+provider,provider=provider,base=base)
                post.side_effect=[reply(STAGE1),reply(STAGE2)]
                self.job.start(self.report,0,provider,False,'test-id',base=cfg['base'])
                job=self.wait()
                self.assertEqual(job['status'],'done')
                self.assertEqual(post.call_args.args[0],cfg['base']+'/chat/completions')
                self.assertNotIn('thinking',post.call_args.kwargs['json'])
                self.assertEqual(post.call_args.kwargs['headers']['Authorization'],'Bearer key-'+provider)
        self.enable()
        with self.assertRaises(api.ModelError):
            self.job.start(None,0,'',False,'','follow',job['id'])
        self.assertEqual(post.call_count,12)

    @patch('requests.Session.get')
    def test_model_list_without_saving(self,get):
        get.return_value=MagicMock(status_code=200,json=lambda:{'data':[{'id':'xyz'}]})
        self.assertEqual(api.check('anthropic','','test-key')['models'],['xyz'])
        self.assertIn('x-api-key',get.call_args.kwargs['headers'])
        self.assertFalse(get.call_args.kwargs['allow_redirects'])
        self.assertFalse(api.CONFIG.exists())

    def test_local_action_removed(self):
        request=MagicMock(headers={'origin':app.URL,'content-type':'application/json','x-goldwatch':'pa'})
        with self.assertRaises(app.HTTPException):
            app.model_start(request,{'action':'local'})
        self.assertNotIn('localModel',api.settings())
        self.assertNotIn('local',api.settings()['providers'])

    def test_snapshot_and_levels(self):
        c=llm.snapshot(self.report,0)
        self.assertEqual(len(c['OHLC']),40)
        self.assertEqual(c['OHLC']['K1'][3],c['close'])
        fake=round(c['close']*1.12,2)
        self.assertEqual(llm.check_prices(c,f'价格{fake}，收盘{c["close"]}'),[fake])
        self.assertEqual(llm.route_strategy_files(dict(cycle_position='unknown',direction='neutral')),[])
