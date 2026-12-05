import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { selectSite, stage } from '../scripts/stage_pages_site.mjs';

test('the site serves public documents and nothing the public release holds back', () => {
  const published = [
    'docs/index.html', 'docs/.nojekyll', 'docs/TRY_IT.md', 'docs/research/study/README.md', 'docs/planted-faults/RESULTS.md',
  ];
  const held = [
    'docs/grants/PACKET.md', 'docs/OUTREACH_DRAFT.md', 'docs/thesis/PROPOSAL.md', 'docs/ops/RUNBOOK.md',
    'docs/project/NOTES.md', 'docs/product/DATA_REQUEST_OUTREACH.md', 'docs/submission/PACK.md',
    'docs/archive/old/APPLICATION.md', 'docs/a_new_folder/NOTE.md',
  ];
  assert.deepEqual(selectSite([...published, ...held, 'README.md', 'scripts/x.mjs']), published);
});

// The public release does not carry the built demo, so there is nothing to stage there.
const noDemo = !existsSync(new URL('../docs/demo/index.html', import.meta.url));

test('the staged site has the demo and the root redirect at their old paths', { skip: noDemo }, async () => {
  const out = await mkdtemp(path.join(tmpdir(), 'pages-site-'));
  try {
    await stage(out);
    assert.match(await readFile(path.join(out, 'index.html'), 'utf8'), /demo\//);
    await stat(path.join(out, 'demo', 'index.html'));
    await stat(path.join(out, '.nojekyll'));
    for (const folder of ['grants', 'ops', 'thesis', 'project']) {
      await assert.rejects(stat(path.join(out, folder)), { code: 'ENOENT' });
    }
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});
