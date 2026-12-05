#!/usr/bin/env node
// Stage the public GitHub Pages site.
//
//   node scripts/stage_pages_site.mjs <empty-output-dir>
//
// The site serves the built demo, the root redirect, and only those documents under docs/ that
// the public release already publishes (export_public_release.mjs). Everything else under docs/
// stays private: grants, outreach, thesis, submissions and operations notes among them.
// Paths are kept as they are below docs/, so existing links to public pages keep working.
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { selectPublic } from './export_public_release.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE_ONLY = Object.freeze(['docs/index.html', 'docs/.nojekyll']);

/** The files under docs/ that the site serves, apart from the built demo. */
export function selectSite(files) {
  const allowed = new Set(selectPublic(files));
  return files.filter((file) => file.startsWith('docs/') && !file.startsWith('docs/demo/')
    && (SITE_ONLY.includes(file) || allowed.has(file)));
}

// The demo is copied from disk, not from the git index, because a fresh build adds new asset names.
async function walk(directory) {
  const entries = await readdir(path.join(root, directory), { withFileTypes: true });
  const found = await Promise.all(entries.map((entry) => {
    const file = `${directory}/${entry.name}`;
    return entry.isDirectory() ? walk(file) : [file];
  }));
  return found.flat();
}

export async function stage(out) {
  const target = path.resolve(out);
  await mkdir(target, { recursive: true });
  if ((await readdir(target)).length) throw new Error(`output directory is not empty: ${target}`);
  const tracked = execFileSync('git', ['ls-files', '-z', 'docs'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  const files = [...selectSite(tracked), ...await walk('docs/demo')];
  if (!files.includes('docs/demo/index.html')) throw new Error('docs/demo/index.html is missing: build the demo first');
  for (const file of files) {
    const destination = path.join(target, file.slice('docs/'.length));
    await mkdir(path.dirname(destination), { recursive: true });
    await copyFile(path.join(root, file), destination);
  }
  return files;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = process.argv[2];
  if (!out) throw new Error('usage: stage_pages_site.mjs <empty-output-dir>');
  const files = await stage(out);
  console.log(`pages_site files=${files.length} -> ${path.resolve(out)}`);
}
