import test from 'node:test';
import assert from 'node:assert/strict';
import { PUBLIC, selectPublic, unlinkPrivate } from '../scripts/export_public_release.mjs';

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
