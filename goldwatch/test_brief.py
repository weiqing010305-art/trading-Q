import io
import tempfile
import unittest
import zipfile
from datetime import date, datetime, timezone
from pathlib import Path
from unittest.mock import patch

import macro


class BriefTests(unittest.TestCase):
    def test_eastern_daylight_and_date_rollover(self):
        def utc(day, hour):
            t = macro.event(day,hour,'x')[0]
            return datetime.fromtimestamp(t,timezone.utc).isoformat()
        self.assertEqual(utc(date(2026,7,1),'08:30'),'2026-07-01T12:30:00+00:00')
        self.assertEqual(utc(date(2026,12,1),'08:30'),'2026-12-01T13:30:00+00:00')
        raw = b'{"events":[{"title":"FOMC Minutes","month":"","days":"3","time":"2:00 p.m."},{"title":"FOMC Minutes","month":"2026-12","days":"30","time":"2:00 p.m."}]}'
        stamp = macro.fed_calendar(raw)[0][0]
        self.assertEqual(datetime.fromtimestamp(stamp,macro.ZoneInfo("Asia/Shanghai")).day,31)

    def test_economic_calendar(self):
        raw = b'<table><td class="ts-data-table-head">December 2026</td><td><div>15<br><span class="ts-accordion-content"><a>Unrelated</a>(07:00)<a>Producer Price Index (PPI)</a><br/>(08:30)<a>Initial Claims</a><br/>(09:30)</span></div></td></table>'
        rows = macro.ny_month(raw,date(2026,12,1))
        self.assertEqual(len(rows),2)
        self.assertEqual(rows[1][0]-rows[0][0],3600)
        self.assertIn('PPI',rows[0][1])
        with self.assertRaises(ValueError):
            macro.ny_month(raw,date(2027,1,1))
        raw = b'<table><th>Year 2027</th><tr class="scheduled-releases-type-press"><td class="scheduled-date"><div>January 28</div><small>8:30 AM</small></td><td class="release-title">Personal Income and Outlays, December 2026</td></tr></table>'
        self.assertEqual(macro.bea_calendar(raw)[0][0],macro.event(date(2027,1,28),'08:30','')[0])

    def test_treasury_fields(self):
        raw = b'<feed xmlns:d="fields"><properties><d:NEW_DATE>2026-01-02T00:00:00</d:NEW_DATE><d:TC_10YEAR>1.2</d:TC_10YEAR><d:BC_10YEAR>4.4</d:BC_10YEAR></properties><properties><d:NEW_DATE>2026-01-03</d:NEW_DATE><d:TC_10YEAR/></properties></feed>'
        self.assertEqual(macro.treasury(raw,True),[('2026-01-02',1.2)])
        self.assertEqual(macro.treasury(raw,False),[('2026-01-02',4.4)])

    def test_gold_only(self):
        raw=io.BytesIO()
        with zipfile.ZipFile(raw,'w') as z:
            z.writestr('f_year.txt','Market,CFTC_Contract_Market_Code,Report_Date_as_YYYY-MM-DD,Open_Interest_All,M_Money_Positions_Short_All,M_Money_Positions_Long_All\n'
                     'GOLD - CMX,088691,2026-12-08,352525,25487,124338\nGOLD - Other,000002,2026-12-08,999,9,12\n')
        self.assertEqual(macro.positions(raw.getvalue()),[['2026-12-08',98851,124338,25487,352525]])

    def test_cache_survives_outage(self):
        with tempfile.TemporaryDirectory() as td, patch.dict(macro.SOURCES, {'real':lambda d:[['2026-12-11',2.79]]},clear=True):
            cache = macro.PublicData(Path(td))
            cache.snapshot()
            cache.pool.shutdown()
            restarted = macro.PublicData(Path(td))
            macro.SOURCES['real'] = lambda d: []
            restarted.update('real')
            item = restarted.snapshot()['real']
            self.assertEqual(item['rows'],[['2026-12-11',2.79]])
            self.assertEqual(item['error'],'ValueError')
            self.assertFalse(item['busy'])
            restarted.pool.shutdown()

    def test_optional_model(self):
        with patch.object(macro.requests,'Session') as session:
            for model in ('', 'test:cloud'):
                with patch.object(macro,'MODEL',model):
                    self.assertIsNone(macro.explain('test'))
            session.assert_not_called()
            with patch.object(macro,'MODEL','example'):
                post = session.return_value.__enter__.return_value.post
                post.return_value.status_code=200
                post.return_value.json.side_effect=[dict(model_info={'ctx':1},remote_host='external'),
                    dict(model_info={'ctx':1}),dict(response='example result')]
                self.assertIsNone(macro.explain('test'))
                self.assertEqual(post.call_count,1)
                self.assertEqual(macro.explain('test'),'example result')
                self.assertTrue(all(c.args[0].startswith('http://127.0.0.1:11434/') for c in post.call_args_list))

    def test_offline_frames_exclude_live(self):
        import app
        with patch.object(app.mt,'ticks',None), patch.object(app,'public_data') as source:
            source.return_value.snapshot.return_value={}
            data=app.brief()
            self.assertFalse(data['live'])
            self.assertEqual(set(data['frames']),set(app.TFS))
            self.assertTrue(all(len(r)==200 for r in data['frames'].values()))


if __name__=='__main__':
    unittest.main()
