# E1–E5c cross-case source and evidence release audit

**Research integrity PASS, production/investment/policy-effect certification NOT authorized.**

This controls internal consistency, not independent authenticity of the third-party source PDFs or empirical causality.

## Results

- Cross-case source and financial scope invariants passed: 12/12
- E1 June dataset exactly matches all 720 corresponding annual Germany E3 input hours
- Full offline byte-replay: 8 stage scripts, 17 output files matched

## Research gates

| Gate | Assessment | Required follow-up |
|---|---|---|
| G1 source and coverage SHA-256 | PASS | All eight pinned research stages have corresponding frozen inputs; raw publisher legal/source authentication remains separate |
| G2 cross-case integrity | PASS | Shares German price dataset, validates unit denominators, requires modeled claim labels and consistent observed OMIE figures |
| G3 independent output regeneration | PASS | All eight scripts replay locally into isolated temporary directories and byte-match frozen CSV/JSON/Markdown |
| G4 actual reported payment categories | QUALIFIED | Germany TSO PDF source totals; Spain OMIE 2025 source monthly table visually rechecked against official PDF page 37 on 20 Oct 2026; independent external review still required |
| G5 site-specific investor viability | BLOCKED | No actual project cash-flow metering, 25-year price forecast, CAPEX, lender DSCR or bankable PPA |
| G6 final consumer/taxpayer cost incidence | BLOCKED | No purchasing-unit to retail pass-through, household income or full public fiscal reconciliation |
| G7 causal societal welfare | BLOCKED | No counterfactual market clearing, grid, emissions, induced investment or distributional analysis |
| G8 external CI/review/licensing | UNVERIFIED | GitHub Actions cloud CI and independent code/data-licensing audit not established |

## Research evidence type and first outstanding uncertainty

| Stage | Observed | Unverified / modeled |
|---|---|---|
| E1 | Observed German June spot price and PV system output | PV+storage and project values modeled |
| E2 | Observed German/Spanish June spot and aggregate solar | PV-versus-aggregate-solar technology comparability unverified |
| E3 | Observed German full-2025 spot and system PV | System max-normalized PV is not site yield; 25-year repeated-market finance is illustrative |
| E4a | Observed German 2025 wholesale prices | Synthetic 1 MWh/day task and hindsight battery/flex dispatch are not observed customer savings |
| E4b | Observed German 2016 OPSD equipment submeter data | 2016 shapes transplanted onto 2025 prices; process controllability and tariffs hypothetical |
| E5a | Observed German market inputs | CfD and PPA terms, public cash and household recipient allocations modeled |
| E5b | Official DE/ES auction awards and actual OMIE 2025 annual settlement | Award vintages mismatched; no contemporaneous comparable investment outcome |
| E5c | Actual German 2025 EEG payment categories and Spain REER 2025 monthly settlements | Financing recipients and denominators differ; no customer bills; monthly PDF manually transcribed |

## Cross-case assertions checked automatically

- Source snapshots have 720 June, 8760 calendar-year, 720 Spanish and 8730 OPSD measured-derived hours
- E1 June and E2 Germany are identical observed hourly-market metrics
- E1 entire June UTC observation set matches June subset of annual Germany without changing time zones
- E3, E4a, E4b and E5a all replay identical 2025 German annual price snapshot
- E4b OPSD measured 2016 series distinct from synthetic 2025 price series
- E3 year-one merchant PV scenario and E5a merchant settlement use same shaped solar asset
- E4a battery is grid-charged fixed-load service and cannot be added to E3 solar-only investment return
- E5a CfD and PPA are hypothetical transfers and hourly ledger has all expected rows
- E5b observed 2025 OMIE settlement amounts exactly match E5c annual operator accounting
- E5b Spain 2021 awards cannot be passed off as 2025 operational eligible generation
- E5c fiscal and technical payment categories have mathematically consistent units but different accounting scope
- E5c Spain actual REER cost allocation is divided by purchasers’ demand, not generators’ energy

## Financial meaning of the cross-country evidence

German 2025 EEG feed-in remuneration of EUR 8.928bn for 39.08 TWh and floating-market-premium support of EUR 1.776bn on 23.94 TWh are **different categories**, drawn from an old- and new-cohort fleet. The derived feed-in payment per eligible MWh is not new PV LCOE, and a premium €/MWh excludes spot-market sales. The provisional German EUR 16.5bn federal funding of ALL EEG is a separate fiscal account, not a double-entry match to these solar-only amounts.

Spain OMIE 2025 REER settlements began for first registered operational installations in March, and report EUR 1.392m of operator settlement income, while allocating EUR 335,490 net deficit across 189,443,474 MWh of **domestic acquiring-unit demand**, not REER generator production. The resulting approximately EUR 0.001771/MWh cannot be compared to Germany EEG producer remuneration €/MWh. Spain REER bidder awards in 2021 also are not the observed operating 2025 plant cash receipts.

The E3 modeled year-one German solar-only merchant receipt and E5a hypothetical merchant revenue coincide within per-hour ledger rounding because they deliberately use the same modeled system-shaped 1MW PV profile. This verifies model consistency, not that an actual PV plant earned that receipt.

Important evidence-origin limitation: the E5c monthly OMIE PDF values were manually transcribed with rounding checks. Exact re-running of source-extraction code alone is NOT an independent human validation of every original monthly printed table cell. The German TSO XLSX is pinned by source hash for cross-reference and is not claimed to be independently parsed cell-by-cell.

## Reproduction

Run npm run research:europe:release-audit and npm run research:europe:release-audit-test on Node.js 22. The audit re-executes all eight stage runners in temporary directories by default, checks exact frozen file bytes and SHA-256, then deletes only temporary replay files. To skip expensive replay for diagnosis, pass --replay=false, but this does not satisfy G3.

Current governance: R1–R4 claim-admission and the Policy Lab public UI remain unchanged; no investment or policy-impact monetary claim admitted, no merge or production deployment, and GitHub-hosted CI / external licensing approval remains unverified.

## Next high-value gates

Independent source review of OMIE p37 monthly cells and official German EEG XLSX cells; restore GitHub-hosted CI; inspect E3 finance modeling for any investment-grade claims; obtain matched real-time site-meter and tariff data; then design, without fabricating, a system-welfare counterfactual.
