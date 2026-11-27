"""Build the public context data for claim-readiness benchmark v2.

Inputs (downloaded once into --out, never committed raw):
  - GeoNames AU postal codes (CC BY 4.0, https://download.geonames.org/export/zip/AU.zip)
  - NASA POWER daily all-sky and clear-sky surface irradiance (SYN1deg, 1 degree cells)

Output: <out>/CONTEXT.json with, for every postcode in the Ausgrid source,
its centroid (mean of GeoNames localities), its 1-degree weather cell, and
for every cell the daily all-sky irradiance in kWh/m2 from 2010-07-01 to 2013-06-30.

Usage: python3 -I scripts/claim_readiness_benchmark_v2_context.py SOURCE_DIR OUT_DIR
"""
import csv
import hashlib
import json
import math
import os
import sys
import time
import urllib.request
import zipfile

GEONAMES_URL = 'https://download.geonames.org/export/zip/AU.zip'
POWER_URL = ('https://power.larc.nasa.gov/api/temporal/daily/point?parameters=ALLSKY_SFC_SW_DWN'
             '&community=RE&longitude={lon}&latitude={lat}&start=20100701&end=20130630&format=JSON')
ANNUAL = ['Solar home 2010-2011.csv', 'Solar home 2011-2012.csv', 'Solar home 2012-2013.csv']


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for block in iter(lambda: f.read(1 << 20), b''):
            h.update(block)
    return h.hexdigest()


def fetch(url, path):
    if not os.path.exists(path):
        with urllib.request.urlopen(url, timeout=120) as r, open(path, 'wb') as f:
            f.write(r.read())
        time.sleep(1)
    return path


def postcodes(source):
    found = {}
    for name in ANNUAL:
        with open(os.path.join(source, name), newline='') as f:
            rows = csv.reader(f)
            next(rows)
            next(rows)
            for row in rows:
                found.setdefault(row[0], row[2])
    return found


def main(source, out):
    os.makedirs(os.path.join(out, 'power'), exist_ok=True)
    zpath = fetch(GEONAMES_URL, os.path.join(out, 'AU.zip'))
    with zipfile.ZipFile(zpath) as z:
        lines = z.read('AU.txt').decode('utf-8').splitlines()
    points = {}
    for line in lines:
        cols = line.split('\t')
        if cols[4] == 'NSW' and cols[9] and cols[10]:
            points.setdefault(cols[1], []).append((float(cols[9]), float(cols[10])))

    by_customer = postcodes(source)
    centroids, cells = {}, {}
    for pc in sorted(set(by_customer.values())):
        pts = points.get(pc)
        if not pts:
            raise SystemExit(f'postcode {pc} not found in GeoNames AU')
        lat = sum(p[0] for p in pts) / len(pts)
        lon = sum(p[1] for p in pts) / len(pts)
        # SYN1deg cells are 1 x 1 degree; query each cell at its centre.
        cell = f'{math.floor(lat) + 0.5:.1f},{math.floor(lon) + 0.5:.1f}'
        centroids[pc] = {'lat': round(lat, 4), 'lon': round(lon, 4), 'cell': cell, 'localities': len(pts)}
        cells[cell] = None

    for cell in sorted(cells):
        lat, lon = cell.split(',')
        path = fetch(POWER_URL.format(lat=lat, lon=lon), os.path.join(out, 'power', f'{cell}.json'))
        data = json.load(open(path))
        daily = data['properties']['parameter']['ALLSKY_SFC_SW_DWN']
        missing = [d for d, v in daily.items() if v is None or v < 0]
        cells[cell] = {'source_sha256': sha256(path), 'missing_days': missing,
                       'daily_kwh_m2': {d: v for d, v in daily.items() if v is not None and v >= 0}}

    context = {
        'schema': 'policylab.claim_readiness_benchmark_context.v2',
        'geonames_au_zip_sha256': sha256(zpath),
        'geonames_licence': 'CC BY 4.0, GeoNames (www.geonames.org)',
        'power_source': 'NASA POWER daily ALLSKY_SFC_SW_DWN, SYN1deg 1-degree cells, community RE',
        'customers': by_customer,
        'postcodes': centroids,
        'cells': cells,
    }
    with open(os.path.join(out, 'CONTEXT.json'), 'w') as f:
        json.dump(context, f, sort_keys=True)
    print(json.dumps({'postcodes': len(centroids), 'cells': sorted(cells),
                      'missing_days': {c: len(v['missing_days']) for c, v in cells.items()}}))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
