import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { CONFIG_SCHEMA, convertCapture, sha256, utcMicros } from '../scripts/equipment/dc_bench_capture.mjs';

// Every source constructed in this file is a TEST_FIXTURE, never a physical observation.
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const EPOCH = Date.parse('2026-11-19T00:00:00Z');
const json = (value) => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const iso = (seconds) => new Date(EPOCH + seconds * 1000).toISOString();
function config() {
  return { schema: CONFIG_SCHEMA, capture_kind: 'TEST_FIXTURE', channel: 'source_dc',
    window: { start_utc: '2026-11-19T00:00:00Z', end_utc: '2026-11-19T00:03:00Z' },
    maximum_sample_gap_seconds: 1.5,
    primary: { device_id: 'fixture-ina228', logger_id: 'fixture-primary' },
    reference: { device_id: 'fixture-reference-dmm', logger_id: 'fixture-reference', shunt_resistance_ohms: 0.01,
      voltage_current_pairing: 'Constructed paired voltages for a software fixture; no instrument used.' },
    environment: { solar_panel_installed: false, battery_installed: false, utility_grid_connected: false } };
}
function fixture({ times = Array.from({ length: 181 }, (_, i) => i), signal = () => [24, 1], referenceSignal = signal, cfg = config() } = {}) {
  const stream = (role, sample) => Buffer.from(['timestamp_utc,voltage_v,' + (role === 'primary' ? 'current_a' : 'shunt_voltage_v'),
    ...times.map((at, index) => { const [voltage, current] = sample(index, at); return [iso(at), voltage,
      role === 'primary' ? current : current * cfg.reference.shunt_resistance_ohms].join(','); }), ''].join('\n'));
  return { primaryBytes: stream('primary', signal), referenceBytes: stream('reference', referenceSignal), configBytes: json(cfg) };
}
function sessionFor(input, overrides = {}) {
  const rows = input.primaryBytes.toString().trim().split('\n').slice(1);
  const primaryRegistersBytes = Buffer.from('{"TEST_FIXTURE":true,"raw_registers":"controlled test bytes"}\n');
  const session = { schema_version: 'hardware_splicer.ina228_capture.v1', status: 'COMPLETE',
    source_kind: 'register_fixture', capture_kind: 'TEST_FIXTURE', completed_samples: rows.length, requested_samples: rows.length,
    period_seconds: 1, first_sample_utc: rows[0].split(',')[0], last_sample_utc: rows.at(-1).split(',')[0],
    clock_synchronization_verified: false, clock_source_declared: 'Deterministic test clock',
    files: { 'samples.csv': { sha256: sha256(input.primaryBytes), bytes: input.primaryBytes.length },
      'registers.jsonl': { sha256: sha256(primaryRegistersBytes), bytes: primaryRegistersBytes.length } }, ...overrides };
  return { ...input, primaryRegistersBytes, primarySidecarBytes: json(session) };
}
function reviseSession(input, update) {
  const session = JSON.parse(input.primarySidecarBytes);
  update(session);
  return { ...input, primarySidecarBytes: json(session) };
}
function replaceRow(input, lineNumber, replacement) {
  const lines = input.primaryBytes.toString().trimEnd().split('\n');
  lines[lineNumber] = replacement(lines[lineNumber]);
  return { ...input, primaryBytes: Buffer.from(lines.join('\n') + '\n') };
}

test('constant sampled capture retains original bytes and produces three 60-second intervals', () => {
  const input = fixture();
  const result = convertCapture(input);
  assert.deepEqual(result.files['raw/primary.csv'], input.primaryBytes);
  assert.deepEqual(result.files['raw/reference.csv'], input.referenceBytes);
  assert.deepEqual(result.files['raw/station-config.json'], input.configBytes);
  assert.equal(result.conversion.input_source_sha256['raw/primary.csv'], sha256(input.primaryBytes));
  const primary = JSON.parse(result.files['captures/primary.json']);
  assert.equal(primary.readings.length, 3);
  assert.deepEqual(primary.readings.map((row) => [row.voltage_v, row.current_a, row.energy_wh]), [[24, 1, 0.4], [24, 1, 0.4], [24, 1, 0.4]]);
  assert.equal(result.conversion.primary.total_energy_wh, 1.2);
  assert.equal(result.receipt.decision, 'TEST_FIXTURE_STRUCTURALLY_INGESTED_NO_PHYSICAL_CLAIMS');
  assert.equal(result.receipt.original_vendor_exports_verified, false);
  assert.equal(result.receipt.physical_ready, false);
  assert.equal(result.receipt.spk_issuance_allowed, false);
  assert.equal(result.conversion.external_clock_verified, false);
});

test('declared external CSV remains pending independent verification', () => {
  const cfg = config(); cfg.capture_kind = 'DECLARED_BENCH_CAPTURE';
  const { receipt, conversion } = convertCapture(fixture({ cfg }));
  assert.equal(receipt.decision, 'DECLARED_CAPTURE_HASHED_PENDING_EXTERNAL_VERIFICATION');
  for (const flag of ['physical_ready', 'spk_issuance_allowed', 'independent_device_custody_verified', 'timebase_verified_against_external_clock']) assert.equal(receipt[flag], false);
  assert.equal(conversion.primary_session.recognized, false);
  assert.equal(conversion.source_authenticated, false);
});

test('energy integrates instantaneous V*I instead of multiplying separate averages', () => {
  const { files, conversion } = convertCapture(fixture({ signal: (index) => index % 2 ? [28, 1] : [20, 2] }));
  const readings = JSON.parse(files['captures/primary.json']).readings;
  assert.ok(Math.abs(conversion.primary.total_energy_wh - 1.7) < 2e-12);
  for (const row of readings) {
    assert.equal(row.voltage_v, 24); assert.equal(row.current_a, 1.5);
    assert.ok(Math.abs(row.energy_wh - 34 / 60) < 1e-12);
    assert.notEqual(row.energy_wh, row.voltage_v * row.current_a / 60);
  }
});

test('boundary clipping interpolates sampled power and records each interpolation span', () => {
  const times = Array.from({ length: 182 }, (_, i) => i - 0.5);
  const result = convertCapture(fixture({ times, signal: (index) => index % 2 ? [28, 1] : [20, 2] }));
  assert.ok(Math.abs(result.conversion.primary.total_energy_wh - 1.7) < 2e-12);
  const boundaries = result.conversion.primary.boundary_interpolations;
  assert.equal(boundaries.length, 4);
  assert.deepEqual(boundaries.map((boundary) => boundary.bracketing_span_seconds), [1, 1, 1, 1]);
  assert.equal(boundaries[0].at_utc, '2026-11-19T00:00:00Z');
  assert.equal(boundaries.at(-1).at_utc, '2026-11-19T00:03:00Z');
});

test('realistic fractional jitter is integrated without invented alignment or sample filling', () => {
  const times = Array.from({ length: 183 }, (_, i) => i - 1 + 0.25 + (i % 2 ? 0.12 : 0));
  const result = convertCapture(fixture({ times }));
  assert.equal(result.conversion.primary.samples, 183);
  assert.equal(result.conversion.primary.total_energy_wh, 1.2);
  assert.equal(result.conversion.primary.boundary_interpolations.length, 4);
  assert.equal(result.receipt.timebase_verified_against_external_clock, false);
});

test('UTC microseconds are exact and dates require valid explicit UTC', () => {
  assert.equal(utcMicros('2026-11-19T00:00:00.123456Z') - utcMicros('2026-11-19T00:00:00Z'), 123456);
  assert.equal(utcMicros('2026-11-19T00:00:00+00:00'), utcMicros('2026-11-19T00:00:00Z'));
  for (const value of ['2026-02-30T00:00:00Z', '2026-11-19T00:00:00', '2026-11-19T00:00:00.1234567Z', '2026-11-19T01:00:00+01:00']) assert.throws(() => utcMicros(value));
});

test('both ends need measured coverage; the bridge never extrapolates', () => {
  assert.throws(() => convertCapture(fixture({ times: Array.from({ length: 180 }, (_, i) => i + 1) })), /coverage bracketing/);
  assert.throws(() => convertCapture(fixture({ times: Array.from({ length: 180 }, (_, i) => i) })), /coverage bracketing/);
});

test('missing samples, repeated timestamps, and backwards clocks reject', () => {
  assert.throws(() => convertCapture(fixture({ times: Array.from({ length: 181 }, (_, i) => i).filter((i) => i !== 90) })), /maximum gap/);
  assert.throws(() => convertCapture(replaceRow(fixture(), 91, () => `${iso(89)},24,1`)), /repeats a timestamp/);
  assert.throws(() => convertCapture(replaceRow(fixture(), 91, () => `${iso(88)},24,1`)), /clock backward/);
});

test('missing/nonfinite/nonnumeric and negative values are rejected rather than defaulted', () => {
  for (const value of ['', 'NaN', 'Infinity', '1e999', 'false', '1junk', '-0.1']) {
    assert.throws(() => convertCapture(replaceRow(fixture(), 90, () => `${iso(89)},24,${value}`)), /nonnumeric|finite and nonnegative/);
  }
});

test('known zero readings remain zero and are accepted', () => {
  const result = convertCapture(fixture({ signal: () => [24, 0] }));
  assert.equal(result.conversion.primary.total_energy_wh, 0);
  assert.equal(result.conversion.reference.total_energy_wh, 0);
  assert.equal(JSON.parse(result.files['captures/primary.json']).readings[0].current_a, 0);
});

test('voltage/current/power envelope is checked at each sample, not only averages', () => {
  for (const signal of [() => [37, 1], () => [1, 11], () => [24, 6]]) assert.throws(() => convertCapture(fixture({ signal })), /36 V \/ 10 A \/ 132 W/);
});

test('reference current is explicitly converted using the declared shunt resistance', () => {
  const cfg = config(); cfg.reference.shunt_resistance_ohms = 0.02;
  const result = convertCapture(fixture({ cfg }));
  assert.equal(result.conversion.algorithm.reference_shunt_resistance_ohms, 0.02);
  assert.equal(result.conversion.reference.total_energy_wh, 1.2);
  assert.match(result.files['raw/reference.csv'].toString(), /,24,0\.02\n/);
  for (const resistance of [0, -0.01, '0.01']) { cfg.reference.shunt_resistance_ohms = resistance; assert.throws(() => convertCapture(fixture({ cfg })), /resistance/); }
});

test('large raw shunt voltages cannot be hidden by a large declared resistance', () => {
  const cfg = config(); cfg.reference.shunt_resistance_ohms = 1000;
  assert.throws(() => convertCapture(fixture({ cfg })), /raw shunt voltage exceeds/);
});

test('configuration rejects shared identities, external installations, and short windows', () => {
  const mutations = [
    (c) => { c.primary.device_id = c.reference.device_id; },
    (c) => { c.primary.logger_id = c.reference.logger_id; },
    (c) => { c.environment.solar_panel_installed = true; },
    (c) => { c.environment.battery_installed = true; },
    (c) => { c.environment.utility_grid_connected = true; },
    (c) => { c.channel = 'solar_generation'; },
    (c) => { c.window.end_utc = '2026-11-19T00:02:00Z'; },
    (c) => { c.physical_ready = true; },
  ];
  for (const mutate of mutations) { const cfg = config(); mutate(cfg); assert.throws(() => convertCapture(fixture({ cfg })), /DC_CAPTURE_REJECTED/); }
});

test('identical original source bytes are rejected before role normalization', () => {
  const input = fixture();
  assert.throws(() => convertCapture({ ...input, referenceBytes: input.primaryBytes }), /same original bytes/);
});

test('valid HS fixture session binds CSV and optional raw registers without adding physical authority', () => {
  const input = sessionFor(fixture());
  const result = convertCapture(input);
  assert.equal(result.conversion.primary_session.recognized, true);
  assert.equal(result.conversion.primary_session.original_csv_hash_verified, true);
  assert.equal(result.conversion.primary_session.raw_register_file_supplied_and_hash_verified, true);
  assert.deepEqual(result.files['raw/primary-sidecar.json'], input.primarySidecarBytes);
  assert.deepEqual(result.files['raw/primary-registers.jsonl'], input.primaryRegistersBytes);
  assert.equal(result.receipt.physical_ready, false);
  assert.equal(result.conversion.primary_session.source_authenticated, false);
});

test('recognized HS fixture cannot be relabeled as a declared physical capture', () => {
  const input = sessionFor(fixture());
  const cfg = JSON.parse(input.configBytes); cfg.capture_kind = 'DECLARED_BENCH_CAPTURE';
  assert.throws(() => convertCapture({ ...input, configBytes: json(cfg) }), /cannot be promoted/);
  assert.throws(() => convertCapture(reviseSession(input, (s) => { s.capture_kind = 'DECLARED_BENCH_CAPTURE'; })), /source_kind and capture_kind disagree/);
});

test('failed/incomplete sessions and original CSV/register hash mismatches reject', () => {
  const input = sessionFor(fixture());
  for (const status of ['FAILED', 'STARTING']) assert.throws(() => convertCapture(reviseSession(input, (s) => { s.status = status; })), /did not complete/);
  assert.throws(() => convertCapture(reviseSession(input, (s) => { s.files['samples.csv'].sha256 = '0'.repeat(64); })), /samples.csv hash/);
  assert.throws(() => convertCapture(reviseSession(input, (s) => { s.files['samples.csv'].bytes++; })), /byte length/);
  assert.throws(() => convertCapture({ ...input, primaryRegistersBytes: Buffer.from('different registers\n') }), /registers.jsonl hash/);
  assert.throws(() => convertCapture(reviseSession(input, (s) => { delete s.files['registers.jsonl']; })), /registers.jsonl digest/);
});

test('known session count and timestamp contradictions reject', () => {
  const input = sessionFor(fixture());
  assert.throws(() => convertCapture(reviseSession(input, (s) => { s.completed_samples--; })), /sample counts/);
  assert.throws(() => convertCapture(reviseSession(input, (s) => { s.requested_samples++; })), /sample counts/);
  assert.throws(() => convertCapture(reviseSession(input, (s) => { s.first_sample_utc = iso(1); })), /timestamps disagree/);
  assert.throws(() => convertCapture(reviseSession(input, (s) => { s.last_sample_utc = iso(179); })), /timestamps disagree/);
});

test('reference native export cannot duplicate primary CSV, session, or raw register bytes', () => {
  const input = sessionFor(fixture());
  for (const referenceNativeBytes of [input.primaryBytes, input.primarySidecarBytes, input.primaryRegistersBytes]) {
    assert.throws(() => convertCapture({ ...input, referenceNativeBytes }), /duplicates original primary-path bytes/);
  }
  const withoutRegisters = { ...input }; delete withoutRegisters.primaryRegistersBytes;
  assert.throws(() => convertCapture({ ...withoutRegisters, referenceNativeBytes: input.primaryRegistersBytes }), /duplicates original primary-path bytes/);
});

test('unrecognized external sidecars are retained without an origin-verification claim', () => {
  const primarySidecarBytes = json({ schema: 'external.instrument.export.v1', note: 'User-supplied metadata' });
  const result = convertCapture({ ...fixture(), primarySidecarBytes });
  assert.deepEqual(result.files['raw/primary-sidecar.json'], primarySidecarBytes);
  assert.equal(result.conversion.primary_session.recognized, false);
  assert.equal(result.conversion.primary_session.source_authenticated, false);
});

test('cross-path discrepancy is an engineering warning, not a calibration decision', () => {
  const result = convertCapture(fixture({ referenceSignal: () => [24, 1.1] }));
  assert.equal(result.receipt.channel_diagnostics.source_dc.diagnostic_disagreement_windows, 3);
  assert.equal(result.receipt.diagnostic_warnings.length, 1);
  assert.equal(result.receipt.calibration_documents_content_verified, false);
});

test('finite CLI writes retained sources, invokes unmodified intake, and refuses output overwrite and same path', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'pl-dc-capture-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const input = sessionFor(fixture());
  const filenames = { primaryBytes: 'primary.csv', referenceBytes: 'reference.csv', configBytes: 'config.json',
    primarySidecarBytes: 'session.json', primaryRegistersBytes: 'registers.jsonl' };
  await Promise.all(Object.entries(filenames).map(([key, name]) => writeFile(path.join(directory, name), input[key])));
  const command = path.join(ROOT, 'scripts/equipment/dc_bench_capture.mjs');
  const args = [command, '--primary', path.join(directory, 'primary.csv'), '--reference', path.join(directory, 'reference.csv'),
    '--config', path.join(directory, 'config.json'), '--primary-sidecar', path.join(directory, 'session.json'),
    '--primary-registers', path.join(directory, 'registers.jsonl'), '--out', path.join(directory, 'bundle')];
  const run = () => spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  const result = run(); assert.equal(result.status, 0, result.stderr);
  const summary = JSON.parse(result.stdout);
  assert.equal(summary.intervals, 3); assert.equal(summary.primary_total_wh, 1.2);
  const receipt = JSON.parse(await readFile(summary.receipt));
  assert.equal(receipt.evidence_root_sha256, summary.evidence_root_sha256);
  assert.equal(receipt.physical_ready, false);
  assert.deepEqual(await readFile(path.join(directory, 'bundle/raw/primary-registers.jsonl')), input.primaryRegistersBytes);
  assert.notEqual(run().status, 0);
  const alias = path.join(directory, 'primary-alias.csv'); await symlink(path.join(directory, 'primary.csv'), alias);
  args[args.indexOf('--reference') + 1] = alias;
  const duplicate = run(); assert.notEqual(duplicate.status, 0); assert.match(duplicate.stderr, /same original source path/);
});
