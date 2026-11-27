# E8 — Independent Policy Lab reviewer pilot

**Research prototype; no signed source, certified cashflow or financial issuance.**
E7 source revision: `0a181831bd5000ec5790e3b1dffecac151d91fa2`.
This packet contains no real reviewer observations. It records **your own** assessment.

## How to evaluate without coaching

1. An organizer must provide access to an E7-enabled **development preview**, or
   you can run the E7 branch locally. The live public site does not yet include E7.
2. Open **Verification Hub → Assess evidence**. Do not read the repository's tests,
   scoring script or answer key before finishing; this is a usability evaluation.
3. Evaluate E6c, E6d, E6e and E6f; inspect source, validation, the three policies,
   missing proof and exact decision/receipt identity. Answer tasks T1–T4 and T7–T8.
4. Select **My own energy interval CSV — local only**. Upload
   `sample-unsigned.csv` from this packet; enter declared nameplate **5 kW**.
   Assess under OPEN, PILOT and STRICT, then answer T5–T6. The sample is fictitious.
5. At the bottom of E7, click **Open reviewer response**. For E6f STRICT and
   the provided E8 CSV OPEN, use **Capture decision ID** in the response form.
   The built-in E7 example is a different CSV and does not count.
6. Answer T1–T8 in the response form. Outside reviewers select the "Outside
   evaluator candidate" classification; internal testers leave the default rehearsal.
   Record honest time, whether you used
   the browser without developer guidance, a real decision affected, and obstacles.
   No correct-answer hints are provided in this packet.
7. Download **anonymous E8 response JSON** from the browser and return that file
   to the organizer if you consent. The blank submission-template.json can still
   be filled manually when browser form access is unavailable.
   Do **not** send real meter CSVs, credentials, raw interval exports or PII.
   You may use a random pseudonymous session_id; do not enter your name or email.

Complete before seeing a score. The organizer can run:

    node scripts/e8_independent_evaluation.mjs score --submission submission.json --out score.json

The scoring script checks eight factual judgments and two reproducible decision IDs.
Free-text reasoning, actual independence, decision impact and paid demand are NOT
machine-certified. The external evaluator's identity, independence, incentives,
and real-use context must be verified separately by the organizer, with consent.
An honest failure or incomplete task is valuable data.

## Operator obligations

Use the same E7 revision for every evaluator, pre-register any changes, make the
preview accessible without developer assistance, and timestamp sessions externally.
Do not coach answers, combine internal demos with outside-user results, or present
self-report and hashes as independent third-party validation.

Never grant live issuance or project-finance authority based on this exercise.
