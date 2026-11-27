#!/usr/bin/env node
// Build only synthetic and pinned-public examples. Never takes customer input.
import { mkdtemp, rm, cp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scratch = await mkdtemp(path.join(tmpdir(), 'policy-lab-public-kit-'));
const kit = path.join(scratch, 'kit');
const output = path.join(root, 'frontend/public/pilot');
function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', timeout: 180000 });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || `${command} failed`);
  return result.stdout;
}
try {
  run(process.execPath, ['scripts/pilot_kit.mjs', 'build', '--out', kit]);
  const manifest = JSON.parse(await readFile(path.join(kit, 'manifest.json'), 'utf8'));
  const archive = path.join(scratch, `policy-lab-reviewer-kit-${manifest.version}.zip`);
  run('python3', ['-c', [
    'import pathlib,sys,zipfile',
    'root=pathlib.Path(sys.argv[1])',
    'with zipfile.ZipFile(sys.argv[2],"w",compression=zipfile.ZIP_DEFLATED) as z:',
    ' for p in sorted(root.rglob("*")):',
    '  if p.is_file():',
    '   info=zipfile.ZipInfo(p.relative_to(root).as_posix(),(2026,11,15,0,0,0))',
    '   info.compress_type=zipfile.ZIP_DEFLATED',
    '   info.external_attr=0o100600<<16',
    '   z.writestr(info,p.read_bytes())',
  ].join('\n'), kit, archive]);
  // This fixed directory is a generated frontend asset, never an intake path.
  await rm(output, { recursive: true, force: true });
  await cp(kit, output, { recursive: true });
  await cp(archive, path.join(output, path.basename(archive)));
  console.log(`Public pilot preview and offline reviewer ZIP built (${manifest.version}).`);
} finally {
  await rm(scratch, { recursive: true, force: true });
}
