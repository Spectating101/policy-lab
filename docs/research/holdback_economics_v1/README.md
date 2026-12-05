# Holdback economics: does releasing the 4.76% help honest producers without helping cheats?

**30 November 2026 · simulation, not field data.**
- **Code:** `scripts/holdback_economics_sim.mjs`, written by Gemini Hydrogen to a spec, reviewed and
  run here.
- **Reproduce:** `node scripts/holdback_economics_sim.mjs --out <dir>` (deterministic, seed 1).
- **Results:** `RESULTS.json`.

## The question

At evidence level 2, SPK mints 95.238% of proven kWh. The rest used to be destroyed (OLD). Since
29 November it is held, and released after an authenticated utility or retailer statement, but
only up to the energy the statement confirms. The simulation asks three things:
- Does that pay honest producers more?
- Does it leak SPK to producers who inflate their claims?
- Which flagging rule catches cheats without flagging honest producers?

## Model

- **Fleet:** 200 producers over 24 months.
- **Generation:** monthly true generation is lognormal, mean 400 kWh, spread 25%.
- **Honest producers (80%)** claim what their own meter reads, with 0.5%, 2% or 5% error.
- **Inflating producers (20%)** claim true × 1.05 or × 1.10. Half of their claims fail the level-2
  record check and mint nothing.
- **Statements:** a quarterly statement arrives with probability 80%, 95% or 100%. It reports true
  generation with 0.5% error.

The three rules compared:

| Rule | How the 4.762% is treated |
| --- | --- |
| OLD | destroyed |
| NEW_QUARTERLY | the quarter's total is compared with the quarter's claims together (holdback 1.0.0) |
| NEW_PER_CLAIM | each claim against its own reading (holdback 1.1.0) |

## Results (meter error 2%, statements 95%)

SPK per real kWh. Flag shares are under the TOLERANT policy: over-issuance above 2%, or a second
missed deadline.

| Inflation | Rule | Honest | Inflating | Unbacked | Honest flagged | Inflating flagged |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 0% | OLD | 0.950 | 0.464 | 0.0000 | – | – |
| 0% | NEW_QUARTERLY | 0.992 | 0.487 | 0.0035 | 0.6% | 2.5% |
| 0% | NEW_PER_CLAIM | 0.989 | 0.486 | 0.0005 | 1.3% | 2.5% |
| 5% | OLD | 0.950 | 0.487 | 0.0000 | – | – |
| 5% | NEW_QUARTERLY | 0.992 | 0.505 | 0.0070 | 0.6% | 2.5% |
| 5% | NEW_PER_CLAIM | 0.989 | 0.488 | 0.0006 | 1.3% | **2.5%** |
| 10% | OLD | 0.950 | 0.511 | 0.0045 | – | – |
| 10% | NEW_QUARTERLY | 0.992 | 0.529 | 0.0117 | 0.6% | 65% |
| 10% | NEW_PER_CLAIM | 0.989 | **0.511** | **0.0049** | 1.3% | **100%** |

**How to read the "inflating" column:**
- Inflating producers get about 0.5 SPK per real kWh because the model fails half their claims at the record check, whatever the inflation.
- At 0% inflation the "inflating" group is honest claims with that same failure rate, so it is a baseline, not a cheat.
- At 5% inflation the claim's liquid 95.238% roughly equals true energy, so almost no SPK is unbacked. For the same reason the flag rule almost never fires (2.5%).

## What it found

1. **The holdback pays honest producers about 4% more** (0.989 against 0.950 SPK per real kWh).
2. **Version 1.0.0 had a flaw.** Comparing a quarterly total with the claims it named let one
   month's slack fund another month's release. The total could also include months that never
   minted. Inflators gained (0.529 against 0.511), unbacked SPK more than doubled (1.17% against
   0.45%), and only 65% of 10% inflators were flagged.
3. **Per-claim readings close the leak this model tests.** Version 1.1.0 gives each claim its own reading:
   - inflators get exactly what OLD gave them;
   - unbacked SPK returns to within 0.05 points of OLD;
   - every 10% inflator is flagged.

   The protocol was changed to this.
4. **Flagging every over-issuance or missed statement (STRICT) is unusable.** It flags 32–43% of
   honest producers even with good meters. TOLERANT flags about 1% of them.
5. **Limit: producer meters with 5% error.** Even TOLERANT then flags about 84% of honest
   producers, because single months over-read by more than 2%. In the protocol, level 2 already
   requires each claim to match an authenticated utility record, so claims that far off a record
   rarely mint. The noise that matters is then the gap between record and settlement, not the
   producer's meter. Widening the 2% line for poor meters would be the wrong fix: since liquid is
   95.238% of the claim, 2% already lets claims run about 7.1% over before a flag. Systematic bias
   is caught by the cumulative check instead.

## Limits

- **Only non-adaptive cheats are modelled.** A Gemini Neon review found two strategies outside the
  simulation; both are being closed in the protocol:
  - **Steady inflation.** Claims just under 7.1% high keep up to about 1.9% unbacked SPK without
    crossing the per-claim 2% flag line. The fix is a cumulative bias check over a site's last 12
    reconciled claims. Zero-mean meter noise averages out there; steady inflation does not.
  - **Alternating misses.** One small honest reconciliation could reset the missed-deadline count
    between missed statements. The fix is a rolling window of a site's last four outcomes.

- **Assumed parameters:** the generation distribution, the share of inflators and the record-check
  pass rate are assumptions, not measurements.
- **Statement arrival is independent** from quarter to quarter; real billing failures may cluster.
- **Attacks not modelled:** colluding issuers, and forged statements (those are blocked by
  authentication and tested in `applications/energy-claims/test/adversarial.test.mjs`).
