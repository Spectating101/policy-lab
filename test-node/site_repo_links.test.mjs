import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { MANIFEST, linkedPaths, manifestText } from '../scripts/site_repo_links.mjs';

test('the list of public repository links the site may follow is current', () => {
  assert.equal(readFileSync(MANIFEST, 'utf8'), manifestText(), 'run node scripts/site_repo_links.mjs');
});

test('the scan finds the site\'s repository links, including ones the public release leaves out', () => {
  const linked = linkedPaths();
  assert.ok(linked.includes('DOCS.md'));
  assert.ok(linked.includes('thesis_package/CEIR_FINAL_DIAGNOSIS.md'));
  const { paths } = JSON.parse(manifestText());
  assert.ok(paths.includes('DOCS.md'));
  assert.ok(!paths.includes('thesis_package/CEIR_FINAL_DIAGNOSIS.md'));
});
