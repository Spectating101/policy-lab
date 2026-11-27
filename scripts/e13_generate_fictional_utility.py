#!/usr/bin/env python3
"""Generate only FICTIONAL utility Wh readings from the pinned published inverter extract."""
from pathlib import Path
from datetime import datetime,timedelta,timezone
import csv,io,hashlib
ROOT=Path(__file__).resolve().parent.parent
SRC=ROOT/'docs/research/data/e12_inverter_site/site_a_2025_06_10_11.csv'
EXPECTED='6c701cc3286092be03d4c10a1e18578f07733c2d05454b248fc0955994491c2c'
DEMO=ROOT/'docs/product/e11_starter_kit/e13_synthetic_matched_utility.csv'
PUB=ROOT/'frontend/public/kits/e13_synthetic_matched_utility.csv'
MODULE=ROOT/'frontend/src/lib/e13FictionalUtilitySample.js'
def build():
    data=SRC.read_bytes()
    assert hashlib.sha256(data).hexdigest()==EXPECTED,'Original inverter extract changed'
    rows=list(csv.DictReader(io.StringIO(data.decode('utf-8'))))
    assert len(rows)==48,'Need exactly 48 source hours'
    o=io.StringIO(newline='');w=csv.writer(o,lineterminator='\n')
    w.writerow(['window_start','window_end','flow_direction','energy_wh','meter_id'])
    for row in rows:
        date=datetime.strptime(row['datetime_local'],'%Y-%m-%d %H:%M:%S').replace(tzinfo=timezone(timedelta(hours=3)))
        start=date.astimezone(timezone.utc);end=start+timedelta(hours=1)
        start=start.strftime('%Y-%m-%dT%H:%M:%SZ')
        end=end.strftime('%Y-%m-%dT%H:%M:%SZ')
        # Not an external utility reading: arbitrary 70% multiplier strictly for testing.
        fake_wh=round(float(row['active_power_kw'])*700,3)
        w.writerow([start,end,'export',f'{fake_wh:.3f}','FICTIONAL-METER-NOT-UTILITY'])
        w.writerow([start,end,'import','0.000','FICTIONAL-METER-NOT-UTILITY'])
    return o.getvalue()
def main():
    result=build()
    for path in [DEMO,PUB]:
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_text(result)
    tick=chr(96)
    assert tick not in result and chr(36)+'{' not in result
    MODULE.write_text('/** FICTIONAL only; not a measured utility counterpart. */\n'
      'const syntheticUtility = '+tick+result+tick+';\nexport default syntheticUtility;\n')
    print({'classification':'FICTIONAL_UTILITY_COMPANION','sha256':hashlib.sha256(result.encode()).hexdigest(),'row_count':96})
if __name__=='__main__':main()
