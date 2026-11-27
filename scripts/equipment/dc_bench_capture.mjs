#!/usr/bin/env node
/** Finite DC acquisition-file bridge. No instrument transport or physical authorization. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';
import { inspectOfflineEvidence } from '../energy_reference_v3/intake_core.mjs';

export const CONFIG_SCHEMA = 'policylab.dc_bench_capture_config.v1';
export const CONVERSION_SCHEMA = 'policylab.dc_bench_sample_conversion.v1';
export const VERSION = '1.0.0';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const UPSTREAM_COMMIT = '9c2e103540662c7a9a6f9a0827e4964c1d01d46d';
const PINS = Object.freeze({
  'scripts/energy_reference_v3/intake_core.mjs': '5b9fd7ea6267f590600e1d8345da49ef5bdcdd25fc0bcc94b9802bae15e6d09b',
  'scripts/energy_reference_v3/intake.mjs': '656eb23e692ddd1d6811bb267fdb451aca736a40022d6734ef084e1d6bbde14d',
  'docs/product/energy_reference_v3/FROZEN_PROTOCOL.json': 'cc81825c7c2b86745df060898c230bb3af9c3f54ddcb7b5cd7800db0c459202d',
});
const MAX_BYTES = 1048576;
const ensure = (condition, message) => { if (!condition) throw new Error(`DC_CAPTURE_REJECTED: ${message}`); };
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const jsonBytes = (value) => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const record = (value) => value && typeof value === 'object' && !Array.isArray(value);
const boundedBytes = (value, label) => ensure(Buffer.isBuffer(value) && value.length > 0 && value.length <= MAX_BYTES,
  `${label} must contain 1 to ${MAX_BYTES} bytes.`);
function exactKeys(value, keys, label) {
  ensure(record(value) && JSON.stringify(Object.keys(value).sort()) === JSON.stringify([...keys].sort()), `${label} has missing or unsupported fields.`);
}
function finiteJson(value) {
  if (typeof value === 'number') ensure(Number.isFinite(value), 'Nonfinite JSON number.');
  if (value && typeof value === 'object') for (const item of Object.values(value)) finiteJson(item);
}

/** UTC microseconds preserve ordinary instrument precision without rounding timestamps. */
export function utcMicros(text, label = 'timestamp') {
  ensure(typeof text === 'string', `${label} must be a UTC string.`);
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00:00)$/.exec(text);
  ensure(match, `${label} needs explicit UTC and at most six fractional digits.`);
  const millis = Date.parse(match[1] + 'Z');
  ensure(Number.isFinite(millis) && new Date(millis).toISOString() === match[1] + '.000Z', `${label} is not a real UTC timestamp.`);
  const micros = millis * 1000 + Number((match[2] ?? '').padEnd(6, '0'));
  ensure(Number.isSafeInteger(micros), `${label} exceeds the exact microsecond range.`);
  return micros;
}
const utcSeconds = (micros) => new Date(micros / 1000).toISOString().replace('.000Z', 'Z');

export function validateConfig(bytes) {
  boundedBytes(bytes, 'Configuration');
  const config = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  finiteJson(config);
  exactKeys(config, ['schema', 'capture_kind', 'channel', 'window', 'maximum_sample_gap_seconds', 'primary', 'reference', 'environment'], 'Configuration');
  ensure(config.schema === CONFIG_SCHEMA, 'Unsupported capture configuration schema.');
  ensure(['TEST_FIXTURE', 'DECLARED_BENCH_CAPTURE'].includes(config.capture_kind), 'Declare TEST_FIXTURE or DECLARED_BENCH_CAPTURE.');
  ensure(['source_dc', 'load_dc'].includes(config.channel), 'Only isolated source_dc or load_dc is supported.');
  exactKeys(config.environment, ['solar_panel_installed', 'battery_installed', 'utility_grid_connected'], 'Environment');
  ensure(Object.values(config.environment).every((item) => item === false), 'Only an isolated no-solar/no-battery/no-grid bench is supported.');
  exactKeys(config.window, ['start_utc', 'end_utc'], 'Requested window');
  const start = utcMicros(config.window.start_utc, 'window start');
  const end = utcMicros(config.window.end_utc, 'window end');
  ensure(start % 1000000 === 0 && end % 1000000 === 0, 'Requested window boundaries must be whole UTC seconds.');
  const duration = end - start;
  ensure(duration >= 180000000 && duration <= 86400000000 && duration % 60000000 === 0,
    'Request 3 to 1440 complete contiguous 60-second intervals.');
  ensure(finite(config.maximum_sample_gap_seconds) && config.maximum_sample_gap_seconds > 0
    && config.maximum_sample_gap_seconds <= 60, 'Declare a maximum sample gap greater than zero and at most 60 seconds.');
  exactKeys(config.primary, ['device_id', 'logger_id'], 'Primary path');
  exactKeys(config.reference, ['device_id', 'logger_id', 'shunt_resistance_ohms', 'voltage_current_pairing'], 'Reference path');
  for (const role of ['primary', 'reference']) for (const field of ['device_id', 'logger_id']) {
    ensure(typeof config[role][field] === 'string' && /^[A-Za-z0-9_-]{3,80}$/.test(config[role][field]), `${role} ${field} is invalid.`);
  }
  ensure(config.primary.device_id !== config.reference.device_id && config.primary.logger_id !== config.reference.logger_id,
    'Primary and reference must declare distinct devices and loggers.');
  ensure(finite(config.reference.shunt_resistance_ohms) && config.reference.shunt_resistance_ohms > 0,
    'Reference shunt resistance must be an explicitly declared positive number in ohms.');
  ensure(typeof config.reference.voltage_current_pairing === 'string' && config.reference.voltage_current_pairing.trim().length > 0
    && config.reference.voltage_current_pairing.length <= 500, 'Describe how the reference bus and shunt voltages are paired in time.');
  return { config, start, end };
}

function cells(line, number) {
  return line.split(',').map((cell) => {
    const value = cell.trim();
    ensure(!value.includes('"') || /^"[^"\r\n]*"$/.test(value), `CSV row ${number} contains unsupported quoting.`);
    return value.startsWith('"') ? value.slice(1, -1) : value;
  });
}
function numeric(value, label) {
  ensure(typeof value === 'string' && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value), `${label} is missing or nonnumeric.`);
  const number = Number(value);
  ensure(Number.isFinite(number) && number >= 0, `${label} must be finite and nonnegative.`);
  return number;
}

/** No resampling, missing-value fill, sorting, or clock correction is performed. */
export function parseSamples(bytes, role, config) {
  boundedBytes(bytes, `${role} CSV`);
  const lines = new TextDecoder('utf-8', { fatal: true }).decode(bytes).split(/\r\n|\n|\r/);
  while (lines.length && lines.at(-1) === '') lines.pop();
  ensure(lines.length >= 3, `${role} needs a header and at least two measured samples.`);
  const columns = cells(lines[0], 1);
  const currentField = role === 'primary' ? 'current_a' : 'shunt_voltage_v';
  const expected = ['timestamp_utc', 'voltage_v', currentField];
  ensure(columns.length === 3 && new Set(columns).size === 3 && expected.every((field) => columns.includes(field)),
    `${role} CSV must contain exactly ${expected.join(',')}.`);
  let previous = null;
  const samples = lines.slice(1).map((line, index) => {
    const row = index + 2;
    const fields = cells(line, row);
    ensure(fields.length === 3, `${role} CSV row ${row} must contain three complete fields.`);
    const get = (name) => fields[columns.indexOf(name)];
    const at = utcMicros(get('timestamp_utc'), `${role} row ${row} timestamp`);
    if (previous !== null) {
      ensure(at > previous, `${role} row ${row} repeats a timestamp or moves its clock backward.`);
      ensure(at - previous <= config.maximum_sample_gap_seconds * 1000000,
        `${role} row ${row} exceeds the declared maximum gap; missing samples or a clock jump cannot be filled.`);
    }
    previous = at;
    const voltage = numeric(get('voltage_v'), `${role} row ${row} voltage_v`);
    const rawCurrent = numeric(get(currentField), `${role} row ${row} ${currentField}`);
    ensure(role === 'primary' || rawCurrent <= 36, `${role} row ${row} raw shunt voltage exceeds the isolated 36 V envelope.`);
    const current = role === 'primary' ? rawCurrent : rawCurrent / config.reference.shunt_resistance_ohms;
    const power = voltage * current;
    ensure(Number.isFinite(current) && Number.isFinite(power) && voltage <= 36 && current <= 10 && power <= 132,
      `${role} row ${row} is outside the receiver's 36 V / 10 A / 132 W diagnostic envelope.`);
    return { at, voltage, current, power };
  });
  return samples;
}

/** Integrate sample powers. Boundary interpolation uses power, not interpolated V times I. */
export function integrateSamples(samples, start, end, channel, role) {
  ensure(samples[0].at <= start && samples.at(-1).at >= end,
    `${role} lacks measured coverage bracketing the complete requested window; extrapolation is forbidden.`);
  const readings = [];
  const boundaries = new Map();
  let segment = 0;
  while (samples[segment + 1].at <= start) segment++;
  for (let window = start; window < end; window += 60000000) {
    const stop = window + 60000000;
    let position = window;
    let voltageSeconds = 0;
    let currentSeconds = 0;
    let powerSeconds = 0;
    const atValue = (a, b, at, key) => a[key] + (b[key] - a[key]) * ((at - a.at) / (b.at - a.at));
    while (position < stop) {
      while (samples[segment + 1].at <= position) segment++;
      const a = samples[segment], b = samples[segment + 1];
      const right = Math.min(stop, b.at);
      const seconds = (right - position) / 1000000;
      ensure(seconds > 0, 'Integration encountered an uncovered or zero-length segment.');
      for (const boundary of [position, right]) {
        if ((boundary - start) % 60000000 === 0 && boundary > a.at && boundary < b.at) {
          boundaries.set(boundary, { at_utc: utcSeconds(boundary), bracketing_span_seconds: (b.at - a.at) / 1000000 });
        }
      }
      voltageSeconds += (atValue(a, b, position, 'voltage') + atValue(a, b, right, 'voltage')) * 0.5 * seconds;
      currentSeconds += (atValue(a, b, position, 'current') + atValue(a, b, right, 'current')) * 0.5 * seconds;
      powerSeconds += (atValue(a, b, position, 'power') + atValue(a, b, right, 'power')) * 0.5 * seconds;
      position = right;
    }
    readings.push({ start_utc: utcSeconds(window), end_utc: utcSeconds(stop),
      voltage_v: Number((voltageSeconds / 60).toFixed(12)), current_a: Number((currentSeconds / 60).toFixed(12)),
      energy_wh: Number((powerSeconds / 3600).toFixed(12)) });
  }
  return { capture: { schema: 'policylab.plrs6_interval_capture.v1', channel, role, readings },
    statistics: { samples: samples.length, first_sample_utc_microseconds: samples[0].at,
      last_sample_utc_microseconds: samples.at(-1).at,
      samples_strictly_outside_requested_window: samples.filter((row) => row.at < start || row.at > end).length,
      boundary_interpolations: [...boundaries.values()], total_energy_wh: Number(readings.reduce((sum, row) => sum + row.energy_wh, 0).toFixed(12)) } };
}

function frozenReceiver() {
  for (const [name, hash] of Object.entries(PINS)) ensure(sha256(readFileSync(path.join(ROOT, name))) === hash,
    `Frozen receiver file changed: ${name}. Review compatibility before updating its pin.`);
  return JSON.parse(readFileSync(path.join(ROOT, 'docs/product/energy_reference_v3/FROZEN_PROTOCOL.json')));
}

function inspectPrimarySession(bytes, samples, csvBytes, config, registersBytes) {
  if (bytes === undefined) {
    ensure(registersBytes === undefined, 'Primary registers need their HS session sidecar.');
    return { recognized: false, supplied: false, checks_performed: [], source_authenticated: false, primary_file_hashes: [] };
  }
  boundedBytes(bytes, 'Primary sidecar');
  let session;
  try { session = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { /* Unknown exports remain opaque. */ }
  if (session?.schema_version !== 'hardware_splicer.ina228_capture.v1') {
    ensure(registersBytes === undefined, 'Primary registers need a recognized HS session sidecar.');
    return { recognized: false, supplied: true, checks_performed: [], source_authenticated: false, primary_file_hashes: [] };
  }
  finiteJson(session);
  ensure(session.status === 'COMPLETE', 'The HS primary session did not complete successfully.');
  ensure(['register_fixture', 'linux_i2c'].includes(session.source_kind), 'The HS session has an unsupported source_kind.');
  const expectedKind = session.source_kind === 'register_fixture' ? 'TEST_FIXTURE' : 'DECLARED_BENCH_CAPTURE';
  ensure(session.capture_kind === expectedKind, 'The HS session source_kind and capture_kind disagree.');
  ensure(config.capture_kind !== 'DECLARED_BENCH_CAPTURE' || session.capture_kind === 'DECLARED_BENCH_CAPTURE',
    'An HS register fixture cannot be promoted to a declared bench capture.');
  ensure(Number.isInteger(session.completed_samples) && session.completed_samples === samples.length
    && session.requested_samples === session.completed_samples, 'The HS session sample counts disagree with the CSV or requested capture.');
  ensure(finite(session.period_seconds) && session.period_seconds > 0, 'The HS session has an invalid sample period.');
  ensure(utcMicros(session.first_sample_utc, 'HS first sample') === samples[0].at
    && utcMicros(session.last_sample_utc, 'HS last sample') === samples.at(-1).at, 'The HS session timestamps disagree with the CSV.');
  const descriptors = ['samples.csv', 'registers.jsonl'].map((name) => {
    const descriptor = session.files?.[name];
    ensure(record(descriptor) && /^[0-9a-f]{64}$/.test(descriptor.sha256)
      && Number.isInteger(descriptor.bytes) && descriptor.bytes > 0, `The HS session is missing a valid ${name} digest.`);
    return descriptor;
  });
  ensure(descriptors[0].sha256 === sha256(csvBytes) && descriptors[0].bytes === csvBytes.length,
    'The HS session samples.csv hash or byte length does not match the original primary CSV.');
  if (registersBytes !== undefined) {
    boundedBytes(registersBytes, 'Primary registers');
    ensure(descriptors[1].sha256 === sha256(registersBytes) && descriptors[1].bytes === registersBytes.length,
      'The HS session registers.jsonl hash or byte length does not match the supplied registers.');
  }
  return { recognized: true, supplied: true, schema_version: session.schema_version, status: session.status,
    source_kind: session.source_kind, capture_kind: session.capture_kind, original_csv_hash_verified: true,
    raw_register_file_supplied_and_hash_verified: registersBytes !== undefined,
    checks_performed: ['completed session', 'source kind', 'no fixture promotion', 'exact CSV digest and size',
      'sample count', 'first and last timestamps', ...(registersBytes !== undefined ? ['exact raw register digest and size'] : [])],
    source_authenticated: false, primary_file_hashes: descriptors.map((item) => item.sha256) };
}

export function convertCapture({ primaryBytes, referenceBytes, configBytes, primarySidecarBytes, primaryRegistersBytes, referenceNativeBytes }) {
  const protocol = frozenReceiver();
  const { config, start, end } = validateConfig(configBytes);
  boundedBytes(primaryBytes, 'Primary CSV'); boundedBytes(referenceBytes, 'Reference CSV');
  ensure(sha256(primaryBytes) !== sha256(referenceBytes), 'The same original bytes cannot serve as independent primary and reference data.');
  const primarySamples = parseSamples(primaryBytes, 'primary', config);
  const referenceSamples = parseSamples(referenceBytes, 'reference', config);
  const primarySession = inspectPrimarySession(primarySidecarBytes, primarySamples, primaryBytes, config, primaryRegistersBytes);
  const sourceFiles = { 'raw/primary.csv': Buffer.from(primaryBytes), 'raw/reference.csv': Buffer.from(referenceBytes),
    'raw/station-config.json': Buffer.from(configBytes) };
  if (primarySidecarBytes !== undefined) { boundedBytes(primarySidecarBytes, 'Primary sidecar'); sourceFiles['raw/primary-sidecar.json'] = Buffer.from(primarySidecarBytes); }
  if (primaryRegistersBytes !== undefined) sourceFiles['raw/primary-registers.jsonl'] = Buffer.from(primaryRegistersBytes);
  if (referenceNativeBytes !== undefined) {
    boundedBytes(referenceNativeBytes, 'Reference native export');
    const primaryHashes = [sha256(primaryBytes), ...primarySession.primary_file_hashes,
      ...(primarySidecarBytes !== undefined ? [sha256(primarySidecarBytes)] : [])];
    ensure(!primaryHashes.includes(sha256(referenceNativeBytes)), 'The reference native export duplicates original primary-path bytes.');
    sourceFiles['raw/reference-native-export.bin'] = Buffer.from(referenceNativeBytes);
  }
  const primary = integrateSamples(primarySamples, start, end, config.channel, 'primary');
  const reference = integrateSamples(referenceSamples, start, end, config.channel, 'reference');
  const captureFiles = { 'captures/primary.json': jsonBytes(primary.capture), 'captures/reference.json': jsonBytes(reference.capture) };
  const conversion = { schema: CONVERSION_SCHEMA, version: VERSION, capture_kind: config.capture_kind, channel: config.channel,
    requested_window: { start_utc: utcSeconds(start), end_utc: utcSeconds(end), interval_seconds: 60, intervals: primary.capture.readings.length },
    input_source_sha256: Object.fromEntries(Object.entries(sourceFiles).map(([name, bytes]) => [name, sha256(bytes)])),
    derived_capture_sha256: Object.fromEntries(Object.entries(captureFiles).map(([name, bytes]) => [name, sha256(bytes)])),
    algorithm: { energy: 'Sum timestamp-derived trapezoids of sampled voltage_v * current_a; divide watt-seconds by 3600.',
      reference_current: 'shunt_voltage_v / declared shunt_resistance_ohms',
      reference_shunt_resistance_ohms: config.reference.shunt_resistance_ohms,
      reference_voltage_current_pairing_as_declared: config.reference.voltage_current_pairing,
      interval_voltage_current: 'Separate time-weighted sample averages; their product is not used as interval energy.',
      boundary_handling: 'Linear interpolation of sample powers and individual V/I only inside measured bracketing segments; no extrapolation or missing-sample filling.',
      maximum_sample_gap_seconds: config.maximum_sample_gap_seconds, timestamp_arithmetic: 'Exact integer UTC microseconds',
      decimal_output_places: 12 },
    primary: primary.statistics, reference: reference.statistics, primary_session: primarySession,
    implementation_sha256: sha256(readFileSync(fileURLToPath(import.meta.url))),
    frozen_receiver: { repository: 'Spectating101/solarpunk-coin', commit: UPSTREAM_COMMIT, file_sha256: PINS },
    limitations: ['Trapezoidal energy is a sampled-data estimate, not a hardware energy-counter reading or calibrated energy measurement.',
      'The declared voltage/current pairing and shunt resistance are not independently verified.',
      'A recognized HS sidecar is checked for internal consistency; an omitted or unrecognized sidecar adds no capture-origin verification.',
      'Common requested UTC intervals do not verify that the two hardware clocks were synchronized.',
      'Distinct IDs and source bytes do not independently establish device custody or source truth.'],
    physical_ready: false, calibration_verified: false, external_clock_verified: false, source_authenticated: false,
  };
  const files = { ...sourceFiles, ...captureFiles, 'conversion.json': jsonBytes(conversion) };
  const descriptor = (role, method) => ({ method, device_id: config[role].device_id, logger_id: config[role].logger_id,
    file: `captures/${role}.json`, sha256: sha256(files[`captures/${role}.json`]) });
  const manifest = { schema: 'policylab.plrs6_capture_manifest.v1', capture_kind: config.capture_kind,
    environment: config.environment, captures: { [config.channel]: {
      primary: descriptor('primary', 'SHUNT_ADC'), reference: descriptor('reference', 'BENCH_DMM_PRECISION_SHUNT'),
    } }, supporting_files: [...Object.keys(sourceFiles), 'conversion.json'].map((file) => ({ kind: 'SESSION_LOG', file, sha256: sha256(files[file]) })) };
  const manifestBytes = jsonBytes(manifest);
  const receipt = inspectOfflineEvidence({ manifest, manifestBytes, files, protocol });
  return { files, manifest, manifestBytes, receipt, conversion };
}

export async function main(argv = process.argv.slice(2)) {
  const { values } = parseArgs({ args: argv, options: Object.fromEntries(
    ['primary', 'reference', 'config', 'out', 'primary-sidecar', 'primary-registers', 'reference-native'].map((key) => [key, { type: 'string' }])
      .concat([['help', { type: 'boolean' }]])) });
  if (values.help) {
    console.log('Usage: node scripts/equipment/dc_bench_capture.mjs --primary primary.csv --reference reference.csv --config config.json --out NEW_DIRECTORY [--primary-sidecar session.json] [--primary-registers registers.jsonl] [--reference-native file]');
    return;
  }
  for (const key of ['primary', 'reference', 'config', 'out']) ensure(values[key], `Missing --${key}.`);
  const [primaryPath, referencePath] = await Promise.all([realpath(values.primary), realpath(values.reference)]);
  ensure(primaryPath !== referencePath, 'Primary and reference resolve to the same original source path.');
  const [primaryBytes, referenceBytes, configBytes, primarySidecarBytes, primaryRegistersBytes, referenceNativeBytes] = await Promise.all([
    readFile(primaryPath), readFile(referencePath), readFile(values.config),
    values['primary-sidecar'] ? readFile(values['primary-sidecar']) : undefined,
    values['primary-registers'] ? readFile(values['primary-registers']) : undefined,
    values['reference-native'] ? readFile(values['reference-native']) : undefined,
  ]);
  const result = convertCapture({ primaryBytes, referenceBytes, configBytes, primarySidecarBytes, primaryRegistersBytes, referenceNativeBytes });
  const directory = path.resolve(values.out);
  await mkdir(path.dirname(directory), { recursive: true });
  await mkdir(directory, { mode: 0o700 }); // Existing directories are never overwritten.
  for (const [name, bytes] of Object.entries({ ...result.files, 'manifest.json': result.manifestBytes })) {
    const filename = path.join(directory, name);
    await mkdir(path.dirname(filename), { recursive: true, mode: 0o700 });
    await writeFile(filename, bytes, { flag: 'wx', mode: 0o600 });
  }
  const receiptFile = path.join(directory, 'intake-receipt.json');
  const run = spawnSync(process.execPath, [path.join(ROOT, 'scripts/energy_reference_v3/intake.mjs'),
    '--manifest', path.join(directory, 'manifest.json'), '--out', receiptFile],
  { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  ensure(run.status === 0, `Unchanged PLRS-6 intake CLI failed: ${run.error?.message ?? run.stderr}`);
  const receipt = JSON.parse(await readFile(receiptFile));
  ensure(receipt.evidence_root_sha256 === result.receipt.evidence_root_sha256 && receipt.decision === result.receipt.decision,
    'Intake CLI disagrees with the in-process frozen receiver.');
  console.log(JSON.stringify({ capture_kind: result.conversion.capture_kind, decision: receipt.decision,
    channel: result.conversion.channel, intervals: result.conversion.requested_window.intervals,
    primary_total_wh: result.conversion.primary.total_energy_wh, reference_total_wh: result.conversion.reference.total_energy_wh,
    original_source_sha256: result.conversion.input_source_sha256, manifest_sha256: sha256(result.manifestBytes),
    evidence_root_sha256: receipt.evidence_root_sha256, physical_ready: false, spk_issuance_allowed: false,
    output_directory: directory, receipt: receiptFile }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch((error) => { process.stderr.write(error.message + '\n'); process.exitCode = 1; });
}
