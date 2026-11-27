// Command-line tests for the second RC review (2026-11-14, reports/pl-rc-review.md §6).
// Each one tries to get a bad input through the shipped commands.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtemp, mkdir, readFile, rm, writeFile } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const READINESS = path.join(ROOT, 'scripts/policy_lab_readiness.mjs');
const FLEET = path.join(ROOT, 'scripts/policy_lab_fleet_screen.mjs');
const FLEET_DIR = path.join(ROOT, 'docs/examples/fleet_screen');
const ZONES = ['UTC', 'Australia/Sydney'];

const run = (script, args, env = {}) => spawnSync(process.execPath, [script, ...args], {
  cwd: ROOT, encoding: 'utf8', timeout: 60_000, maxBuffer: 4e6, env: { ...process.env, ...env },
});

async function withTmp(fn) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'policy-lab-rc-fixes-'));
  try { return await fn(tmp); } finally { await rm(tmp, { recursive: true, force: true }); }
}

/** Copy the example fleet into tmp, rewriting every reading time with `format(ms)`. */
async function rewrittenFleet(tmp, format) {
  const sitesText = await readFile(path.join(FLEET_DIR, 'sites.csv'), 'utf8');
  await mkdir(path.join(tmp, 'files'), { recursive: true });
  const [, ...rows] = sitesText.trim().split('\n');
  for (const row of rows) {
    const file = row.split(',')[4];
    const [header, ...lines] = (await readFile(path.join(FLEET_DIR, file), 'utf8')).trim().split('\n');
    const out = lines.map((line) => {
      const [start, end, ...rest] = line.split(',');
      return [format(Date.parse(start)), format(Date.parse(end)), ...rest].join(',');
    });
    await writeFile(path.join(tmp, file), `${header}\n${out.join('\n')}\n`);
  }
  const sites = path.join(tmp, 'sites.csv');
  await writeFile(sites, sitesText);
  return sites;
}

const pad = (n) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const hhmm = (d) => `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
const YEAR_LAST = {
  // `14:00 01-08-2012`: month-day-year after the time, no zone
  'HH:MM MM-DD-YYYY': (ms) => { const d = new Date(ms); return `${hhmm(d)} ${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}-${d.getUTCFullYear()}`; },
  // `14:00 8-Jan-2012`
  'HH:MM D-Mon-YYYY': (ms) => { const d = new Date(ms); return `${hhmm(d)} ${d.getUTCDate()}-${MONTHS[d.getUTCMonth()]}-${d.getUTCFullYear()}`; },
};

// --- B1: a trailing year is not a UTC offset --------------------------------

for (const [name, format] of Object.entries(YEAR_LAST)) {
  test(`B1: the fleet screen refuses year-last times with no zone (${name}) on every machine zone`, async () => {
    await withTmp(async (tmp) => {
      const sites = await rewrittenFleet(tmp, format);
      for (const tz of ZONES) {
        const result = run(FLEET, ['--sites', sites, '--out', path.join(tmp, `out-${tz.replace('/', '_')}`)], { TZ: tz });
        assert.equal(result.status, 1, `TZ=${tz}: expected a refusal, got exit ${result.status}\n${result.stdout}`);
        assert.match(result.stderr, /requires Z or an explicit UTC offset/, `TZ=${tz}`);
      }
    });
  });
}

test('B1: the fleet screen still accepts Z, z, +0000 and +HH:MM, with one result in every machine zone', async () => {
  const formats = {
    Z: (ms) => new Date(ms).toISOString().replace('.000Z', 'Z'),
    z: (ms) => new Date(ms).toISOString().replace('.000Z', 'z'),
    '+0000': (ms) => new Date(ms).toISOString().replace('.000Z', '+0000'),
    '+08:00': (ms) => { const d = new Date(ms + 8 * 3_600_000); return d.toISOString().replace('.000Z', '+08:00'); },
  };
  await withTmp(async (tmp) => {
    const reference = run(FLEET, ['--sites', path.join(FLEET_DIR, 'sites.csv'), '--out', path.join(tmp, 'ref')], { TZ: 'UTC' });
    assert.equal(reference.status, 2, reference.stderr);
    const expected = await readFile(path.join(tmp, 'ref', 'screen.csv'), 'utf8');
    for (const [name, format] of Object.entries(formats)) {
      const dir = path.join(tmp, name.replace(/[^a-z0-9]/gi, '_'));
      await mkdir(dir);
      const sites = await rewrittenFleet(dir, format);
      for (const tz of ZONES) {
        const out = path.join(dir, `out-${tz.replace('/', '_')}`);
        const result = run(FLEET, ['--sites', sites, '--out', out], { TZ: tz });
        assert.equal(result.status, 2, `${name} TZ=${tz}: ${result.stderr}`);
        const csv = await readFile(path.join(out, 'screen.csv'), 'utf8');
        assert.equal(csv.replace(/[0-9a-f]{64}/g, ''), expected.replace(/[0-9a-f]{64}/g, ''), `${name} TZ=${tz} gives a different screen`);
      }
    }
  });
});

test('B1: readiness refuses `08:00 03-01-2026` with no zone on every machine zone', async () => {
  await withTmp(async (tmp) => {
    // The review's tzcli.mjs input: a 5 kW site, ten hourly 4 kWh readings on 1 March.
    const rows = Array.from({ length: 10 }, (_, h) => `${pad(8 + h)}:00 03-01-2026,${pad(9 + h)}:00 03-01-2026,4,4`);
    const csv = path.join(tmp, 'data.csv');
    await writeFile(csv, `window_start,window_end,generation_kwh,export_kwh\n${rows.join('\n')}\n`);
    const request = path.join(tmp, 'req.json');
    await writeFile(request, JSON.stringify({
      site: { capacity_kw: 5, commissioning_date: '2025-06-01T00:00:00Z', grid_connection_date: '2026-03-01T06:00:00Z', permit_reference: 'p', capacity_evidence_reference: 'c' },
      other_claims: [],
      claim: { basis: 'export', kwh: 40, period_start: '2026-03-01T00:00:00Z', period_end: '2026-03-02T00:00:00Z' },
      independent_records: [{ kind: 'bill', period_start: '2026-03-01T00:00:00Z', period_end: '2026-03-02T00:00:00Z', export_kwh: 40, generation_kwh: 40 }],
    }));
    for (const tz of [...ZONES, 'America/Los_Angeles']) {
      const out = path.join(tmp, `out-${tz.replace('/', '_')}`);
      const result = run(READINESS, ['--csv', csv, '--request', request, '--out', out], { TZ: tz });
      assert.equal(result.status, 1, `TZ=${tz}: expected a refusal, got exit ${result.status}\n${result.stdout}`);
      assert.match(result.stderr, /requires Z or an explicit UTC offset/, `TZ=${tz}`);
    }
  });
});

// --- B4 and B5: a check that compared nothing cannot clear a site ------------

/** Copy the example fleet into tmp; `transform(text, id)` may rewrite a file; `extra` adds [row, text] sites. */
async function fleetCopy(tmp, { transform = (text) => text, extra = [] } = {}) {
  const [header, ...rows] = (await readFile(path.join(FLEET_DIR, 'sites.csv'), 'utf8')).trim().split('\n');
  await mkdir(path.join(tmp, 'files'), { recursive: true });
  for (const row of rows) {
    const [id, , , , file] = row.split(',');
    await writeFile(path.join(tmp, file), transform(await readFile(path.join(FLEET_DIR, file), 'utf8'), id));
  }
  for (const [row, text] of extra) await writeFile(path.join(tmp, row[4]), text);
  const sites = path.join(tmp, 'sites.csv');
  await writeFile(sites, `${[header, ...rows, ...extra.map(([row]) => row.join(','))].join('\n')}\n`);
  return sites;
}

async function screen(tmp, sites, args = []) {
  const out = path.join(tmp, 'out');
  const result = run(FLEET, ['--sites', sites, '--out', out, ...args]);
  assert.ok([0, 2].includes(result.status), result.stderr);
  const json = JSON.parse(await readFile(path.join(out, 'screen.json'), 'utf8'));
  const report = await readFile(path.join(out, 'SCREEN_REPORT.md'), 'utf8');
  return { result, report, json, site: (id) => json.results.find((r) => r.site_id === id) };
}

const statusOf = (site, check) => site.checks.find((c) => c.id === check)?.status;

test('B4 (F6.b): an exact copy of a site beside its own cut-short file is held, not passed', async () => {
  await withTmp(async (tmp) => {
    const original = await readFile(path.join(FLEET_DIR, 'files/SITE-03.csv'), 'utf8');
    const sites = await fleetCopy(tmp, {
      transform: (text, id) => (id === 'SITE-03' ? `${text.trim().split('\n').slice(0, 40).join('\n')}\n` : text),
      extra: [[['SITE-99', '-33.700', '151.150', '3', 'files/SITE-99.csv', '10'], original]],
    });
    const { site } = await screen(tmp, sites);
    assert.equal(site('SITE-03').status, 'HOLD');
    assert.equal(site('SITE-99').status, 'HOLD', 'the copy compared nothing with its original, so it cannot pass');
    assert.equal(statusOf(site('SITE-99'), 'COPIED_SERIES'), 'HOLD');
  });
});

test('B4 control: an honest incomplete neighbour still does not hold the complete sites (example fleet)', async () => {
  await withTmp(async (tmp) => {
    const sites = await fleetCopy(tmp, { transform: (text, id) => (id === 'SITE-05' ? `${text.trim().split('\n').slice(0, 100).join('\n')}\n` : text) });
    const { site } = await screen(tmp, sites);
    assert.equal(site('SITE-05').status, 'HOLD');
    for (const id of ['SITE-01', 'SITE-03', 'SITE-06']) assert.equal(site(id).status, 'PASS', id);
  });
});

test('B5 (F7.d): every file cut to its first day does not pass REPEATED_DAYS on nothing compared', async () => {
  await withTmp(async (tmp) => {
    const sites = await fleetCopy(tmp, { transform: (text) => `${text.trim().split('\n').slice(0, 49).join('\n')}\n` });
    const { site, json } = await screen(tmp, sites);
    for (const result of json.results) {
      assert.notEqual(result.status, 'PASS', result.site_id);
      assert.notEqual(statusOf(result, 'REPEATED_DAYS'), 'PASS', result.site_id);
    }
    assert.ok(site('SITE-04').not_checked.some((text) => /REPEATED_DAYS/.test(text)));
  });
});

// --- B6: the report states every threshold beside its default ---------------

test('B6 (F1.a): thresholds 1e9 times looser are printed beside the defaults with a warning', async () => {
  await withTmp(async (tmp) => {
    const loose = path.join(tmp, 'loose.json');
    await writeFile(loose, JSON.stringify({ source: 'operator file', night_kwh_per_kw_per_day: 1e9, peer_ratio: 1e9, weather_ratio: null }));
    const { report, result, json } = await screen(tmp, path.join(FLEET_DIR, 'sites.csv'), ['--thresholds', loose]);
    for (const [key, value, fallback] of [['night_kwh_per_kw_per_day', '1000000000', '0.006579'], ['peer_ratio', '1000000000', '1.397'], ['min_peers', '10', '10']]) {
      const line = report.split('\n').find((l) => l.includes(`\`${key}\``));
      assert.ok(line, `${key} is in the report`);
      assert.ok(line.includes(value) && line.includes(fallback), `${key}: ${line}`);
    }
    assert.match(report, /weather_ratio.*not set/);
    assert.match(report, /night_kwh_per_kw_per_day is \S+ times looser than the default/);
    assert.match(report, /peer_ratio is \S+ times looser than the default/);
    assert.match(result.stderr, /looser than the default/);
    assert.equal(json.threshold_review.warnings.length, 2);
  });
});

test('B6 control: the default and a modestly calibrated threshold file give no warning', async () => {
  await withTmp(async (tmp) => {
    const calibrated = path.join(tmp, 'calibrated.json');
    await writeFile(calibrated, JSON.stringify({ source: 'own fleet', night_kwh_per_kw_per_day: 0.05, peer_ratio: 2.0, weather_ratio: null }));
    const custom = await screen(tmp, path.join(FLEET_DIR, 'sites.csv'), ['--thresholds', calibrated]);
    assert.doesNotMatch(custom.report, /looser than the default/);
    assert.equal(custom.json.threshold_review.warnings.length, 0);
    assert.match(custom.report, /`peer_ratio` \| 2 \| 1\.397/);
    await rm(path.join(tmp, 'out'), { recursive: true });
    const plain = await screen(tmp, path.join(FLEET_DIR, 'sites.csv'));
    assert.doesNotMatch(plain.report + plain.result.stderr, /looser than the default/);
  });
});

test('B6 follow-up (N6.a): peer_ratio 3.0 lets the +80% site pass, so the report and stderr warn', async () => {
  await withTmp(async (tmp) => {
    const loose = path.join(tmp, 'peer3.json');
    await writeFile(loose, JSON.stringify({ source: 'operator file', night_kwh_per_kw_per_day: 0.006579, peer_ratio: 3.0, weather_ratio: null }));
    const { report, result, json } = await screen(tmp, path.join(FLEET_DIR, 'sites.csv'), ['--thresholds', loose]);
    assert.match(report, /peer_ratio is \S+ times looser than the default/);
    assert.match(result.stderr, /peer_ratio is \S+ times looser than the default/);
    assert.equal(json.threshold_review.warnings.length, 1);
    assert.match(report, /`peer_ratio` \| 3 \| 1\.397 \| 1\.5x/);
  });
});
