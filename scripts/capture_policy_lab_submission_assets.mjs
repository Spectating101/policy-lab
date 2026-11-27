import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const outputDir = path.resolve(process.argv[2] || '_submission_assets');
const baseUrl = process.env.POLICY_LAB_URL || 'http://127.0.0.1:4173/';

await fs.rm(outputDir, { recursive: true, force: true });
await fs.mkdir(outputDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
const page = await context.newPage();

async function open(url, expected) {
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: expected, exact: true }).waitFor({ state: 'visible' });
}

// The ledger overview no longer contains the former asset 1 (the summary checkpoint).
// Keep that gap explicit in the manifest and V0_1_RC.md; do not substitute another view.
await open(`${baseUrl}#lab`, 'Does the file support the claim?');
if (await page.getByRole('region', { name: 'PUB-AUSGRID-001P · Ausgrid public evidence', exact: true }).count()) {
  throw new Error('The overview checkpoint has returned; review the missing submission asset');
}
await open(`${baseUrl}#build`, 'Run the checks before your own payout step.');
await page.getByRole('region', { name: 'Watch the decision engine on a controlled case', exact: true }).waitFor({ state: 'visible' });

// Asset 2: expanded proof with assessment identity and R1-R4 boundary.
await open(`${baseUrl}?view=full#lab`, 'See the whole programme behind the active decision.');
const checkpoint = page.getByRole('region', { name: 'PUB-AUSGRID-001P · Ausgrid public evidence', exact: true });
await checkpoint.getByText('33.066 kWh', { exact: true }).waitFor({ state: 'visible' });
await checkpoint.getByText('R1 / R2 / R3 / R4', { exact: true }).waitFor({ state: 'visible' });
await checkpoint.screenshot({
  path: path.join(outputDir, '02-outside-data-proof-detail.png'),
});

// Asset 3: explicit settlement failure after a valid bounded claim.
const stressHash = '#case/TYN-001?policy=ENERGY-CASE-PILOT-005&scenario=PROVENANCE-L2-COUNTERFACTUAL&lens=stress';
await open(`${baseUrl}${stressHash}`, 'What happens when declared settlement capacity falls?');
await page.getByRole('button', { name: /40% capacity/i }).click();
await page.getByText('PARTIAL', { exact: true }).waitFor({ state: 'visible' });
await page.screenshot({
  path: path.join(outputDir, '03-settlement-shortfall.png'),
  fullPage: true,
});

// Asset 4: deterministic verification surface.
await open(`${baseUrl}?view=full#verify?tool=lineage`, 'Verify the result from source identity to portable research artifact.');
await page.getByText('Evidence identity retained', { exact: true }).waitFor({ state: 'visible' });
await page.screenshot({
  path: path.join(outputDir, '04-decision-lineage-verification.png'),
  fullPage: true,
});

await context.close();
await browser.close();

const files = (await fs.readdir(outputDir)).sort();
const expectedFiles = ['02-outside-data-proof-detail.png', '03-settlement-shortfall.png', '04-decision-lineage-verification.png'];
if (JSON.stringify(files) !== JSON.stringify(expectedFiles)) {
  throw new Error(`Expected the three surviving Policy Lab submission assets; received ${JSON.stringify(files)}`);
}

const manifest = {
  schema: 'policylab.submission_visual_assets.v1',
  source: 'local deterministic frontend build',
  viewport: { width: 1600, height: 1000 },
  files,
  missingAssets: [{
    file: '01-outside-data-checkpoint.png',
    reason: 'The ledger overview no longer contains the summary outside-data checkpoint. The full-analysis detail remains asset 2.',
  }],
  boundary: 'Screenshots are presentation artifacts. They do not create external validation, stronger source assurance, or new research authority.',
};
await fs.writeFile(path.join(outputDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

console.log(`Captured ${files.length} Policy Lab submission screenshots in ${outputDir}`);
