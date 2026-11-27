# Bring your own data: Policy Lab plug-in guide

Policy Lab takes interval data about a source of energy, applies a written policy, and tells you how much of a claim that data can justify and what stops it going further. This guide gets you from a CSV to a decision and a report in a few minutes, with nothing to install except Node 22 (the version the repo is tested on; earlier versions are untested).

It is a research tool. Read [What this does not do](#what-this-does-not-do) before you rely on a result.

## Two minutes: run the sample

```bash
git clone https://github.com/Spectating101/solarpunk-coin
cd solarpunk-coin
node scripts/policy_lab_assess.mjs \
  --csv examples/data/sample-interval.csv \
  --capacity-kw 3 \
  --settlement-fraction 0.4 \
  --out out/sample
```

Open `out/sample/report.md`. It gives the result, the rule that decided it, what would change it, and what it does not mean. The sample is invented data.

## Run your data

You need a CSV with one row per measurement interval.

| Column | Needed | Notes |
|---|---|---|
| a timestamp | yes | Interval start. Must carry a time zone (`Z` or `+10:00`). If yours does not, pass `--assume-utc-offset +10:00`; the report records the choice. |
| `generation_kwh` and `site_load_kwh` | one of two | Surplus is read as generation minus load in each interval. |
| `export_kwh` | one of two | Use this instead if you have metered export. |
| `window_end` | no | If absent, the interval length is inferred from timestamp spacing, or set with `--interval-minutes`. |
| `quality_score` | no | 0 to 1 per interval. Mark estimated or substituted values low. See [Estimated data](#estimated-data). |
| `meter_id`, `site_id`, `cumulative_kwh`, `curtailed_kwh` | no | Used for duplicate and counter checks. |

Common column names are recognised automatically. Otherwise map them:

```bash
node scripts/policy_lab_assess.mjs --csv mine.csv --out out/mine --capacity-kw 5 \
  --map "timestamp=Time,generation_kwh=PV kWh,site_load_kwh=House kWh,quality_score=Q"
```

`--capacity-kw` is the system's nameplate size. The built-in policies cap a claim by a physical upper bound derived from it.

Choose a policy with `--policy`: `LAB-CASE-OPEN-004` (default, evidence gates only), `ENERGY-CASE-PILOT-005` (needs signed evidence at L2 or better) or `ENERGY-CASE-STRICT-006` (needs L4 and corroboration). Your own policy goes in with `--policy-file`; it must not reuse a built-in id with different contents.

The pilot and strict policies will always return `BLOCKED` on your data, because the tool always classifies it as L0. That is the point of them: the ladder in the report shows what they would admit if the evidence existed.

### What you get

| File | Contents |
|---|---|
| `report.md` | Plain-language result, why, what would change it, limits |
| `assessment.json` | The same, machine-readable |
| `decision.json`, `receipt.json` | The engine's decision and a receipt (no raw data) |
| `policy.json` | The exact policy used, with its hash |
| `attestation.intoto.json` | An unsigned [in-toto](https://in-toto.io) Statement: evidence digest as subject, the decision as predicate, no raw data. Sign it with your own tooling. |
| `evidence-envelope.json` | Your intervals as the engine saw them. **Contains your data.** |
| `case.json`, `contexts.json`, `provenance.json` | The remaining inputs a second party needs to re-run the decision |
| `settlement.json` | Only with `--settlement-fraction` |

Running the same command on the same file gives the same decision id. The `determinism check` line confirms that two evaluations inside one run agreed; it is not an independent reproduction. Use the verifier below for that.

## Checking someone else's result

If you are given an assessment folder, you do not need the original CSV to check it:

```bash
node scripts/policy_lab_verify_assessment.mjs --dir out/mine
```

It re-derives the decision from the stored evidence, case, context, provenance and policy, then rebuilds the summary, receipt and attestation from that decision and requires them to match field for field. It also checks that `report.md` states the same result, that the case window equals the evidence window, that a built-in policy id carries the built-in contents, and that the evidence file bytes match the attestation. Editing any one file, such as an interval, the policy, the decision, the report or the assurance level, fails.

A pass means the folder is internally consistent and the decision follows from the inputs it contains. It does **not** mean the data is true, and it does not prove the inputs are the author's originals: someone who edits the evidence and regenerates every hash produces a folder that passes. If you were told the evidence or policy hash in advance, pin it:

```bash
node scripts/policy_lab_verify_assessment.mjs --dir out/mine \
  --expect-evidence-hash <sha256> --expect-policy-hash <sha256>
```

Comparing `source_file.sha256` in `assessment.json` with the CSV you hold closes the same gap for the raw file.

## Reading the result

- **Admit up to N.** The policy's gates passed and N is the smallest of its quantity ceilings. The report names the ceiling that binds.
- **Blocked.** A gate failed. The report names it. A blocked result sets no quantity.
- **The ladder.** Your data is always treated as L0, because Policy Lab does not accept a self-declared assurance level. The ladder table shows what each policy would do at L1 to L4. It is a what-if that tells you what evidence would change the outcome, and the report lists what the next level requires.

## Estimated data

If some intervals are estimates or substitutes, mark them with a low `quality_score`. The built-in policies do not read it, so by default that surplus is counted at full weight, and the report says so. To exclude it, use a policy with the `QUALITY_FILTERED_CAPACITY` rule:

```bash
node scripts/policy_lab_assess.mjs --csv mine.csv --out out/mine --capacity-kw 5 \
  --policy-file examples/policies/EXAMPLE-QUALITY-FILTER-001.json
```

Copy that file to write your own policy. Rules are chosen from the built-in calculators listed in `packages/constraint-core/src/constraints.js`.

## Checking the haircuts against paired measurements

The multipliers for L1 to L4 (0.4, 0.7, 0.88, 0.95) are authored policy numbers. They have not been calibrated against real measurement error. If you hold the same sites and windows measured by two chains of different assurance, you can test them:

```bash
node scripts/policy_lab_paired_calibration.mjs \
  --csv examples/paired/paired-measurements.example.csv --out out/paired
```

The CSV has `site_id, window, tier, primary_kwh, reference_kwh`. `tier` is the declared assurance of the primary chain; `reference_kwh` is what an independent, higher-assurance chain measured. For each tier the report shows how often the declared multiplier stayed within the reference, the multiplier that would have held at your target coverage (`--target-coverage`, default 0.95), and a verdict. Sites are the unit of independence. The verdict uses the more cautious of a site-block bootstrap and a Wilson bound that treats each site as one trial, so a handful of clean windows cannot read as proof: `SUPPORTED` at a 0.95 target needs roughly 73 sites with no failures, and a smaller clean sample is `INCONCLUSIVE`. A tier with fewer than 30 sites gets `INSUFFICIENT_DATA`, and a tier whose primary quantities are all zero gets `NO_DATA`. Empty cells and `L0` rows are rejected.

## What this does not do

- **It does not prove the data is true.** Custody, meter identity and operator identity are not established. Assurance L0 means exactly that.
- **It does not address additionality, baselines, double counting or data fraud**, and it does not say who should assign an assurance level. A policy can be satisfied by data that is wrong in all of those ways.
- **It is not a certificate or a legal instrument.** It does not issue anything, value anything in money, or settle anything.
- **The cap is not a forecast.** The admitted maximum bounds a quantity backed by an observed past window. On a year of public data, reading it as next week's delivery would have been wrong about half the time at L4 (see `docs/research/POLICY_LAB_AUSGRID_BACKTEST_2026-10-11.md`).
- **The haircuts are not calibrated** unless you calibrate them. See the section above.
- **It is not endorsed or governed.** The built-in policies are researcher-declared configurations.

## Privacy and misuse

- Everything runs on your machine. The tools make no network requests and send nothing anywhere.
- Meter and household consumption data can identify people. Remove names, addresses and account numbers, and only process data you are entitled to use. `PRIVACY.md` covers the same boundary for the browser workbench.
- `evidence-envelope.json` holds your raw intervals. Treat it as the original data.
- Do not present a report as a certification, an audit result or evidence that a claim is valid. It shows what a stated policy does with stated data.
- Do not use it to set a price, issue a token or approve a payment on its own.
- The report, `assessment.json` and the attestation carry the source file name and case id exactly as you gave them. Rename them first if they identify a person or a household.

## When something fails

| Message | Fix |
|---|---|
| `needs --capacity-kw` | Give the nameplate kW, or use a policy file with no resource ceiling |
| `timestamp(s) have no time zone` | Add `Z` or an offset to the data, or pass `--assume-utc-offset` |
| `no timestamp column found` | The message lists your columns; pass `--map timestamp=<column>` |
| `need export_kwh, or generation_kwh and site_load_kwh` | Map the columns that hold them |
| `value(s) are not numbers` | A numeric column holds text such as `E` or `85%`. Fix it or leave the cell empty if the value is missing |
| `CSV row N has X cells, expected Y` | A row has a stray comma or a missing field |
| `policy file uses the id of built-in ...` | Give your policy its own id |
| Duplicate windows after `--assume-utc-offset` | Local wall-clock data across a daylight-saving change repeats an hour. Supply timestamps with their real per-row offsets |
| Result is `BLOCKED` with `ZERO_BLOCKERS` | The reader rejected rows or found overlapping or duplicate windows; see the diagnostics in the report |
