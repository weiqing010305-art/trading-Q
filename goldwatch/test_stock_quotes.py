from datetime import datetime
import unittest
from unittest.mock import Mock, patch

import requests

from markets import market_data, snapshot
from stock_quotes import CHINA, NEW_YORK, eastmoney, stock_code, yahoo_us


def stamp(text, zone=CHINA):
    return int(datetime.fromisoformat(text).replace(tzinfo=zone).timestamp())


class PublicMarketTests(unittest.TestCase):
    def test_market_specific_codes(self):
        self.assertEqual(stock_code("cn", "000001"), ("000001", "SZ"))
        self.assertEqual(stock_code("cn", "920599.BJ"), ("920599", "BJ"))
        self.assertEqual(stock_code("hk", "700"), ("00700", "HK"))
        self.assertEqual(stock_code("us", "BRK.B"), ("BRK-B", "US"))
        for market, code in [("cn", "600519.SZ"), ("hk", "600519"), ("us", "0700.HK")]:
            with self.assertRaises(ValueError):
                stock_code(market, code)

    @patch("markets.fetch")
    def test_cn_volume_and_timestamp(self, fetch):
        fetch.return_value.json.return_value = {"data": {
            "market": 1, "code": "600519", "klines": [
                "2025-01-03 09:45,10,11,12,9,20", "2025-01-03 10:00,11,12,13,9,22"]}}
        with patch("stock_quotes.time.time", return_value=stamp("2025-01-03 09:56")):
            result = market_data("cn", "600519", "M15", "", None)
        self.assertEqual(result["rows"], [[stamp("2025-01-03 09:30"), 10, 12, 9, 11, 2000]])
        self.assertEqual(fetch.call_args.kwargs["secid"], "1.600519")
        self.assertEqual(fetch.call_args.kwargs["fqt"], 0)

    @patch("markets.fetch")
    def test_cn_fallback(self, fetch):
        other = Mock()
        other.json.return_value = {"data": {"sz000001": {"day": [["2025-01-03", 9, 10, 11, 8, 120]]}}}
        fetch.side_effect = [requests.Timeout(), other]
        result = market_data("cn", "000001", "D1", "", None)
        self.assertEqual(result["provider"], "腾讯证券")
        self.assertEqual(result["rows"][0][1:], [9, 11, 8, 10, 12000])

    def test_hk_lunch_and_incomplete_hour(self):
        fetch = Mock()
        fetch.return_value.json.return_value = {"data": {
            "market": 116, "code": "00700", "klines": [
                "2025-01-03 12:00,1,2,3,1,20", "2025-01-03 13:30,2,4,5,2,30",
                "2025-01-03 14:00,4,6,7,3,40", "2025-01-03 14:30,6,7,8,5,50"]}}
        rows = eastmoney(fetch, "00700", "HK", "H1", stamp("2025-01-03 15:00"))
        self.assertEqual(fetch.call_args.kwargs["klt"], 30)
        self.assertEqual([b[0] for b in rows], [stamp("2025-01-03 11:30"), stamp("2025-01-03 13:00")])
        self.assertEqual(rows[1][1:], ["2", 7, 2, "6", 70])

    def test_us_market_and_bar_close(self):
        fetch = Mock()
        times = [stamp("2025-07-01 " + v, NEW_YORK) for v in ("09:30", "09:45", "09:49", "16:00")]
        data = {"meta": {"exchangeTimezoneName": "America/New_York", "currency": "USD",
                         "instrumentType": "EQUITY", "symbol": "AAPL"},
                "timestamp": times, "indicators": {"quote": [
                    {k: [1] * 4 for k in ("open", "high", "low", "close", "volume")}]}}
        fetch.return_value.json.return_value = {"chart": {"result": [data]}}
        rows = yahoo_us(fetch, "AAPL", "M15", times[2], "query1")
        self.assertEqual([b[0] for b in rows], [times[0]])
        data["meta"]["symbol"] = "MSFT"
        with self.assertRaises(ValueError):
            yahoo_us(fetch, "AAPL", "M15", times[3], "query1")

    @patch("markets.fetch")
    def test_spot_swap_separation(self, fetch):
        for source, symbol in [("okx", "BTC-USDT-SWAP"), ("swap", "BTC-USDT")]:
            with self.assertRaises(ValueError):
                snapshot(source, symbol, "H4", "", None)
        fetch.assert_not_called()
        fetch.return_value.json.return_value = {"code": "0", "data": [
            ["900000", "5", "8", "4", "6", "8", "0", "0", "1"],
            ["1800000", "6", "8", "4", "5", "9", "0", "0", "0"]]}
        result = market_data("swap", "BTC-USDT-SWAP", "M15", "", None)
        self.assertEqual(fetch.call_args.kwargs["instId"], "BTC-USDT-SWAP")
        self.assertEqual(result["rows"], [[900, 5, 8, 4, 6, 8]])


if __name__ == "__main__":
    unittest.main()
