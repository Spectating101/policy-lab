# E5a — European electricity-market contracts and who bears renewable price risk

**Scope:** An auditable double-entry financial-transfer counterfactual using actual 2025 German hourly wholesale price and aggregate PV source data. **Not an empirical impact evaluation, actual subsidy contract, 2025 German government spending series, observed industrial-customer settlement, or social-welfare assessment.**

## Research sequence

- E1 establishes the solar capture-price gap and negative-price periods in Germany.
- E2 compares German and Spanish market-price profiles with explicit technology-series limits.
- E3 adds illustrative investment costs to a historical solar-shaped project profile, exposing the gap between merchant revenue and investment value.
- E4a measures the value of scheduling the *same* synthetic electricity-consuming service earlier versus battery-supplying it at the original time.
- E4b derives actual **2016** German CoSSMic small-industrial equipment consumption shapes, mapped onto the **2025** market under **illustrative** scheduling and tariff assumptions.
- **E5a addresses an orthogonal question:** Who receives or finances a given generator's *wholesale price risk* when its electricity is hedged privately or publicly supported? It does not assume that a CfD or PPA changes wholesale market clearing, plant output, new capacity, power-system welfare or the household's electricity bill.

This is **financial incidence (signed cash transfers), not resource economics or causal policy evaluation**. A different distribution of existing revenue **is not automatically a reduction in total system costs, emissions or electricity prices**.

## Binding 2026 European legislation vs scenario design

The European electricity-market design reform entered into force on **16 July 2024**. [Regulation (EU) 2024/1747](https://eur-lex.europa.eu/eli/reg/2024/1747/oj/eng) inserts Article 19d in the Electricity Regulation, making two-way CfD/equivalent structures obligatory for certain direct price support schemes **for new investment**, for contracts signed from **17 July 2027** (for multi-bidding-zone offshore hybrid assets **17 July 2029**). Covered investment sources include wind, solar, geothermal, non-reservoir hydropower and nuclear. Participation in such schemes is voluntary; the rule does **not** make all German 2025 solar projects recipients of public support.

Article 19d expressly requires avoiding distorted operation, dispatch, maintenance and bidding incentives; revenue-floor / excess-payment levels must align with new investment and market revenues and avoid overcompensation. Relevant net state revenue is intended for final customers, permitted scheme costs or investments reducing their energy costs, in designs that preserve incentives for demand flexibility and market competition. The European Commission adopted additional **non-binding** [two-way CfD guidance on 19 December 2025](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:52025XC06701). A regulator must analyze actual auction design, reference prices, eligible quantities and negative-price provisions separately.

Neither this EU reform nor that Commission guidance prescribes our modeled **€50 / €70 / €90 per MWh strike levels, negative-price curtailment assumptions, volume indexation, fixed-price private PPA, 60/40 customer allocation or 80% net-receipts rebate**. They are explicitly labeled hypothetical financial cases rather than enacted government policy. No claim is made about a specific country's State-aid approvals, 2025 renewable CfD auctions or 2026 retail bill outcomes.

## Observed inputs and structural cautions

Input [full 2025 hourly market archive](data/smard_de_2025_hourly.csv) with matching [annual SMARD source provenance manifest](data/smard_de_2025_annual_manifest.json): **8,760 UTC hourly points**, SHA-256 pinned, hourly Bundesnetzagentur SMARD German **DE-LU** day-ahead prices (filter 4169) and German **nationwide** PV production (filter 4068), publicly attributable CC BY 4.0.

The modeled asset is a *hypothetical 1 MW* PV generator, with each hourly potential generation equal to the *nationwide PV output of that hour divided by maximum nationwide production in 2025, multiplied by 1 MW*. This is **not a measurement of a plant's DC/AC output, irradiance, physical capacity factor, local grid curtailment or feasible dispatch**. The DE-LU reference market is also not identical to the German national PV reporting geography.

Under all ordinary cases, the hypothetical asset rationally **curtails negative-price production** at a €0/MWh marginal cutoff. E5a deliberately adds one *unsafe policy-incentive diagnostic* where every negative-price hour is also exported and remunerated at the strike, to show how the contract itself can change incentives; it is not an actual country policy.

## Model: double-entry financial incidence, not welfare

The model records physical spot delivery separately from **virtual** financial settlement. Let \(p_t\) be the observed hourly spot price (EUR/MWh), \(q_t\) the modeled exported solar MWh (zero for ordinary cases if \(p_t<0\)), \(v_t\) the settled hedge volume, and \(K\) the illustrative strike price.

- **Merchant:** producer cash \(p_tq_t\); wholesale buyers take the opposite monetary flow. No hedging counterparty.
- **Private as-produced *financial* PPA hedge:** producer cash \(p_tq_t+(K-p_t)v_t\); the private offtaker's hedge cash is \(-(K-p_t)v_t\). When full output is hedged and eligible, the producer's energy revenue is the strike times delivered volume. This **is not physical contracted delivery or observed electricity supplier pricing**.
- **Public two-way CfD:** producer cash \(p_tq_t+(K-p_t)v_t\); public cash is \(-(K-p_t)v_t\). Positive public receipts when \(p_t>K\) represent a return from the producer; positive support when \(p_t<K\) represents fiscal outlay. Gross hourly payments and gross hourly collections are tracked separately to reveal that both can coexist in a single year.
- **Year-end final-customer redistribution:** only where **net annual public collections are positive**, a declared fraction (80% in the low-strike scenario) is transferred as a **lump sum** to hypothetical final-customer groups. Vulnerable customers are assigned a declared 60% share; all others 40%. This is an illustrative distributional split, **not a measured consumer population, allocation mechanism, budget disbursement or per-kWh retail rebate**.
- **Conservation invariant:** market buyer, generator, private offtaker, public counterparty and the two final-customer groups have signed cash balances that add to **zero in every hour** even after year-end redistribution. These bookkeeping balances explain transfer incidence but **cannot measure social surplus**, marginal generation cost, lost load, financing externalities or resource allocation.

Importantly, gross CfD receipts are not used for an automatic rebate if net annual public counterparty receipts are negative. A hypothetical €90 scheme thus correctly records a public funding gap rather than imagining redistributable revenue. The scheme is not adjusted endogenously to government budgets, financing rates or investor bids.

## Five same-profile scenarios

| Case | Conceptual difference | Observed/assumed status |
|---|---|---|
| Merchant, no hedge | Revenue reflects observed spot and rational zero-price curtailment | Market data observed; plant output modeled |
| Private PPA K=€70/MWh | 100% pay-as-produced virtual financial offtake settlement | Assumed contract and creditworthiness |
| Public two-way CfD K=€90/MWh | Public pays when below reference and collects above | Entire subsidy/strike structure assumed |
| Public two-way CfD K=€50/MWh | Public can collect net settlement and hypothetically refund 80% as lump sum | Entire fiscal distribution assumed |
| **Unsafe** K=€90/MWh CfD with negative-hour support | Generator can earn strike for exporting at negative spot prices | **Distortion diagnostic only, not an approved EU design** |

The above strike levels are chosen to expose different transfer signs, not calibrated to strike costs, subsidy needs, auction prices, tax revenue or the project's E3 NPV. Fixing a static strike and comparing a *single historic year* does not test risk reduction through multiple meteorological/price years or the project-finance cost of capital.

### Outcomes of exact scenario replay (model EUR, 2025-pattern year)

| Case | Producer gross receipt | Public settlement balance before rebates | Customer lump-sum transfer |
|---|---:|---:|---:|
| Merchant | 69,858.03 | 0 | 0 |
| Private PPA €70/MWh | 75,161.83 | 0 | 0 |
| Public CfD €90/MWh | 96,636.63 | -26,778.60 | 0 |
| Public CfD €50/MWh | 53,687.02 | +16,171.02 | 12,936.81 |
| **Unsafe** full-negative-hour €90/MWh CfD | 127,378.84 | -62,172.68 | 0 |

In the low-strike *hypothetical* case, €16,171.02 of net public scheme receipts allows a modeled €12,936.81 lump-sum customer transfer, split €7,762.09 to the hypothetical vulnerable group and €5,174.73 to the other group. The remaining positive public balance is left with the counterparty for potential permitted scheme costs or other allowable cost-reduction measures, **not asserted as free government revenue**. It does not imply anyone's real 2025 electricity bill was reduced.

The unsafe negative-price guarantee increases modeled export by **341.58 MWh** and modeled public settlement cost by **€35,394.08**, relative to the ordinary €90 case. This arises from different dispatch **in the model**, not proof that a real CfD *causes* inefficient production. Real-world CfD design must explicitly mitigate such incentives.

**No scenario is judged inherently optimal.** A public CfD could induce new generation capacity and lower long-term financing costs under real circumstances, but neither effect is tested here. The public's cash loss is not identical to social resource loss, and a producer's higher revenue does not prove greater efficiency.

## Reproduce and inspect

With Node v22, run:

    npm run research:europe:policy-incidence
    npm run research:europe:policy-incidence-test

Outputs: [compact machine JSON with five annual and monthly scenario summaries and a checksum for the full audit trail](data/europe_de_2025_e5a_policy_incidence_outputs/incidence_results.json), [complete 43,800-row hourly signed participant ledger in CSV](data/europe_de_2025_e5a_policy_incidence_outputs/incidence_hourly_ledger.csv) and [research report](data/europe_de_2025_e5a_policy_incidence_outputs/incidence_report.md). Tests include matching source digest and exact year coverage, identity of the service/production across normal designs, state budget inflows/outflows, negative-price support incentive, zero-sum transfers at individual hours, customer rebate caps and exact machine reproducibility.

## Policy Lab admissibility and next work

This node belongs in the **market-design / financing-risk / distributional-incidence** cluster, linked semantically to E1 capture prices, E3 merchant debt-service risk and E4b demand-shifting price access. Its claims must retain the **observed versus modeled** distinction and cannot be admitted to Policy Lab R4 monetary proof.

For any empirically grounded Germany–Spain policy comparison or social-welfare inference we need: real CfD auction contracts, strike and reference-index rules, actual regulated settlement data, real PPA volume/price and counterparty risk, a calibrated plant-level generation sample, network constraints, an integrated supply-and-demand equilibrium counterfactual, distribution of energy use across customer classes and carbon/health impact evidence. That work would be E5b and must remain separate from the mathematical transfer ledger in E5a.
