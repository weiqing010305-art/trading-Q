import json
import unittest
from unittest.mock import MagicMock, patch

import app
from test_ict_ai import fake_transport


class Coach(unittest.TestCase):
    def test_local_origin_consent_and_provider(self):
        req=MagicMock(headers={"origin":app.URL,"x-goldwatch":"pa","content-type":"application/json"})
        facts=dict(period="M15",direction="模拟买入",price=3000,initialSL=2999,duration=200,
                   pnl=1.5,R=1.5,stage="震荡",signal="等待",bars=[[3000,3002,2999,3001]])
        payload=dict(facts=facts,base="https://test.invalid",model="example",provider="openai")
        with patch("model_api.remote_spec",return_value=(payload["base"],"example","dummy")) as spec,patch("model_api.transport",fake_transport):
            with self.assertRaises(app.HTTPException):
                app.coach(req,payload)
            with self.assertRaises(app.HTTPException):
                app.coach(req,dict(payload,explain=True,facts=dict(facts,key="not allowed")))
            spec.assert_not_called()
            result=app.coach(req,dict(payload,explain=True))
            self.assertEqual(json.loads(result.body)["explanation"],"固定资料回答")
            with self.assertRaises(app.HTTPException):
                app.coach(req,dict(payload,explain=True,model="other"))
            with self.assertRaises(app.HTTPException):
                app.coach(MagicMock(headers={}),dict(payload,explain=True))
