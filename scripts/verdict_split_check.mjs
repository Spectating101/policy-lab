#!/usr/bin/env node
// Read the frozen cohort in another checkout without changing it. Write only
// under this checkout; retain full CLI reports locally and small public deltas.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const args = Object.fromEntries(Array.from({ length: (process.argv.length - 2) / 2 }, (_, i) => [process.argv[2 + i * 2], process.argv[3 + i * 2]]));
for (const key of ['--source-root', '--base-root', '--out']) assert(args[key], `Required: ${key}`);
const root = process.cwd(), sourceRoot = path.resolve(args['--source-root']), base = path.resolve(args['--base-root']), out = path.resolve(args['--out']);
assert(!path.relative(root, out).startsWith('..') && out !== root, '--out must be inside this checkout');
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const save = (file, value) => writeFile(file, JSON.stringify(value, null, 2) + '\n');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const pre = await json(path.join(root, 'docs/real-pass-check/PRE_SCREEN.json'));
const frozenRuns = await json(path.join(root, 'docs/real-pass-check/runs.json'));
const verified = [];
async function verify(file, expected) {
  const hash = sha(await readFile(path.join(sourceRoot, file)));
  assert.equal(hash, expected, `Frozen input changed: ${file}`);
  verified.push({ path: file, sha256: hash });
}
for (const family of pre.families) {
  await verify(family.fleet_path, family.fleet_sha256);
  for (const site of family.systems) {
    await verify(site.mapped_path, site.mapped_sha256);
    await verify(site.lineage_path, site.lineage_sha256);
  }
}
const runs = [];
for (const family of pre.families) {
  for (const [scope, input] of [['fleet', family.fleet_path], ...family.systems.map(s => [String(s.system_id), s.mapped_path])]) {
    const reports = [];
    const exits = [];
    for (const [label, checkout] of [['before', base], ['after', root]]) {
      const dir = path.join(out, label); await mkdir(dir, { recursive: true });
      const dest = path.join(dir, `${family.family}-${scope}.json`);
      const command = [path.join(checkout, 'packages/policy-lab/bin/screen.mjs'), path.join(sourceRoot, input), '--out', dest];
      const result = spawnSync(process.execPath, command, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      assert([0, 2].includes(result.status), result.stderr || result.error?.message);
      await writeFile(dest.replace(/\.json$/, '.log'), result.stdout + result.stderr);
      reports.push(await json(dest)); exits.push(result.status);
    }
    const [before, after] = reports;
    const frozen = frozenRuns.find(r => r.family === family.family && r.scope === scope);
    assert.deepEqual(before.results, frozen.results, `Base does not reproduce frozen results: ${family.family}/${scope}`);
    assert.deepEqual(before.thresholds, after.thresholds, 'thresholds changed');
    assert.deepEqual(before.threshold_review, after.threshold_review, 'threshold review/minPeers changed');
    assert.deepEqual(before.results.map(r => r.status), after.results.map(r => r.status), 'overall verdict changed');
    const sites = before.results.map((b, i) => {
      const a = after.results[i]; assert.equal(b.site_id, a.site_id);
      assert.deepEqual(b.checks.map(c => c.threshold), a.checks.map(c => c.threshold), 'check thresholds changed');
      const stripRequirement = ({ requirement, ...check }) => check;
      const changedChecks = b.checks.flatMap(c => {
        const next = stripRequirement(a.checks.find(n => n.id === c.id));
        return isDeepStrictEqual(c, next) ? [] : [{ id: c.id, before: c, after: next }];
      });
      assert(changedChecks.every(c => c.id === 'DAYLIGHT_FLATLINE'), 'a different check changed');
      const addedFindings = a.findings.filter(f => !b.findings.includes(f));
      const removedFindings = b.findings.filter(f => !a.findings.includes(f));
      const addedReasons = a.reasons.filter(f => !b.reasons.includes(f));
      const removedReasons = b.reasons.filter(f => !a.reasons.includes(f));
      assert([...addedFindings, ...removedFindings].every(f => f.startsWith('DAYLIGHT_FLATLINE:')), 'a different finding changed');
      assert.deepEqual(addedReasons, addedFindings.map(f => f.slice('DAYLIGHT_FLATLINE: '.length)));
      assert.deepEqual(removedReasons, removedFindings.map(f => f.slice('DAYLIGHT_FLATLINE: '.length)));
      // All legacy fields other than the flatline check and its finding/reason
      // must be identical. No energy, peer count or intake remapping is allowed.
      const strip = ({ checks, findings, reasons, data_checks, peer_comparison, evidence, ...rest }) => rest;
      assert.deepEqual(strip(a), strip(b));
      return { site_id: b.site_id, overall_before: b.status, overall_after: a.status,
        total_kwh: a.total_kwh,
        data_checks: a.data_checks, peer_comparison: a.peer_comparison, evidence: a.evidence,
        findings_before: b.findings.length, findings_after: a.findings.length,
        flatline_before: b.checks.find(c => c.id === 'DAYLIGHT_FLATLINE'),
        flatline_after: a.checks.find(c => c.id === 'DAYLIGHT_FLATLINE'),
        changed_checks: changedChecks, added_findings: addedFindings, removed_findings: removedFindings,
        added_reasons: addedReasons, removed_reasons: removedReasons,
        completeness_requirement_added: a.checks.find(c => c.id === 'DATA_COMPLETENESS').requirement,
      };
    });
    runs.push({ family: family.family, scope, input, input_sha256: verified.find(v => v.path === input).sha256, exit_before: exits[0], exit_after: exits[1], sites });
    console.log(`${family.family}/${scope}: ${sites.length} sites; exits ${exits.join(' → ')}; ${sites.filter(s => s.changed_checks.length).length} flatline metrics changed`);
  }
}
await save(path.join(out, 'comparison.json'), { schema: 'policylab.verdict_split_check.v1', base_commit: '40f9435ad1ad2f2ea3f41c6f17b4c4eed3a9fcf0', input_verification: verified, runs });
