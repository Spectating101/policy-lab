import test from 'node:test';
import assert from 'node:assert/strict';
import { PUBLIC, PUBLIC_WORKFLOWS, selectPublic, unlinkPrivate } from '../scripts/export_public_release.mjs';

const exported = new Set(['README.md', 'docs/PROJECT_MAP.md', 'docs/standard/POLICY_LAB_PRODUCT_STANDARD.md', 'packages/policy-lab/README.md']);

test('links to private files become plain text; public, external and anchor links stay', () => {
  const doc = [
    'See [the map](docs/PROJECT_MAP.md#the-layers) and [the toolkit](packages/policy-lab/).',
    'History: [E16](docs/product/E16_FIRST_PROFESSIONAL_CLAIM_DOSSIER.md) and [`thesis`](thesis_package/README.md).',
    'Live: [site](https://example.org/demo/), [top](#try-it).',
  ].join('\n');
  assert.equal(unlinkPrivate(doc, 'README.md', exported), [
    'See [the map](docs/PROJECT_MAP.md#the-layers) and [the toolkit](packages/policy-lab/).',
    'History: E16 and `thesis`.',
    'Live: [site](https://example.org/demo/), [top](#try-it).',
  ].join('\n'));
});

test('relative links resolve from the document that contains them', () => {
  const doc = '[standard](standard/POLICY_LAB_PRODUCT_STANDARD.md), [archive](../archive/BRANCH_ARCHIVE.md)';
  assert.equal(unlinkPrivate(doc, 'docs/PROJECT_MAP.md', exported), '[standard](standard/POLICY_LAB_PRODUCT_STANDARD.md), archive');
});

test('the project map and source of truth are public; thesis, IE-JDE and legacy archive are not', () => {
  assert.ok(PUBLIC.includes('docs/PROJECT_MAP.md'));
  const picked = selectPublic(['docs/PROJECT_MAP.md', 'docs/SOURCE_OF_TRUTH.md', 'thesis_package/x.md', 'IE-JDE/y.md', 'archive/legacy/root-docs/ROADMAP.md', '.env.oracle.example']);
  assert.deepEqual(picked, ['docs/PROJECT_MAP.md', 'docs/SOURCE_OF_TRUTH.md']);
});

test('public workflows: verify, secrets, Slither and the four the surface check pins; not private-material ones', () => {
  const picked = selectPublic([...PUBLIC_WORKFLOWS, 'thesis-assets.yml', 'tests.yml', 'submission-capsule.yml'].map((n) => `.github/workflows/${n}`));
  assert.deepEqual(picked, PUBLIC_WORKFLOWS.map((name) => `.github/workflows/${name}`));
  assert.ok(PUBLIC_WORKFLOWS.includes('current-surface.yml') && PUBLIC_WORKFLOWS.includes('deploy.yml'));
});

test('links to build outputs that are not tracked stay; links to tracked private files are unlinked', () => {
  const tracked = new Set([...exported, 'docs/product/E16_FIRST_PROFESSIONAL_CLAIM_DOSSIER.md']);
  const doc = '[Try it](./dist/docs/TRY_IT.md) and [E16](docs/product/E16_FIRST_PROFESSIONAL_CLAIM_DOSSIER.md)';
  assert.equal(unlinkPrivate(doc, 'README.md', exported, tracked), '[Try it](./dist/docs/TRY_IT.md) and E16');
});

test('links into the private source repository become plain text; the public repository and the site stay linked', () => {
  const doc = 'See [#174](https://github.com/Spectating101/solarpunk-coin/pull/174), [issues](https://github.com/Spectating101/policy-lab/issues) and [the site](https://spectating101.github.io/solarpunk-coin/demo/).';
  assert.equal(unlinkPrivate(doc, 'docs/TRY_IT.md', exported),
    'See #174, [issues](https://github.com/Spectating101/policy-lab/issues) and [the site](https://spectating101.github.io/solarpunk-coin/demo/).');
});
