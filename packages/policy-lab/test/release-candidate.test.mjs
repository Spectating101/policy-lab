import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { reviewCases } from '../../constraint-core/test/fixtures/screen-review-4.mjs';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// `expected` is the exit code: 0 pass, 2 blocked or held, 3 missing evidence.
function runCommand(bin, args, cwd, expected, env) {
  const run = spawnSync(bin, args, {
    cwd, encoding: 'utf8', timeout: 90_000,
    env,
    maxBuffer: 4 * 1024 * 1024,
  });
  assert.equal(run.status, expected, `${bin} ${args.join(' ')}: ${run.stderr}\n${run.stdout}`);
  return run.stdout;
}

test('v0.1 tarball installs offline in an unrelated empty consumer and both CLIs plus API work', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'policy-lab-rc-'));
  try {
    const home = path.join(root, 'home');
    const cache = path.join(root, 'cache');
    await mkdir(home);
    await mkdir(cache);
    const userConfig = path.join(root, 'user.npmrc');
    const globalConfig = path.join(root, 'global.npmrc');
    await writeFile(userConfig, '');
    await writeFile(globalConfig, '');
    // Do not inherit NODE_PATH, NODE_OPTIONS, credentials, npm cache or repo bins.
    const isolatedEnv = {
      HOME: home, TMPDIR: root, TZ: 'UTC', LANG: 'C.UTF-8',
      PATH: [...new Set([path.dirname(process.execPath), '/usr/local/bin', '/usr/bin', '/bin'])].join(path.delimiter),
      npm_config_cache: cache, npm_config_prefix: path.join(root, 'prefix'),
      npm_config_userconfig: userConfig, npm_config_globalconfig: globalConfig,
      npm_config_audit: 'false', npm_config_fund: 'false', npm_config_update_notifier: 'false',
    };
    const command = (bin, args, cwd, expected = 0, extraEnv = {}) =>
      runCommand(bin, args, cwd, expected, { ...isolatedEnv, ...extraEnv });
    const info = JSON.parse(command('npm', ['pack', '--json', '--pack-destination', root], pkg, 0,
      { npm_config_cache: path.join(root, 'pack-cache') }));
    assert.equal(info.length, 1);
    const tar = path.join(root, info[0].filename);
    const paths = info[0].files.map(x => x.path);
    assert(paths.includes('dist/core/api.js'));
    assert(paths.includes('dist/bin/policy-lab.mjs'));
    assert(paths.includes('dist/scripts/policy_lab_pvanalytics_bridge.py'));
    assert(paths.includes('dist/scripts/policy_lab_espi_import.py'));
    assert(paths.includes('dist/docs/SIGNED_REVIEWER_RECORD_GATE.md'));
    assert(paths.includes('dist/docs/TRY_IT.md'));
    assert(paths.includes('dist/demo/index.html'));
    assert(paths.includes('dist/demo/engine.js'));
    assert(paths.includes('dist/demo/example.csv'));
    assert(paths.includes('dist/PACK_MANIFEST.json'));
    assert(paths.includes('LICENSE'));
    assert(info[0].files.find(x => x.path === 'dist/bin/policy-lab.mjs').mode & 0o111,
      'CLI must be executable in the tarball');
    assert(info[0].files.every(x => (x.mode & 0o444) === 0o444),
      'distributed files must be world-readable after install');
    assert(paths.every(x => ['dist/', 'README.md', 'LICENSE', 'package.json']
      .some(prefix => x === prefix || x.startsWith(prefix))));
    assert(paths.every(x => !/(?:\.env|private|\.sqlite|original|Ausgrid|meter_identifier|secret)/i.test(x)),
      'bundle should not contain identifiable private or third-party raw source files');

    // Inspect the actual archive as well as npm's manifest. Every documented
    // local link and declared entry point must exist in the delivered tarball.
    const archivedPaths = command('tar', ['-tzf', tar], root).trim().split('\n')
      .filter(x => !x.endsWith('/')).map(x => x.replace(/^package\//, '')).sort();
    assert.deepEqual(archivedPaths, [...paths].sort());
    const metadata = JSON.parse(command('tar', ['-xOf', tar, 'package/package.json'], root));
    assert.equal(metadata.engines.node, '>=22');
    assert.deepEqual(metadata.bin, { 'policy-lab': './dist/bin/policy-lab.mjs' });
    assert.deepEqual(Object.keys(metadata.dependencies ?? {}), []);
    for (const entry of [...Object.values(metadata.bin), ...Object.values(metadata.exports)]) {
      assert(paths.includes(entry.replace(/^\.\//, '')), `missing package entry point: ${entry}`);
    }
    const readme = command('tar', ['-xOf', tar, 'package/README.md'], root);
    for (const [, link] of readme.matchAll(/\]\((\.[^)]+)\)/g)) {
      assert(paths.includes(path.posix.normalize(link)), `README link missing from tarball: ${link}`);
    }
    assert.match(readme, /\[Try Policy Lab\]\(\.\/dist\/docs\/TRY_IT\.md\)/);
    assert.doesNotMatch(readme, /^policy-lab /m, 'local install examples must resolve the npm bin');
    const guide = command('tar', ['-xOf', tar, 'package/dist/docs/TRY_IT.md'], root);
    assert.match(guide, /No source checkout is needed to install it/);
    assert.match(guide, /npx --no-install policy-lab screen node_modules\/policy-lab-verification\/dist\/demo\/example\.csv/);
    assert.match(guide, /node_modules\/policy-lab-verification\/dist\/demo\/index\.html/);
    assert.match(guide, /14522_ac_20190101_20190620_corrected\.csv/,
      'the installed guide must include the public-file recipe without a checkout');

    const consumer = path.join(root, 'consumer');
    await mkdir(consumer);
    assert.deepEqual(await readdir(cache), [], 'consumer starts with an empty npm cache');
    command('npm', ['init', '-y'], consumer);
    command('npm', ['install', '--offline', '--ignore-scripts', tar], consumer);

    const cli = path.join(consumer, 'node_modules/policy-lab-verification/dist/bin/policy-lab.mjs');
    const example = path.join(consumer, 'node_modules/policy-lab-verification/dist/examples');
    assert.match(command(process.execPath, [cli, '--help'], consumer), /Policy Lab v0\.1/);
    const linkedBin = path.join(consumer, 'node_modules/.bin/policy-lab');
    assert.equal(await realpath(linkedBin), cli, 'npm bin must resolve inside the consumer');
    assert.match(command(linkedBin, ['--help'], consumer), /Policy Lab v0\.1/);
    assert.match(command(linkedBin, ['screen', '--help'], consumer), /interval_minutes/);
    const demo = path.join(consumer, 'node_modules/policy-lab-verification/dist/demo');
    const csvOut = path.join(consumer, 'csv-review.json');
    const screenText = command('npx', ['--no-install', 'policy-lab', 'screen',
      path.join(demo, 'example.csv'), '--out', csvOut], consumer, 2);
    assert.match(screenText, /COPY-DAY\s+HOLD/);
    assert.match(screenText, /SYNTH-03\s+PASS/);
    const csvReport = JSON.parse(await readFile(csvOut, 'utf8'));
    assert.deepEqual(csvReport.results.filter(r => r.status === 'HOLD').map(r => r.site_id), ['COPY-DAY', 'NIGHT-OUTPUT']);
    // Independent review's six bad-PASS cases must also hold in the installed tarball.
    for (const fixture of reviewCases()) {
      const input = path.join(consumer, `${fixture.id}.csv`);
      const output = path.join(consumer, `${fixture.id}.json`);
      await writeFile(input, fixture.csv);
      const text = command(linkedBin, ['screen', input, '--out', output], consumer, 2);
      const report = JSON.parse(await readFile(output, 'utf8'));
      const target = report.results.find(r => r.site_id === fixture.target);
      assert.equal(target.status, 'HOLD', fixture.id);
      assert.match(text, new RegExp(`${fixture.target}\\s+HOLD`));
      if (fixture.check === 'PEER_YIELD') {
        assert.equal(target.peer_comparison.neighbours, fixture.peers);
        assert.equal(target.checks.find(c => c.id === 'PEER_YIELD').could_not_check, true);
      } else {
        assert(target.findings.some(f => f.startsWith(`${fixture.check}:`)), fixture.id);
        assert.match(text, new RegExp(fixture.check));
      }
      assert.equal(report.threshold_review.rows.find(r => r.key === 'dc_ac_capacity_margin').value, 1.5);
      if (fixture.id === 'C5.d') assert(report.results.every(r => r.status === 'HOLD' && r.findings.some(f => f.startsWith('CAPACITY_BOUND:'))));
    }
    // Wide values are the exact same measurements; power is interval-average kW.
    const sampleRows = (await readFile(path.join(demo, 'example.csv'), 'utf8')).trim().split('\n').slice(1).map(r => r.split(','));
    const ids = [...new Set(sampleRows.map(r => r[1]))];
    const times = [...new Set(sampleRows.map(r => r[0]))];
    const samples = new Map(sampleRows.map(r => [`${r[0]}|${r[1]}`, Number(r[2])]));
    for (const unit of ['kwh', 'kw']) {
      const widePath = path.join(consumer, `wide-${unit}.csv`);
      await writeFile(widePath, ['timestamp,' + ids.join(','), ...times.map(t => [t, ...ids.map(id => samples.get(`${t}|${id}`) * (unit === 'kw' ? 2 : 1))].join(','))].join('\n'));
      command(linkedBin, ['screen', widePath, '--lat', '-33.86', '--lon', '151.2', '--capacity-kw', '5', '--utc-offset-hours', '10', '--unit', unit,
        ...(unit === 'kw' ? ['--interval-minutes', '30'] : [])], consumer, 2);
      assert.deepEqual(JSON.parse(await readFile(`${widePath}.screen.json`, 'utf8')).results, csvReport.results);
    }
    // Every-site PASS also propagates exit 0, with thresholds left unchanged.
    const cleanPath = path.join(consumer, 'clean.csv');
    await writeFile(cleanPath, (await readFile(path.join(demo, 'example.csv'), 'utf8'))
      .replaceAll('COPY-DAY', 'REPAIRED-DAY').split('\n').map(line => {
        const cells = line.split(',');
        if (cells[1] === 'NIGHT-OUTPUT' && cells[0].includes('T00:00:')) cells[2] = '0';
        if (cells[1] === 'REPAIRED-DAY' && cells[0].startsWith('2026-06-03') && Number(cells[2]) > 0) cells[2] = String(Number(cells[2]) * 1.01);
        return cells.join(',');
      }).join('\n'));
    command(linkedBin, ['screen', cleanPath], consumer);
    assert(JSON.parse(await readFile(`${cleanPath}.screen.json`, 'utf8')).results.every(r => r.status === 'PASS'));
    const badPath = path.join(consumer, 'bad.csv');
    await writeFile(badPath, 'timestamp,site,kwh\n2026-06-01T00:00:00Z,A,broken');
    const badRun = spawnSync(linkedBin, ['screen', badPath], { cwd: consumer, encoding: 'utf8', env: isolatedEnv });
    assert.equal(badRun.status, 1); assert.match(badRun.stderr, /row 2, column "kwh"/);
    assert(!(await readdir(consumer)).includes('bad.csv.screen.json'));
    for (const args of [['--lat'], ['--unknown', 'x'], ['--unit', 'kw', '--unit', 'kwh'], ['--out', badPath]]) {
      const run = spawnSync(linkedBin, ['screen', badPath, ...args], { cwd: consumer, encoding: 'utf8', env: isolatedEnv });
      assert.equal(run.status, 1); assert.match(run.stderr, /needs a value|unknown option|duplicate option|overwrite/);
    }

    // Verify that the installed package—not the monorepo—can parse a
    // representative Atom/ESPI feed without Python third-party libraries.
    const espiXml = `<?xml version="1.0"?>
      <feed xmlns="http://www.w3.org/2005/Atom" xmlns:espi="http://naesb.org/espi">
        <entry><link rel="self" href="https://example.invalid/ReadingType/1"/>
          <content><espi:ReadingType>
            <espi:commodity>1</espi:commodity>
            <espi:accumulationBehaviour>4</espi:accumulationBehaviour>
            <espi:flowDirection>1</espi:flowDirection>
            <espi:kind>12</espi:kind>
            <espi:dataQualifier>12</espi:dataQualifier>
            <espi:uom>72</espi:uom>
            <espi:powerOfTenMultiplier>0</espi:powerOfTenMultiplier>
            <espi:intervalLength>900</espi:intervalLength>
          </espi:ReadingType></content></entry>
        <entry><link rel="self" href="https://example.invalid/MeterReading/1"/>
          <link rel="related" href="https://example.invalid/ReadingType/1"/>
          <content><espi:MeterReading/></content></entry>
        <entry><link rel="up" href="https://example.invalid/MeterReading/1/IntervalBlock"/>
          <content><espi:IntervalBlock>
          <espi:IntervalReading><espi:timePeriod><espi:start>1762000000</espi:start>
            <espi:duration>900</espi:duration></espi:timePeriod><espi:value>300</espi:value>
          </espi:IntervalReading>
          <espi:IntervalReading><espi:timePeriod><espi:start>1762000900</espi:start>
            <espi:duration>900</espi:duration></espi:timePeriod><espi:value>200</espi:value>
          </espi:IntervalReading>
          </espi:IntervalBlock></content>
        </entry>
      </feed>`;
    const espiPath = path.join(consumer, 'fictional-utility.xml');
    await writeFile(espiPath, espiXml);
    const espiDir = path.join(consumer, 'espi-import');
    command(linkedBin, ['espi-import', '--xml', espiPath, '--out', espiDir], consumer);
    const espiReport = JSON.parse(await readFile(path.join(espiDir, 'IMPORT_REPORT.json'), 'utf8'));
    assert.equal(espiReport.channels.length, 1);
    assert.equal(espiReport.channels[0].direction, 'grid_import');
    assert.equal(espiReport.channels[0].total_kwh, '0.5');
    assert.equal(espiReport.source_authenticated_by_original_utility, false);

    const readyDir = path.join(consumer, 'ready');
    const readyText = command(process.execPath, [cli, 'readiness', '--csv',
      path.join(example, 'readiness/fictional-rooftop-2026-03-01.csv'),
      '--request', path.join(example, 'readiness/request-self-use-ready.json'),
      '--out', readyDir], consumer);
    assert.match(readyText, /\*\*Result: Pass\./);
    assert.equal(JSON.parse(await readFile(path.join(readyDir, 'readiness.json'))).status, 'PASS');

    // Signed second-record mode must survive packing and remain isolated from
    // the private monorepo. A mismatched trusted reviewer aggregate overrides
    // claimant-supplied "matching" records and blocks the claim.
    const signedCase = path.join(consumer, 'signed-test');
    await mkdir(signedCase);
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const doc = Buffer.from(JSON.stringify({
      schema: 'policylab.signed_reviewer_records.v1',
      issuer_id: 'fictional-test-reviewer',
      site_id: 'S-DEMO-1',
      records: [{
        kind: 'test-record', period_start: '2026-03-01T00:00:00+08:00',
        period_end: '2026-03-02T00:00:00+08:00', export_kwh: 1,
      }],
    }) + '\n');
    const recordPath = path.join(signedCase, 'reviewer.json');
    const signaturePath = path.join(signedCase, 'reviewer.sig');
    const keyPath = path.join(signedCase, 'reviewer.pub');
    await writeFile(recordPath, doc);
    await writeFile(signaturePath, sign(null, doc, privateKey).toString('base64') + '\n');
    await writeFile(keyPath, publicKey.export({ type: 'spki', format: 'pem' }));
    const signedOut = path.join(signedCase, 'out');
    const signedText = command(linkedBin, ['readiness',
      '--csv', path.join(example, 'readiness/fictional-rooftop-2026-03-01.csv'),
      '--request', path.join(example, 'readiness/request-self-use-ready.json'),
      '--signed-record', recordPath, '--signature', signaturePath,
      '--trusted-key', keyPath, '--out', signedOut], consumer, 2);
    assert.match(signedText, /Result: Blocked/);
    const signedJSON = JSON.parse(await readFile(path.join(signedOut, 'readiness.json')));
    assert.equal(signedJSON.source_authentication.status, 'SIGNATURE_VALID');
    assert.equal(signedJSON.source_authentication.claimant_declared_records_ignored, true);
    assert.equal(signedJSON.status, 'BLOCK');

    const blockText = command(process.execPath, [cli, 'readiness', '--csv',
      path.join(example, 'readiness/fictional-rooftop-2026-03-01.csv'),
      '--request', path.join(example, 'readiness/request-token-mint-problems.json')], consumer, 2);
    assert.match(blockText, /\*\*Result: Blocked\./);
    assert.match(blockText, /double|already claimed/i);

    const fleetDir = path.join(consumer, 'fleet');
    command(process.execPath, [cli, 'fleet',
      '--sites', path.join(example, 'fleet/sites.csv'), '--out', fleetDir], consumer, 2);
    const fleet = JSON.parse(await readFile(path.join(fleetDir, 'screen.json')));
    assert.equal(fleet.results.length, 14);
    assert.deepEqual(fleet.results.filter(x => x.status === 'HOLD').map(x => x.site_id),
      ['SITE-02', 'SITE-04', 'SITE-07', 'SITE-10', 'SITE-13']);

    if (process.env.POLICY_LAB_QC_PYTHON) {
      const externalDir = path.join(consumer, 'fleet-external');
      command(linkedBin, ['fleet', '--sites', path.join(example, 'fleet/sites.csv'),
        '--out', externalDir, '--qc-python', process.env.POLICY_LAB_QC_PYTHON], consumer, 2);
      const crosscheck = JSON.parse(await readFile(path.join(externalDir, 'qc.json')));
      assert.equal(crosscheck.adapter, 'pvanalytics+pvlib');
      assert.equal(crosscheck.sites.length, 14);
      const combined = JSON.parse(await readFile(path.join(externalDir, 'screen.json')));
      assert.equal(combined.results.filter(x => x.status === 'HOLD').length, 5);
      assert(combined.results.every(x => typeof x.native_status === 'string'
        && typeof x.external_quality_status === 'string'));
    }

    const script = `import * as api from 'policy-lab-verification'; import * as f from 'policy-lab-verification/fleet';
if (typeof api.assessClaimReadiness !== 'function' ||
 typeof api.normalizeGenericCsv !== 'function' ||
 typeof api.fingerprintExportIntervals !== 'function' ||
 typeof f.screenFleet !== 'function' || typeof api.importScreenCsv !== 'function' ||
 typeof api.screenCsv !== 'function') process.exit(2);
console.log('EXTERNAL_IMPORT_OK');`;
    assert.match(command(process.execPath, ['--input-type=module', '-e', script], consumer),
      /EXTERNAL_IMPORT_OK/);
    const manifest = JSON.parse(await readFile(path.join(consumer,
      'node_modules/policy-lab-verification/dist/PACK_MANIFEST.json')));
    assert.equal(manifest.schema, 'policylab.pack_manifest.v1');
    assert.equal(manifest.module_files.length, 10);
    assert(manifest.module_files.includes('screenOutcomes.js'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
