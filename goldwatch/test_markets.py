import unittest
from unittest.mock import patch
from markets import market_data, snapshot


class MarketsTests(unittest.TestCase):
    @patch("markets.fetch")
    def test_crypto_closed_only(self, fetch):
        fetch.return_value.json.return_value = {"data":[
            ["1800000","10","12","10","11","2","0","0","0"],
            ["900000","10","11","9","10","1","0","0","1"]]}
        data = market_data("okx","BTC-USDT","M15","",None)
        self.assertEqual(data["rows"],[[900,10,11,9,10,1]])

    @patch("markets.fetch")
    def test_sina_end_to_open(self, fetch):
        fetch.return_value.text = 'var _DATA=([{"d":"1970-01-01 08:15:00","o":1,"h":2,"l":1,"c":2,"v":3},{"d":"1970-01-01 08:30:00","o":2,"h":2,"l":1,"c":1,"v":1}]);'
        self.assertEqual(snapshot("sina","AU0","M15","",None),[[0,1,2,1,2,3]])

    @patch("markets.fetch")
    def test_yahoo_mismatch(self, fetch):
        fetch.return_value.json.return_value = {"chart":{"result":[{"meta":{"symbol":"CL=F"}}]}}
        with self.assertRaises(ValueError):
            snapshot("yahoo","GC=F","M15","",None)

    @patch("markets.snapshot")
    @patch("pa_bridge.analyze")
    def test_pa_identity(self, analyze, read):
        read.return_value = [[i,10,12,8,9,100] for i in reversed(range(250))]
        analyze.return_value = {"summary":{}}
        market_data("sina","RB0","M15","",None)
        tf, rows, name = analyze.call_args.args
        self.assertEqual((tf,rows[0][0],rows[-1][0],name),("M15",50,249,"RB0"))
