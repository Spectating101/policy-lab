// Command-line tests for the v0.1 release-candidate must-fix items (stack review
// 2026-11-13). Each one tries to get a bad input through, or to pay on a non-pass.
const assert = require('node:assert/strict');
const { generateKeyPairSync, sign } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { mkdtemp, mkdir, readFile, readdir, rm, writeFile } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const READINESS = path.join(ROOT, 'scripts/policy_lab_readiness.mjs');
const FLEET = path.join(ROOT, 'scripts/policy_lab_fleet_screen.mjs');
const CSV = path.join(ROOT, 'examples/readiness/fictional-rooftop-2026-03-01.csv');
const READY = path.join(ROOT, 'examples/readiness/request-self-use-ready.json');
const PROBLEMS = path.join(ROOT, 'examples/readiness/request-token-mint-problems.json');
const FLEET_DIR = path.join(ROOT, 'docs/examples/fleet_screen');

const run = (script, args, env = {}) => spawnSync(process.execPath, [script, ...args], {
  cwd: ROOT, encoding: 'utf8', timeout: 60_000, maxBuffer: 4e6, env: { ...process.env, ...env },
});

async function withTmp(fn) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'policy-lab-must-fix-'));
  try { return await fn(tmp); } finally { await rm(tmp, { recursive: true, force: true }); }
}

async function writeRequest(tmp, change) {
  const request = JSON.parse(await readFile(READY, 'utf8'));
  change(request);
  const file = path.join(tmp, 'request.json');
  await writeFile(file, JSON.stringify(request));
  return file;
}

/** A sites.csv in tmp that points at a subset of the example fleet's files. */
async function fleetSubset(tmp, keep, transformFile = null) {
  const [header, ...rows] = (await readFile(path.join(FLEET_DIR, 'sites.csv'), 'utf8')).trim().split('\n');
  const lines = [header];
  await mkdir(path.join(tmp, 'files'), { recursive: true });
  for (const row of rows) {
    const cells = row.split(',');
    if (!keep(cells[0])) continue;
    const text = await readFile(path.join(FLEET_DIR, cells[4]), 'utf8');
    await writeFile(path.join(tmp, cells[4]), transformFile ? transformFile(text) : text);
    lines.push(row);
  }
  const sites = path.join(tmp, 'sites.csv');
  await writeFile(sites, `${lines.join('\n')}\n`);
  return sites;
}

const PLANTED = new Set(['SITE-02', 'SITE-04', 'SITE-07', 'SITE-10', 'SITE-13']);

// --- M7: the exit code carries the result -----------------------------------

test('M7: readiness exits 0 only when the claim is ready', async () => {
  await withTmp(async (tmp) => {
    const ready = run(READINESS, ['--csv', CSV, '--request', READY]);
    assert.match(ready.stdout, /Result: Pass/);
    assert.equal(ready.status, 0, ready.stderr);

    const blocked = run(READINESS, ['--csv', CSV, '--request', PROBLEMS, '--out', path.join(tmp, 'blocked')]);
    assert.match(blocked.stdout, /Result: Blocked/);
    assert.equal(blocked.status, 2, 'a blocked claim must not look like success to `readiness && pay`');
    assert.equal(JSON.parse(await readFile(path.join(tmp, 'blocked', 'readiness.json'), 'utf8')).status, 'BLOCK', 'the report is still written');

    const noRecord = await writeRequest(tmp, (request) => { request.independent_records = []; });
    const missing = run(READINESS, ['--csv', CSV, '--request', noRecord]);
    assert.match(missing.stdout, /Result: Missing evidence/);
    assert.equal(missing.status, 3);

    const broken = run(READINESS, ['--csv', path.join(tmp, 'absent.csv'), '--request', READY]);
    assert.equal(broken.status, 1, 'a command that could not run is distinct from a result');
  });
});

test('M7: the fleet screen exits 2 when any site is held and 0 when none is', async () => {
  await withTmp(async (tmp) => {
    const held = run(FLEET, ['--sites', path.join(FLEET_DIR, 'sites.csv'), '--out', path.join(tmp, 'held')]);
    assert.match(held.stdout, /5 held/);
    assert.equal(held.status, 2, held.stderr);
    assert.match(await readFile(path.join(tmp, 'held', 'SCREEN_REPORT.md'), 'utf8'), /5 held for review/, 'the report is still written');

    const cleanSites = await fleetSubset(tmp, (id) => !PLANTED.has(id));
    const clean = run(FLEET, ['--sites', cleanSites, '--out', path.join(tmp, 'clean'), '--min-peers', '5']);
    assert.match(clean.stdout, /9 sites, 0 held/);
    assert.equal(clean.status, 0, clean.stderr + clean.stdout);

    const calibrate = run(FLEET, ['--sites', path.join(FLEET_DIR, 'sites.csv'), '--out', path.join(tmp, 'cal'), '--calibrate']);
    assert.equal(calibrate.status, 0, calibrate.stderr);
  });
});

// --- H3: the claimant's tolerance ------------------------------------------

test('H3: a request cannot raise record_tolerance past the cap', async () => {
  await withTmp(async (tmp) => {
    const request = await writeRequest(tmp, (r) => { r.record_tolerance = 1000; r.independent_records[0].export_kwh = 1.52; });
    const result = run(READINESS, ['--csv', CSV, '--request', request]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /record_tolerance must be at most 0\.1/);
    assert.doesNotMatch(result.stdout, /Result: Pass/);
  });
});

test('H3: with a signed record the claimant request does not set the tolerance', async () => {
  await withTmp(async (tmp) => {
    // The signed record says 14.0 kWh exported; the file says 15.2 (8.6% more). The
    // request asks for a 10% tolerance, which would hide the difference.
    const request = await writeRequest(tmp, (r) => { r.record_tolerance = 0.1; });
    const record = Buffer.from(`${JSON.stringify({
      schema: 'policylab.signed_reviewer_records.v1',
      issuer_id: 'fictional-reviewer-for-test-only',
      site_id: 'S-DEMO-1',
      records: [{ kind: 'signed_reviewer_register', period_start: '2026-03-01T00:00:00+08:00', period_end: '2026-03-02T00:00:00+08:00',
        export_kwh: 14.0, generation_kwh: 26.1, import_kwh: 6.8 }],
    })}\n`);
    const keys = generateKeyPairSync('ed25519');
    await writeFile(path.join(tmp, 'record.json'), record);
    await writeFile(path.join(tmp, 'record.sig'), `${sign(null, record, keys.privateKey).toString('base64')}\n`);
    await writeFile(path.join(tmp, 'key.pem'), keys.publicKey.export({ format: 'pem', type: 'spki' }));
    const out = path.join(tmp, 'out');
    const result = run(READINESS, ['--csv', CSV, '--request', request, '--out', out,
      '--signed-record', path.join(tmp, 'record.json'), '--signature', path.join(tmp, 'record.sig'), '--trusted-key', path.join(tmp, 'key.pem')]);
    const json = JSON.parse(await readFile(path.join(out, 'readiness.json'), 'utf8'));
    const check = json.checks.find((item) => item.id === 'MATCHES_INDEPENDENT_RECORD');
    assert.equal(check.tolerance, 0.05);
    assert.equal(check.status, 'BLOCK');
    assert.equal(result.status, 2);
  });
});

// --- H5: zero-duration readings through the real CSV reader -----------------

test('H5: a start = end row holding 5,000 kWh does not pass the physical check', async () => {
  await withTmp(async (tmp) => {
    const csv = path.join(tmp, 'file.csv');
    await writeFile(csv, `${(await readFile(CSV, 'utf8')).trimEnd()}\n2026-03-01T20:00:00+08:00,2026-03-01T20:00:00+08:00,5000,0,5000,M-DEMO-1,S-DEMO-1\n`);
    const request = await writeRequest(tmp, (r) => {
      r.claim = { basis: 'export', kwh: 5015.2 };
      r.other_claims = [];
      r.independent_records = [{ kind: 'bill written to match', period_start: '2026-03-01T00:00:00+08:00', period_end: '2026-03-02T00:00:00+08:00', export_kwh: 5015.2 }];
    });
    const out = path.join(tmp, 'out');
    const result = run(READINESS, ['--csv', csv, '--request', request, '--out', out]);
    const json = JSON.parse(await readFile(path.join(out, 'readiness.json'), 'utf8'));
    assert.equal(json.checks.find((item) => item.id === 'PHYSICALLY_POSSIBLE').status, 'BLOCK');
    assert.equal(json.status, 'BLOCK');
    assert.equal(result.status, 2);
  });
});

// --- H8 / M3 / M5: nothing is cleared on a check that did not run -----------

test('H8: the example fleet summed to daily totals clears no site', async () => {
  await withTmp(async (tmp) => {
    const daily = (text) => {
      const totals = new Map();
      for (const line of text.trim().split('\n').slice(1)) {
        const [start, , kwh] = line.split(',');
        const day = new Date(Date.parse(start) + 10 * 3_600_000).toISOString().slice(0, 10);
        totals.set(day, (totals.get(day) ?? 0) + Number(kwh));
      }
      return `window_start,generation_kwh\n${[...totals].map(([day, kwh]) => `${day}T00:00:00+10:00,${kwh.toFixed(3)}`).join('\n')}\n`;
    };
    const sites = await fleetSubset(tmp, () => true, daily);
    const out = path.join(tmp, 'out');
    const result = run(FLEET, ['--sites', sites, '--out', out]);
    const { results } = JSON.parse(await readFile(path.join(out, 'screen.json'), 'utf8'));
    assert.equal(results.length, 14);
    assert.deepEqual(results.filter((r) => r.status !== 'HOLD').map((r) => r.site_id), [], 'no site is cleared on daily totals');
    assert.equal(result.status, 2);
  });
});

test('M3: a five-site fleet does not show a plain PASS in screen.csv while the peer check is off', async () => {
  await withTmp(async (tmp) => {
    const five = new Set(['SITE-01', 'SITE-03', 'SITE-05', 'SITE-06', 'SITE-13']);
    const sites = await fleetSubset(tmp, (id) => five.has(id));
    const out = path.join(tmp, 'out');
    const result = run(FLEET, ['--sites', sites, '--out', out]);
    const [header, ...rows] = (await readFile(path.join(out, 'screen.csv'), 'utf8')).trim().split('\n');
    assert.deepEqual(header.split(',').slice(0, 5), ['site_id', 'status', 'total_kwh', 'whole_days', 'reasons'], 'existing columns keep their positions');
    assert.ok(header.split(',').includes('could_not_check'));
    assert.ok(header.split(',').includes('checks_not_run'));
    const inflated = rows.find((row) => row.startsWith('SITE-13,'));
    assert.match(inflated, /^SITE-13,HOLD,/);
    assert.match(inflated, /PEER_YIELD/);
    assert.equal(rows.filter((row) => /^SITE-\d+,PASS,/.test(row)).length, 0);
    assert.match(result.stdout, /5 sites, 5 held/);
    assert.match(result.stdout, /could not be checked/);
    assert.equal(result.status, 2);
  });
});

test('M5: a thresholds file with nulls is refused, and an unused --weather file is reported', async () => {
  await withTmp(async (tmp) => {
    const nulls = path.join(tmp, 'thresholds.json');
    await writeFile(nulls, JSON.stringify({ source: 'edited', night_kwh_per_kw_per_day: null, peer_ratio: null, weather_ratio: null }));
    const refused = run(FLEET, ['--sites', path.join(FLEET_DIR, 'sites.csv'), '--out', path.join(tmp, 'nulls'), '--thresholds', nulls]);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /thresholds/);
    assert.deepEqual(await readdir(path.join(tmp, 'nulls')).catch(() => []), [], 'no screen output is written from a broken thresholds file');

    const weather = path.join(tmp, 'irradiance.json');
    await writeFile(weather, JSON.stringify({ '-33.5,151.5': {} }));
    const out = path.join(tmp, 'weather');
    const result = run(FLEET, ['--sites', path.join(FLEET_DIR, 'sites.csv'), '--out', out, '--weather', weather]);
    assert.match(result.stdout, /not run: WEATHER_YIELD/i);
    const rows = (await readFile(path.join(out, 'screen.csv'), 'utf8')).trim().split('\n').slice(1);
    assert.ok(rows.every((row) => /WEATHER_YIELD/.test(row)), 'every row names the check that did not run');
    assert.match(await readFile(path.join(out, 'SCREEN_REPORT.md'), 'utf8'), /## Checks that did not run[\s\S]*WEATHER_YIELD/);
  });
});

// --- M6: results do not depend on the machine's time zone -------------------

test('M6: fleet files without a time zone are refused in every machine time zone', async () => {
  await withTmp(async (tmp) => {
    const strip = (text) => text.replaceAll('.000Z', '');
    const sites = await fleetSubset(tmp, () => true, strip);
    for (const TZ of ['UTC', 'Australia/Sydney']) {
      const result = run(FLEET, ['--sites', sites, '--out', path.join(tmp, `out-${TZ.replace('/', '-')}`)], { TZ });
      assert.equal(result.status, 1, `${TZ}: ${result.stdout}`);
      assert.match(result.stderr, /requires Z or an explicit UTC offset/);
    }
  });
});
