import { chromium } from 'playwright';

const target = process.env.POLICY_LAB_URL || 'https://spectating101.github.io/solarpunk-coin/demo/';
const expectedTitle = /Policy Lab/i;
const OUTSIDE_CASE_ID = 'PUB-AUSGRID-001P';

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });

try {
  const response = await page.goto(target, { waitUntil: 'networkidle', timeout: 60_000 });
  if (!response || !response.ok()) {
    throw new Error(`Policy Lab returned ${response?.status() ?? 'no response'} at ${target}`);
  }

  if (!expectedTitle.test(await page.title())) {
    throw new Error(`Unexpected page title: ${await page.title()}`);
  }

  const brandName = page.locator('.brand-name');
  await brandName.waitFor({ timeout: 20_000 });
  if ((await brandName.textContent())?.trim() !== 'Policy Lab') {
    throw new Error(`Unexpected live brand: ${(await brandName.textContent())?.trim() || 'missing'}`);
  }
  // The scheduled smoke also runs from main before the redesign is deployed. Recognize
  // only these two named layouts, and retain the old layout's specific checks for rollout.
  const ledgerHeading = 'Does the file support the claim?';
  const ledgerLayout = await page.getByRole('heading', { level: 1, name: ledgerHeading, exact: true }).count() === 1;
  const overviewHeading = ledgerLayout ? ledgerHeading : 'Can real-world evidence justify a financial claim?';
  await page.getByRole('heading', { level: 1, name: overviewHeading, exact: true }).waitFor({ timeout: 20_000 });
  const overview = ledgerLayout
    ? page.getByRole('main', { name: overviewHeading, exact: true })
    : page.getByRole('main').filter({ has: page.getByRole('heading', { level: 1, name: overviewHeading, exact: true }) });
  if (ledgerLayout) {
    const ledger = overview.getByRole('region', { name: 'Site A, 18 August 2025', exact: true });
    await ledger.getByRole('heading', { name: 'Reconciliation', exact: true }).waitFor();
    await overview.getByRole('heading', { name: 'Tested on 300 homes, with the predictions written down first.', exact: true }).waitFor();
    await overview.getByRole('heading', { name: 'What a pass means', exact: true }).waitFor();

    // Exercise the real ledger controls with a keyboard, including the native radio group.
    const claim = ledger.getByRole('slider', { name: 'Generation claimed', exact: true });
    await claim.focus();
    await claim.press('End');
    if (await claim.inputValue() !== '240') throw new Error('Ledger claim slider did not respond to End');
    await ledger.getByText('Result: does not balance.', { exact: true }).waitFor();
    await claim.fill('150');
    const undeclared = ledger.getByRole('radio', { name: 'Not declared', exact: true });
    await undeclared.focus();
    await undeclared.press('ArrowRight');
    if (!await ledger.getByRole('radio', { name: 'None', exact: true }).isChecked()) {
      throw new Error('Ledger radio group did not respond to ArrowRight');
    }
    for (const name of ['A second meter read 181.90 kWh that day', 'Installation date, permit and capacity papers']) {
      const checkbox = ledger.getByRole('checkbox', { name, exact: true });
      await checkbox.focus();
      await checkbox.press('Space');
      if (!await checkbox.isChecked()) throw new Error(`Ledger checkbox did not respond to Space: ${name}`);
    }
    await ledger.getByText('Result: ready.', { exact: true }).waitFor();
  } else {
    const brandMark = page.locator('.brand-mark');
    if ((await brandMark.textContent())?.trim() !== 'P') throw new Error('Unexpected classic brand mark');
    const summaryCheckpoint = overview.getByRole('region', { name: `${OUTSIDE_CASE_ID} · Ausgrid public evidence`, exact: true });
    await summaryCheckpoint.getByText('Outside-data checkpoint · machine-observed', { exact: true }).waitFor();
    await summaryCheckpoint.getByText('33.066 kWh', { exact: true }).waitFor();
    for (const name of ['Change one condition', 'Live claim journey', 'Current explanation']) {
      await overview.getByRole('heading', { level: 2, name, exact: true }).waitFor();
    }
  }

  // The four-page site keeps the controlled cases on Build on it; the classic layout kept them on the overview.
  const siteRoot = target.replace(/[?#].*$/, '');
  if (ledgerLayout) {
    await page.goto(`${siteRoot}#build`, { waitUntil: 'networkidle', timeout: 60_000 });
    await page.getByRole('heading', { level: 1, name: 'Run the checks before your own payout step.', exact: true }).waitFor({ timeout: 20_000 });
  }
  const consoleRegion = ledgerLayout
    ? page.getByRole('region', { name: 'Watch the decision engine on a controlled case', exact: true })
    : overview.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'Change one condition', exact: true }) });
  if (ledgerLayout) {
    for (const name of ['Conditions', 'What the claim becomes', 'Why']) {
      await consoleRegion.getByRole('heading', { level: 3, name, exact: true }).waitFor();
    }
  }

  // Native wrapping labels include option text, so a Case field label is
  // either ambiguous (substring match hits Open Case Demonstration) or empty
  // (exact match). The combobox accessible name is the visible field title.
  const caseSelect = consoleRegion.getByRole('combobox', { name: 'Case', exact: true });
  const assuranceSelect = ledgerLayout
    ? consoleRegion.getByRole('combobox', { name: 'Proof level', exact: true })
    : consoleRegion.getByRole('combobox', { name: 'Proof / assurance', exact: true });
  const policySelect = consoleRegion.getByRole('combobox', { name: 'Policy', exact: true });

  for (const [name, select] of [
    ['case', caseSelect],
    ['assurance', assuranceSelect],
    ['policy', policySelect],
  ]) {
    await select.waitFor({ timeout: 10_000 });
    const optionCount = await select.locator('option').count();
    if (optionCount < 1) throw new Error(`Live ${name} selector has no options`);
  }

  const policyValues = await policySelect.locator('option').evaluateAll((options) => options.map((option) => option.value));
  if (!policyValues.includes('LAB-CASE-OPEN-004')) {
    throw new Error('Current open research policy is missing from the live selector');
  }
  await policySelect.selectOption('LAB-CASE-OPEN-004');

  const caseValues = await caseSelect.locator('option').evaluateAll((options) => options.map((option) => option.value));
  if (caseValues.includes(OUTSIDE_CASE_ID)) {
    throw new Error(`${OUTSIDE_CASE_ID} was silently promoted into the controlled interactive case pack`);
  }

  const consequence = consoleRegion.locator(ledgerLayout ? '.lg-decision .lg-stamp' : '.platform-decision-mark strong');
  const admittedWords = ledgerLayout ? 'admit with limit' : 'ADMIT WITH LIMIT';
  const blockedWords = ledgerLayout ? 'blocked' : 'BLOCKED';
  await consequence.getByText(admittedWords, { exact: true }).waitFor({ timeout: 15_000 });
  const decisionText = (await consequence.textContent()).trim();
  const assuranceOptions = await assuranceSelect.locator('option').evaluateAll((options) => options.map((option) => option.value));
  await policySelect.selectOption('ENERGY-CASE-PILOT-005');
  await assuranceSelect.selectOption('PROVENANCE-L0-BASE');
  await consequence.getByText(blockedWords, { exact: true }).waitFor();
  await assuranceSelect.selectOption('PROVENANCE-L2-COUNTERFACTUAL');
  await consequence.getByText(admittedWords, { exact: true }).waitFor();
  await assuranceSelect.selectOption('PROVENANCE-L0-BASE');
  await consequence.getByText(blockedWords, { exact: true }).waitFor();

  const investigationButton = consoleRegion.getByRole('button', { name: 'Continue the investigation', exact: true });
  await investigationButton.waitFor({ timeout: 10_000 });

  // The public checkpoint is in full analysis; the four-page site reaches it by URL or the archive page.
  if (ledgerLayout) await page.goto(`${siteRoot}?view=full#lab`, { waitUntil: 'networkidle', timeout: 60_000 });
  else await overview.getByRole('button', { name: 'Open full analysis', exact: true }).click();
  await page.getByRole('heading', { level: 1, name: 'See the whole programme behind the active decision.', exact: true }).waitFor();
  const checkpoint = page.getByRole('region', { name: `${OUTSIDE_CASE_ID} · Ausgrid public evidence`, exact: true });
  await checkpoint.getByText('Outside-data checkpoint · machine-observed', { exact: true }).waitFor();
  await checkpoint.getByText('33.066 kWh', { exact: true }).waitFor();
  await checkpoint.getByText('L0', { exact: true }).waitFor();
  await checkpoint.getByText('R1 / R2 / R3 / R4', { exact: true }).waitFor();

  console.log(JSON.stringify({
    status: 'PASS',
    target,
    title: await page.title(),
    liveBrand: (await brandName.textContent())?.trim(),
    overviewHeading,
    ledgerKeyboardResult: ledgerLayout ? 'Ready' : null,
    outsideDataCheckpoint: OUTSIDE_CASE_ID,
    outsideDataCheckpointVisible: true,
    outsideDataCheckpointView: 'full analysis',
    outsideDataSeparatedFromControlledPack: true,
    interactiveDecision: decisionText,
    interactiveCases: caseValues.length,
    policies: policyValues.length,
    assuranceScenarios: assuranceOptions.length,
    checkedAt: new Date().toISOString(),
  }, null, 2));
} finally {
  await browser.close();
}
