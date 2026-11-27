import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, symlink, link, rm, stat, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const cli = fileURLToPath(new URL('../bin/screen.mjs', import.meta.url));
const sample = await readFile(new URL('../demo/example.csv', import.meta.url), 'utf8');
for (const kind of ['symlink', 'hardlink']) test(`screen refuses ${kind} output aliases without altering input`, async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'policy-lab-output-'));
  try {
    const input = path.join(root, 'source.csv'), output = path.join(root, 'review.json');
    await writeFile(input, sample);
    await (kind === 'symlink' ? symlink(input, output) : link(input, output));
    const run = spawnSync(process.execPath, [cli, input, '--out', output], { encoding: 'utf8' });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /must not.*(?:link|input CSV)/);
    assert.ok(await readFile(input, 'utf8') === sample);
    assert.deepEqual((await readdir(root)).sort(), ['review.json', 'source.csv']);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('screen replaces only the report atomically and creates an owner-only output', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'policy-lab-output-'));
  try {
    const input = path.join(root, 'source.csv'), output = path.join(root, 'review.json');
    await writeFile(input, sample); await writeFile(output, 'old report');
    const run = spawnSync(process.execPath, [cli, input, '--out', output], { encoding: 'utf8' });
    assert.equal(run.status, 2);
    assert.equal(JSON.parse(await readFile(output, 'utf8')).results.length, 12);
    assert.ok(await readFile(input, 'utf8') === sample);
    if (process.platform !== 'win32') assert.equal((await stat(output)).mode & 0o777, 0o600);
    assert.deepEqual((await readdir(root)).sort(), ['review.json', 'source.csv']);
  } finally { await rm(root, { recursive: true, force: true }); }
});
