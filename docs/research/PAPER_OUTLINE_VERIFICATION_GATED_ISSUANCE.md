# Paper outline: verification-gated issuance

**Working title:** *What each verification step buys: pricing energy-backed issuance by measured
evidence.*

**Status (2026-11-28):** outline. Every number below comes from a result file in this repository.
Before submission the paper needs one thing the repository does not yet have: a real site checked end
to end (see [Before submission](#before-submission)).

## The claim

Schemes that pay or mint against household solar data usually treat verification as pass or fail.
This paper argues for, and measures, a different rule: **issue in proportion to what the evidence
can rule out.** Each verification step is priced by the inflation that still passes it, and issuance
is scaled by that price.

On 300 real homes with planted faults, this keeps issuance at or below about **0.93 units per kWh
that truly exists**, against every attack tested. Honest claims receive about **0.925**.

## Contributions

1. **A stepwise benchmark** of four verification steps on real data with synthetic faults,
   pre-registered with thresholds set on a different year from the one scored:
   - **F0:** the file checks;
   - **F1:** free public-data checks (copied days, night output, sunshine, neighbours);
   - **P:** a shared claim registry;
   - **R:** one independent record, such as a bill or second meter.
2. **A pricing rule:** each evidence level's issuance factor is the reciprocal of the inflation that
   usually still passes it. Level 2 (F0, F1, P plus an authenticated R) gets 95.238%. Benchmark v1
   priced level 1 (F0, F1 and P) at 80%; the fabricated-site attack (contribution 5) shows that no
   factor above zero is safe without an authenticated record, so level 1 is screening only.
   A leakage benchmark measures what that rule issues per real kWh under every fault.
3. **Separating the three claims on one kWh:**
   - **proof:** the energy happened;
   - **attribute:** the green claim;
   - **value:** a token or payment.

   Keeping them apart lets a verified-energy token coexist with national certificates (T-REC) rather
   than double count them. It is implemented both off chain and on chain.
4. **An open, replayable implementation:** every decision is a receipt that replays from its inputs.
   It comes with an 11-principle product standard and a reference product (SolarPunk SPK v2).
5. **The fabricated-site attack.** A site that does not exist, generated from public irradiance, a
   PV model and realistic noise under a fresh key, passes every free check and the registry. The
   inflation benchmark cannot see it, because it only perturbs real meters. Its leakage at level 1 is
   unbounded (every imaginary kWh mints), which sets the rule: free checks screen, only authenticated
   records and signed meters issue. Measured in the pre-registered fabricated-site benchmark
   (`docs/research/fabricated_site_benchmark_v1/`): 99.4% of 2,880 fakes from four realistic forgers
   pass every free check and the copy check, which is 0.79 SPK per fabricated kWh at the retired 80%
   factor. Even a no-weather clear-sky forger passes 98.6%.

**Correction (4 December 2026).** The fabricated-site figures here count only checks that ran and
held. Under that benchmark's own protocol, where a check that cannot run also holds, 99.0% of fakes
pass and 4.0% of honest months are held. See the benchmark README.

## Data and method

- **Ausgrid solar homes:**
  - 300 homes, 10,797 home-months, 3 excluded;
  - postcode centroids (GeoNames);
  - NASA POWER daily irradiance on 1-degree cells.
- **Split and pre-registration:**
  - thresholds are set at the 99.5th percentile of honest 2010-11 months, and rates are scored on
    7,197 home-months of 2011-13;
  - the protocol (`claim_readiness_benchmark_v2/FROZEN_PROTOCOL.json`) was committed before the
    runner existed;
  - 2 of 11 predictions failed, and are reported.
- **Faults:** inflation (×1.05 to ×2), claims above the file, double sales, household use passed
  off as solar, best-day replay (with and without noise), night injection, another home's readings,
  understated capacity, and backdated readings.
- **Additional real-data trials:**
  - PVDAQ systems (sub-daily and real-pass checks);
  - planted faults in a clean real system;
  - an Ausgrid outside-data checkpoint.

## Results to report

**Detection** (`docs/research/claim_readiness_benchmark_v2/README.md`):

| Fault | F0 | + free checks | + registry | + record |
| --- | ---: | ---: | ---: | ---: |
| Honest month held (false alarm) | 1.5% | 2.2% | 2.2% | 1.5% |
| Best day copied across the month | 1.3% | **98.8%** | 98.8% | 99.3% |
| Fake night-time output | 1.5% | **100%** | 100% | 100% |
| Another home's readings claimed | 30.2% | 34.1% | **98.7%** | 94.3% |
| Every reading ×1.10 | 2.7% | 7.4% | 7.4% | **99.3%** |
| Every reading ×1.05 | 2.0% | 3.8% | 3.8% | 50.6% |

**What leaks into issuance** (`docs/research/spk_mint_leakage_v1/README.md`), in SPK per real kWh:

| Claims | No record | With record | Attacker's best |
| --- | ---: | ---: | ---: |
| Honest | 0.777 | 0.925 | 0.925 |
| Every reading +10% | 0.798 | 0 | 0.798 |
| Every reading +25% | 0.551 | 0 | 0.551 |

**What a site that does not exist gets through** (`docs/research/fabricated_site_benchmark_v1/README.md`):

| Forger | Passes free checks + copy check |
| --- | ---: |
| Clear sky, no weather | 98.6% |
| NASA sunshine x performance ratio | 100% |
| One neighbour's file, ±3% noise | 98.5% |
| Two neighbours blended | 100% |
| Last year's file, rescaled by this year's sunshine | 99.0% |
| Honest homes (held) | 2.2% held |

**Findings to state plainly:**
- **The free checks** stop replay and night injection almost completely. They do not lower the
  uniform inflation that usually passes (×1.25 for both file and free checks). Benchmark v1 priced
  level 1 at 80% for that reason; the fabricated-site attack makes it 0.
- **One independent record** is the step that stops uniform inflation, catching even 5% about half
  the time.
- **Under the pricing rule** an attacker's best is below what an honest site with a record receives.
- **No public-data rule fixes it (post hoc).** Tightening thresholds until 20% of honest homes are
  held still lets 78–99% of fakes pass. A weather-coherence check (do the half-hour clouds match the
  neighbours'?) stops forgers who skip the weather, but not those using public sunshine or real
  files.
- **Free checks cannot price a site that does not exist.** Fabricated sites pass more often than
  honest ones are held. So the free checks are a screen, and issuance needs an authenticated record
  or a signed meter.

## Discussion

- **Pricing by measured evidence:** this generalises to any scheme that pays against self-reported
  physical data, such as metering for certificates, tariffs and resource tokens.
- **Layers instead of exclusivity:** this is how a value token can live alongside a certificate
  registry.
- **Hourly matching:** time provenance kept in hour pools lets a fungible token support hourly
  matching for compute loads. Storage shifts it to night hours.

## Limitations

- **Simulated second record:** the independent record in the benchmark is simulated, not a real
  bill.
- **Weather calibration:** it covers Sydney (Ausgrid) only; other climates need their own.
- **Real fleets:** no real fleet has run the full issuance pipeline yet.
- **Weather-only holdout:** the earlier holdout failed (+15.79% against a 15% threshold).
- **Declared facts:** site details are recorded as declared, not authenticated; independent records
  now must be signed by a registered issuer to count. Evidence level 3 (a signed
  meter the claimant does not control) is implemented but not yet measured.

## Before submission

1. **Run one real site (or fleet) through the full pipeline** and report it as an outside-data case.
   Candidates: Yuan Ze University's campus systems (requested), MCUT, Pecan Street, Heriot-Watt.
2. **Replace the simulated record with real bills** for a subset, if a data partner provides them.
3. **Archive the code and protocols with a DOI** (Zenodo, from the public `policy-lab` release), so
   that the pre-registration order can be checked without the private history.

## Candidate venues

Energy informatics and applied-energy venues that take measurement and verification work, for
example *Energy Informatics*, *Applied Energy*, ACM e-Energy, or IEEE SmartGridComm. The choice
depends on whether a real-site case is ready.
