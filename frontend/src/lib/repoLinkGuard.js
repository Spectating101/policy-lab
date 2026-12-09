import { GITHUB_REPO } from '../constants/contracts';
import { paths } from '../constants/publicRepoLinks.json';

// Links into the public repository whose target the public release does not export open a GitHub 404.
// The guard turns them into plain text (links inside a sentence) or hides them (links drawn as
// buttons, tiles or cards), so a visitor never meets a dead end. scripts/site_repo_links.mjs keeps
// the list of exported targets; a folder in that list covers everything under it.
const PUBLIC = paths.map((entry) => entry.replace(/\/+$/, ''));
const PUBLIC_SET = new Set(PUBLIC);
const PREFIX = /^(?:blob|tree)\/main\/(.+)$/;
const WORKFLOW = /^actions\/workflows\/(.+)$/;
const MARK = 'unpublished';
const TITLE = 'Not in the public repository';

/** The repository path a link points at, or null when it is not a link to a repository file. */
export function repoPath(href) {
  if (!href || !href.startsWith(`${GITHUB_REPO}/`)) return null;
  const rest = href.slice(GITHUB_REPO.length + 1).split(/[?#]/)[0];
  const file = rest.match(PREFIX);
  if (file) return decodeURIComponent(file[1]).replace(/\/+$/, '');
  const workflow = rest.match(WORKFLOW);
  return workflow ? `.github/workflows/${workflow[1]}` : null;
}

/** True when the link is fine to follow: not a repository file link, or one the public release exports. */
export function isPublicRepoHref(href) {
  const target = repoPath(href);
  return target === null || PUBLIC_SET.has(target) || PUBLIC.some((folder) => target.startsWith(`${folder}/`));
}

// A link that sits in running text reads as text once disarmed; anything laid out as a box would
// stay on the page as a dead tile, so it is hidden, and so is a list item left with nothing else in it.
function drawnAsBox(anchor) {
  const view = anchor.ownerDocument.defaultView;
  const display = view ? view.getComputedStyle(anchor).display : '';
  return (display && display !== 'inline') || /(button|card|cta)/i.test(anchor.className || '');
}

function soleChildOfListItem(anchor) {
  const parent = anchor.parentElement;
  return parent && parent.tagName === 'LI' && parent.children.length === 1 && parent.textContent.trim() === anchor.textContent.trim() ? parent : null;
}

function restore(anchor) {
  if (!anchor.dataset[MARK]) return;
  delete anchor.dataset[MARK];
  if (anchor.title === TITLE) anchor.removeAttribute('title');
  const item = anchor.parentElement;
  if (item && item.dataset[MARK]) delete item.dataset[MARK];
}

function guard(anchor) {
  const href = anchor.getAttribute('href');
  if (isPublicRepoHref(href)) {
    restore(anchor);
    return;
  }
  anchor.removeAttribute('href');
  anchor.removeAttribute('target');
  anchor.title = TITLE;
  if (drawnAsBox(anchor)) {
    anchor.dataset[MARK] = 'hide';
    const item = soleChildOfListItem(anchor);
    if (item) item.dataset[MARK] = 'hide';
  } else {
    anchor.dataset[MARK] = 'text';
  }
}

function sweep(node) {
  if (!node || node.nodeType !== 1) return;
  if (node.matches('a[href]')) guard(node);
  node.querySelectorAll('a[href]').forEach(guard);
}

/** Guard every link now and as the app renders more. Returns a function that stops watching. */
export function installRepoLinkGuard(root = document.body) {
  if (!root) return () => {};
  sweep(root);
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes') sweep(record.target);
      else record.addedNodes.forEach(sweep);
    }
  });
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
  return () => observer.disconnect();
}
