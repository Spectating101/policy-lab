import { afterEach, describe, expect, it } from 'vitest';
import { GITHUB_REPO } from '../constants/contracts';
import { installRepoLinkGuard, isPublicRepoHref, repoPath } from './repoLinkGuard';

describe('repository link guard', () => {
  let stop = () => {};
  afterEach(() => { stop(); document.body.innerHTML = ''; });

  it('reads the repository path from file, folder and workflow links', () => {
    expect(repoPath(`${GITHUB_REPO}/blob/main/README.md#quick-start`)).toBe('README.md');
    expect(repoPath(`${GITHUB_REPO}/tree/main/packages/constraint-core`)).toBe('packages/constraint-core');
    expect(repoPath(`${GITHUB_REPO}/actions/workflows/nasa_keeper.yml`)).toBe('.github/workflows/nasa_keeper.yml');
    expect(repoPath(`${GITHUB_REPO}/issues/new?template=question-or-data.md`)).toBeNull();
    expect(repoPath('research/benchmark-v1/RESULTS.json')).toBeNull();
  });

  it('keeps exported targets and other links, and refuses files the public release does not hold', () => {
    expect(isPublicRepoHref(`${GITHUB_REPO}/blob/main/DOCS.md`)).toBe(true);
    expect(isPublicRepoHref(GITHUB_REPO)).toBe(true);
    expect(isPublicRepoHref('https://example.org/x')).toBe(true);
    expect(isPublicRepoHref(`${GITHUB_REPO}/blob/main/thesis_package/CEIR_FINAL_DIAGNOSIS.md`)).toBe(false);
    expect(isPublicRepoHref(`${GITHUB_REPO}/actions/workflows/nasa_keeper.yml`)).toBe(false);
  });

  it('treats an exported folder as covering its files, with or without a trailing slash', () => {
    expect(isPublicRepoHref(`${GITHUB_REPO}/tree/main/protocol/schema/`)).toBe(true);
    expect(isPublicRepoHref(`${GITHUB_REPO}/blob/main/protocol/schema/case-manifest.v1.schema.json`)).toBe(true);
    expect(isPublicRepoHref(`${GITHUB_REPO}/blob/main/protocol/schemata.json`)).toBe(false);
  });

  it('does nothing without a root', () => {
    expect(() => installRepoLinkGuard(null)()).not.toThrow();
  });

  it('restores a link whose href is changed back to a published file, and hides a list item left empty', async () => {
    document.body.innerHTML = `<ul><li><a id="tile" class="research-link-card" href="${GITHUB_REPO}/blob/main/thesis_package/SPK_V1_EVIDENCE.md">Evidence</a></li></ul>`;
    stop = installRepoLinkGuard(document.body);
    const tile = document.getElementById('tile');
    expect(tile.dataset.unpublished).toBe('hide');
    expect(tile.parentElement.dataset.unpublished).toBe('hide');
    tile.setAttribute('href', `${GITHUB_REPO}/blob/main/DOCS.md`);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(tile.dataset.unpublished).toBeUndefined();
    expect(tile.parentElement.dataset.unpublished).toBeUndefined();
    expect(tile.hasAttribute('title')).toBe(false);
  });

  it('turns dead inline links into text and hides dead buttons, including ones rendered later', async () => {
    document.body.innerHTML = `<p>See <a id="inline" href="${GITHUB_REPO}/blob/main/thesis_package/CEIR_FINAL_DIAGNOSIS.md" target="_blank">the diagnosis</a>.</p>
      <a id="ok" href="${GITHUB_REPO}/blob/main/DOCS.md">Docs</a>`;
    stop = installRepoLinkGuard(document.body);
    const inline = document.getElementById('inline');
    expect(inline.hasAttribute('href')).toBe(false);
    expect(inline.dataset.unpublished).toBe('text');
    expect(document.getElementById('ok').getAttribute('href')).toBe(`${GITHUB_REPO}/blob/main/DOCS.md`);

    const later = document.createElement('a');
    later.className = 'wallet-button';
    later.href = `${GITHUB_REPO}/blob/main/docs/product/HARDWARE_OPERATOR_QUICKSTART.md`;
    document.body.append(later);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(later.dataset.unpublished).toBe('hide');
    expect(later.hasAttribute('href')).toBe(false);
  });
});
