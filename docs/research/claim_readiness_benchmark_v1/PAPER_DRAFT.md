# Check before you claim or mint: a pre-registered benchmark of readiness screens for household solar energy claims

**Working draft, 6 November 2026.** Christopher Ongko. Code, protocol and results: <https://github.com/Spectating101/solarpunk-coin> (Policy Lab).

## Abstract

Certificates, tariffs and energy tokens all turn a meter file into a paid claim, and documented failures, from backdated solar farms to double-counted output, happen before anyone checks the file against the claim. We present an open five-check readiness screen that tests whether a file supports a declared claim: the amount is in the file, the energy is not claimed elsewhere, the file agrees with an independent record, readings are physically possible, and the site was installed before it produced. We evaluate it in a pre-registered benchmark on all 300 gross-metered homes of Ausgrid's public solar dataset over three years (10,797 home-months, 410,286 assessments), with sixteen planted faults, each scored with and without one independent record. Over-claiming, double-claiming and pre-installation readings were blocked in every non-degenerate case without any second document. Faults that leave a file internally consistent — 10% inflation, a replayed best day, fake night-time output, another home's data — were blocked in 1–30% of cases from the file alone and in 94–100% with one record. Honest claims were blocked in 1.3% of home-months, concentrated in 18 homes whose recorded capacity their output exceeds by up to 65%. Two of eleven predictions failed and are reported. We also show a research token that can be minted only after the screen passes, with two signing keys and the screen's result recorded on chain.

## 1. Introduction

Renewable energy certificates, feed-in tariffs, net-metering credits and energy tokens all turn a meter or inverter file into a claim on energy, and often into money. Each scheme checks that file its own way, and the checking is usually done by people, after the claim has been made. The documented failures sit exactly at that step. In 2024, 7 of the first 11 solar farms admitted to the Glow network had misstated their installation dates to appear newly built; an auditor found it from old satellite imagery, and the farms were removed with US$111,756 in forfeited deposits [1]. The farms were real and did produce power; what was false was a fact outside the data file. Tokenized carbon credits failed in a related way: of more than 21.6 million credits bridged on chain by Toucan, about 28% came from projects with no recent buyers, because nothing screened quality before the token was minted [2]. The largest carbon registry then banned tokens based on retired credits [3]. Certificate systems guard against counting one megawatt-hour twice through registries: Taiwan's T-REC, for example, can be transferred only once [4]. That protects the certificate, not the separate claims an owner can make on the same output elsewhere.

What is missing is a cheap, open screen that runs *before* the claim: given an interval file and a short declaration of what is being claimed, it says whether the file supports the claim, what contradicts it, and what evidence is still missing. Tools for photovoltaic data quality exist [5, 6], and monitoring standards define how plants should be measured [7]. They answer "is this data clean?", not "does this data support this claim, given everything else claimed on the same energy?".

This paper makes four contributions.

1. **A five-check readiness screen** (Section 3), released as open source: the claimed amount is in the file; the energy is not already claimed elsewhere; the file agrees with an independent record such as a bill; every reading is physically possible for the declared equipment; installation and permit records exist and the readings start after them. Every input other than the interval file is treated as a declaration, and a pass is explicitly not a certificate.
2. **A pre-registered benchmark on real meter data** (Sections 4 and 5): all 300 gross-metered homes in Ausgrid's public solar home dataset over three years, with 16 planted faults, three controls and eleven predictions committed to a public repository before the runner was written.
3. **A measurement of what one independent document buys** (Section 6): every fault is scored with and without a single independent record, which separates faults a file can expose on its own from faults that only a second document can expose.
4. **A token-minting reference** (Section 7) in which a test token can be minted only after the screen passes, with two separate signing keys and the screen's result identifier recorded on chain.

## 2. Background and related work

**Claims on household solar output.** A rooftop system's output can be the basis of several distinct claims: a certificate on self-consumed energy, a sale or tariff payment for exported energy, a gross feed-in tariff on all generation (as under the New South Wales Solar Bonus Scheme of 2010–2016, when gross metering like that of the homes studied here was common; the dataset does not record each home's tariff), net-metering credits, and, in crypto projects, token rewards. The claims overlap: exported and self-consumed energy are both parts of generation. A screen must therefore reason about which energy a claim consumes, over which period, and what else has been claimed against it.

**Photovoltaic data quality.** Open libraries such as PVAnalytics [5] and RdTools [6] provide quality control, filtering and degradation analysis for PV time series, and IEC 61724-1 [7] specifies performance monitoring. These operate on data, not on claims; they do not take a declared claim, a list of other claims or an independent record as inputs.

**Granular certificates and tokens.** Hourly matching of certificates to consumption, as promoted by EnergyTag [8], narrows the period over which claims can be netted, which makes period-aware double-claim checks more important. Crypto energy networks each verify their own producers: by installing their own meters and auditing sites, or by reading inverter clouds [1]. None publishes a shared, re-runnable pre-issuance screen.

## 3. The readiness screen

The screen takes normalized interval records (start, end, and any of generation, export, site load and curtailment in kWh, with meter and site identity) and a request with four parts: the **claim** (basis, quantity and period; the basis is generation, export or self-consumption), the **site** (declared capacity, commissioning and grid-connection dates, permit and capacity-evidence references), **other claims** on the same output (each with the energy it covers, a quantity and a period, or `null` if undeclared), and **independent records** (each a period with stated export, import or generation totals). Each check returns PASS, WARNING, MISSING_EVIDENCE or BLOCK; the overall result is the worst of the five. A token mint in Section 7 requires an overall PASS.

1. **CLAIM_WITHIN_FILE.** The energy on the claim's basis is summed over intervals that lie fully inside the claim period. Self-consumption is generation minus export where export is present, otherwise the lesser of generation and load. A claim above that total blocks; intervals only partly inside the period are reported and not counted.
2. **NOT_CLAIMED_ELSEWHERE.** An undeclared list of other claims yields MISSING_EVIDENCE: silence is never read as "none". Each declared claim that consumes the same energy (export and self-consumption are both parts of generation) and overlaps the claim period is assumed to cover *all* energy of its basis inside the overlap window, capped at its own size. This worst case matters for solar: output is concentrated in daylight hours, so prorating an overlapping claim by time, which a first draft did, let double claims through. The claim blocks if it plus the overlapping claims exceeds the energy in the file.
3. **MATCHES_INDEPENDENT_RECORD.** With no record the check reports MISSING_EVIDENCE, because the numbers in one file cannot check their own labels. Otherwise the file's export and generation totals over each record's period are compared with the record within a relative tolerance (5% by default). An export total that disagrees with the record's export but matches its import is reported as a swapped channel.
4. **PHYSICALLY_POSSIBLE.** Each interval's generation and export (plus curtailment) must not exceed declared capacity times duration with a 10% screening margin, and export must not exceed generation. Missing capacity yields MISSING_EVIDENCE.
5. **SITE_RECORDS.** Missing commissioning date, permit or capacity-evidence references (and, for export claims, the grid-connection date) yield MISSING_EVIDENCE. Readings or a claim period that start before commissioning, or export before grid connection, block.

The screen checks declarations for presence and internal consistency. It does not authenticate a meter, bill, permit or registry entry, and its output says so. Its result body is hashed with SHA-256 into a readiness identifier, so the same inputs always give the same identifier.

## 4. Benchmark design

**Pre-registration.** The protocol (`FROZEN_PROTOCOL.json`, SHA-256 `5a7e1ff0…40dc`) was committed and pushed as commit `5b0c9d9` before the benchmark runner existed. It fixes the data, the case construction, both conditions, every fault, and eleven numeric predictions. The runner (commit `628a839`) refuses to run if any source file differs from its pinned SHA-256. Predictions that fail are reported as failed; the protocol was not changed after scoring.

**Data.** Ausgrid's solar home electricity data [9, 10]: half-hourly readings for 300 randomly selected homes with gross-metered rooftop systems, July 2010 to June 2013. Each home has a gross generation channel (GG), a general consumption channel (GC), for some homes a controlled-load channel (CL), and the system capacity recorded on its application for connection. Ausgrid selected homes with a full set of actual readings in the first year and excluded extreme consumers and generators; later years mark rows containing estimates. The homes have no export register, so export claims are not tested.

**Cases.** One case is one customer-month. A case is included if every day of the month has GG and GC rows. Interval labels are interval end times on the local clock and are read as a fixed +10:00 offset; daylight saving is not modelled, which shifts summer timing by an hour without changing totals or per-interval magnitudes. Generation is GG and site load is GC + CL. The honest claim is the exact GG total of the month on the generation basis. The honest site declaration uses the dataset capacity and a commissioning and grid-connection date of 1 July 2010 (Ausgrid states that every system was installed for the whole period), and declares no other claims.

**Conditions.** In **R0** no independent record is supplied. In **R1** one record for the month states generation equal to the true GG total times (1 + *u*), with *u* drawn uniformly from ±2% by a seeded generator. The record is simulated from the unaltered data, because the dataset contains no second document; faults change the claimant's file and declarations, never the record.

**Controls.** CLEAN (honest claim); SPLIT_CLAIM_OK (the claim covers days 1–15, and a declared gross feed-in tariff claim covers the rest of the month: this must not block); UNDECLARED_OTHER_CLAIMS (the list of other claims is omitted: this must never pass).

**Faults.** Inflated claims (+1%, +5%, +20%); double claims (a gross feed-in tariff on the same month's generation at 10% and 100% of the total); a channel swap (household consumption presented as generation); proportional scaling of every generation reading (×1.05, ×1.10, ×1.25, ×1.50, ×2.00); replaying the month's best day over every day; splicing in another home's generation for the same month (a home with a different recorded capacity); declaring half the real capacity; a commissioning date in the middle of the month (readings before installation); and, as a declared gap, adding night-time generation between 00:00 and 04:00 at 10% of capacity. In each file-altering fault the claim equals the altered file's total, so the claimant's arithmetic is consistent and only the evidence is wrong.

**Measures.** A fault is *detected* when the overall result is BLOCK. We also report which checks blocked and the *mint-refused* rate (any result other than PASS), which is what the token gate in Section 7 enforces.

## 5. Results

The run included 10,797 customer-months (three excluded for missing days) and 410,286 assessments, and took 33 minutes on a single CPU core. Table 1 gives the share of cases blocked.

**Table 1.** Share of customer-months blocked, without (R0) and with (R1) an independent record.

| Scenario | R0 | R1 | Blocking check(s) |
|---|---:|---:|---|
| CLEAN (honest) | 1.3% | 1.3% | physical |
| SPLIT_CLAIM_OK (honest) | 1.3% | 1.3% | physical |
| INFLATED_CLAIM +1%, +5%, +20% | 99.4% | 99.4% | within file |
| DOUBLE_CLAIM 10%, 100% | 99.4% | 99.4% | claimed elsewhere |
| SWAP_GG_GC | 94.7% | 99.7% | physical; record |
| SCALE ×1.05 | 1.8% | 50.7% | record |
| SCALE ×1.10 | 2.6% | 99.4% | record |
| SCALE ×1.25 | 22.3% | 99.4% | record; physical |
| SCALE ×1.50 | 73.2% | 99.4% | record; physical |
| SCALE ×2.00 | 95.5% | 99.4% | physical; record |
| REPLAY_BEST_DAY | 1.2% | 99.4% | record |
| CROSS_SITE_SPLICE | 30.4% | 94.1% | record; physical |
| UNDERSIZED_DECLARATION | 95.5% | 95.5% | physical |
| BACKDATED_READINGS | 100% | 100% | site records |
| NIGHT_INJECTION (declared gap) | 1.3% | 100% | record |

UNDECLARED_OTHER_CLAIMS never passed. Without a record, no case of any kind reached an overall PASS: the record check reports missing evidence, so a gate that requires PASS refuses every R0 claim.

**Predictions.** Nine of eleven were confirmed. Two failed. P1 predicted that fewer than 1% of honest claims would block; 1.3% did (142 customer-months), all through the physical check. P6 predicted that fewer than half of channel swaps would be caught without a record; 94.7% were.

**Zero-output months.** Of the 66 customer-months not blocked under the inflated, double-claim and R1 scaling faults, all 66 recorded no generation at all (21 homes). Inflating or scaling zero leaves zero, so these are degenerate cases rather than misses; excluding them, those faults were blocked in every case.

**Honest claims that blocked (exploratory).** The 142 blocked honest customer-months come from 18 of the 300 homes; ten homes account for 94% and six are blocked in at least 12 months. Their peak half-hour output is 1.10 to 1.65 times the capacity recorded on the connection application (median 1.28). This pattern — persistent, home-specific, and well above the 10% screening margin — points to systems enlarged or misrecorded after application, not to measurement noise. For a claim, the right response is the one the screen gives: hold it until the installed capacity is documented.

**Swap detection by system size (exploratory).** Without a record, a swap is caught only when some half-hour of household consumption exceeds what the declared system could generate. Detection falls with size: 99.2% for 1.0–1.5 kWp systems, 98.4% for 1.5–2.0, 92.3% for 2.0–3.0, and 62.3% for 3 kWp and above.

**Cross-check.** An independent Python reimplementation of the inclusion rule and physical screen reproduces the runner's counts exactly: 142 honest blocks, 66 zero-output months and 10,228 swaps caught without a record.

## 6. What an independent record buys

The faults split cleanly into two groups.

**Faults the claim and file expose on their own.** Claiming more than the file shows, claiming energy already under another declared claim, and claiming energy recorded before installation are contradictions between the declaration and the file. They were blocked in every non-degenerate case with or without a record. These checks are cheap and need nothing beyond what the claimant must already state.

**Faults only a second document exposes.** Scaling every reading by 10%, replaying the best day, adding night-time output and splicing in another home's data all produce a file that is internally consistent and physically possible. Without a record they were blocked in 1–30% of cases, and only where the alteration happened to push a reading over capacity. With one record they were blocked in 94–100%. The physical screen helps against gross inflation (×2.0: 95.5%) but is nearly blind to modest inflation (×1.10: 2.6%), because a 10% margin over nameplate capacity leaves room for most homes on most days: residential systems rarely approach nameplate output. Tightening that margin would buy little: the honest-claim results show that recorded capacity is itself wrong for some homes.

Two consequences follow for anyone issuing certificates or tokens against meter files. First, a single independent total for the same period is worth more than any amount of plausibility screening of the file itself; it converts the subtle faults from mostly missed to almost always caught. Second, the swap result, the failed prediction P6, is better news than expected for small systems but does not generalize: detection without a record drops to 62% at 3 kWp, and present-day residential systems are typically larger than this 2010 sample (median 1.5 kWp). For current systems the record matters more, not less.

The 5% record tolerance sets the floor. Inflation of 5% was caught in about half of cases (P8, as predicted), because the simulated record carries up to ±2% of honest disagreement; anything below the tolerance passes by design. A scheme can tighten the tolerance only as far as honest disagreement between meter and bill allows, which this benchmark does not measure.

## 7. Gating a token on the screen

SolarPunk (SPK) is a research token deployed only on the Ethereum Sepolia test network, minted at one token per kWh against an oracle-signed attestation. Before this work its operator cycle signed a record it generated itself, so "verified surplus" was verified by nothing. Two layers now connect minting to the screen.

**Off-chain gate.** An interval file and a request go through the screen; the oracle receives something to sign only if the overall result is PASS. Every earlier gated mint for the same meter and site is added to the request as another claim on the energy it used, so a second file overlapping the first is blocked by NOT_CLAIMED_ELSEWHERE even though its hash differs. The on-chain source hash commits to the evidence, site, basis and period, so the contract itself refuses a replay of the same evidence slice if that ledger is lost.

**On-chain binding.** The deployed SPK contract trusts any single oracle key and keeps a privileged unsigned mint path, so the off-chain gate binds honest operators only. A policy-bound reference token (SPK-REF), run on a local chain, removes both weaknesses without new contract code: its only mint function requires the same EIP-712 permit to be signed by two different keys holding separate roles (a policy signer and a meter signer), and it has no unsigned path. Before each mint the claim is registered in an on-chain claim registry and the readiness identifier is bound as that claim's decision; the permit must carry the same identifier and may not exceed the registered quantity. Anyone holding the evidence and request can therefore recompute the screen and confirm which result allowed a given mint. Eight tests cover the path, including refusal of a single key used twice, of an unauthorized second key, of a different decision identifier and of a quantity above the claim.

What remains trusted is stated rather than hidden: the two signers can collude, the registrar and claim issuer are trusted to register only screened claims, governance can change roles, and the evidence itself remains a declaration. The screen narrows what a dishonest party can get past; it does not make the data true.

## 8. Limitations

- **Synthetic faults.** The faults are transformations chosen to represent known failure patterns. Detection rates describe these transformations; they are not a base rate of real fraud, and a real adversary who knows the screen would choose faults it does not catch (for example, inflation under the record tolerance).
- **Simulated record.** The independent record in R1 is derived from the unaltered data with ±2% noise. Real bills have their own errors, estimated reads and billing periods that do not align with calendar months. R1 is therefore an upper bound on what a record buys.
- **Declarations are not authenticated.** Commissioning dates, permits and other claims are taken as declared. The screen catches inconsistency between a declaration and the file, not a consistent lie; the Glow backdating case [1] was caught by satellite imagery, which no file-based screen replaces.
- **One dataset.** One network, one country, 2010–2013, small gross-metered systems, generation claims only. Export and self-consumption claims, larger systems, batteries and other time zones are untested.
- **Daylight saving** was not modelled; this shifts summer timing by one hour and does not affect any check except a future night-time check.
- **Same author.** The screen, the protocol and the benchmark were written by the same author. Pre-registration constrains the analysis, not the choice of what to test.

## 9. Conclusion

On three years of real data from 300 homes, a five-check readiness screen blocked every non-degenerate case of over-claiming, double-claiming and claiming before installation, with no second document. It wrongly blocked 1.3% of honest home-months, and those blocks concentrate in a handful of homes whose recorded capacity appears to be wrong. The faults that matter most for any scheme that pays per kWh — modest inflation, replayed days, spliced data and fake night-time output — were almost invisible to the file alone and almost always caught with one independent record for the same period. The practical lesson is simple: before a certificate is issued or a token is minted, ask for one independent total, declare every other claim on the same energy, and refuse to treat silence as "none". The screen, the benchmark and a token reference that mints only on a passing screen are open source.

## Reproducibility

All artefacts are in the repository under `docs/research/claim_readiness_benchmark_v1/`: the frozen protocol, aggregate results (`RESULTS.json`), the SHA-256 of every derived customer-month file (`CASE_HASHES.csv`), and the exploratory analysis (`EXPLORATORY.json`). The archive is fetched from its public mirror and verified against its pinned SHA-256; raw rows are not redistributed. `node scripts/claim_readiness_benchmark.mjs --source <dir>` reproduces the run; `python3 -I scripts/claim_readiness_benchmark_explore.py` reproduces the exploratory analysis; `node --test test-node/claim_readiness_benchmark.test.js` checks the committed results against the protocol. The token reference is tested by `npx hardhat test test/SpkReadinessGateV2.test.js`.

## References

1. Glow. *First audit refactor.* <https://glow.org/blog/first-audit-refactor>
2. CarbonPlan. *Zombies on the blockchain* (Toucan crypto offsets analysis). <https://carbonplan.org/research/toucan-crypto-offsets>
3. Verra. *Public consultation on third-party crypto instruments and tokens*, 2022. <https://verra.org/wp-content/uploads/2022/08/Verra-Public-Consultation-on-Crypto-Instruments-and-Tokens.pdf>
4. Reccessary. *Taiwan Renewable Energy Certificate (T-REC).* <https://reccessary.com/En/reccpedia/taiwan-renewable-energy-certificate>
5. PVAnalytics. <https://github.com/pvlib/pvanalytics>
6. RdTools. <https://rdtools.readthedocs.io/en/latest/index.html>
7. IEC 61724-1:2021, *Photovoltaic system performance — Part 1: Monitoring.* <https://webstore.iec.ch/en/publication/65561>
8. EnergyTag. *Standards.* <https://energytag.org/resources/?category=Standards>
9. Ratnam, E. L., Weller, S. R., Kellett, C. M. and Murray, A. T. (2017). Residential load and rooftop PV generation: an Australian distribution network dataset. *International Journal of Sustainable Energy* 36(8), 787–806. doi:10.1080/14786451.2015.1100196
10. Ausgrid. *Solar home electricity data* (2014), archived copy by P. Haessig (2026). <https://pierreh.eu/downloads/Ausgrid_solar_home_data.zip>
