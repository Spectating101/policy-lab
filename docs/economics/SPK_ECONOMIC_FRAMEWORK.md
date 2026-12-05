# The Policy Lab economic framework for SolarPunk

**Status (2026-11-24): framework, product standard and SPK v2 mechanisms.**

This document says what SolarPunk (SPK) is economically and how it avoids the problems that sink
energy tokens. The rules every Policy Lab product must meet are in
[`docs/standard/POLICY_LAB_PRODUCT_STANDARD.md`](../standard/POLICY_LAB_PRODUCT_STANDARD.md).
SPK is the first product built under them, and its manifest passes all eleven.

The proof, issuance and retirement mechanisms are implemented and tested in
`applications/energy-claims/`. The on-chain changes are designed and not built. Nothing here deploys,
sells or lists anything.

## SPK v2 in one paragraph (the owner's direction, 2026-11-24)

SPK is meant to be the stable unit of a new energy-based currency system and, at the same time, the
reward for producing that energy: "mining" means generating clean energy, not burning it on hashes.
Its further use is in the economics of AI consumption.

The framework below gets there in four steps:
1. **Stable in energy:** 1 SPK = 1 kWh of verified clean generation, not pegged to any fiat currency.
2. **Reward:** a producer is issued SPK for proven kWh times the measured evidence factor, which is
   always at most 1.
3. **Sink:** SPK leaves circulation when it is retired against energy use. The first sink is AI and
   other compute, whose energy for an hour is covered by SPK generated in that same hour.
4. **Green claim:** SPK never carries the environmental claim a certificate scheme already holds.

### Why stable in energy rather than in USD

Taiwan's Virtual Asset Service Act (passed 2026-06-30) defines a stablecoin as a virtual asset whose
value is linked to one or more fiat currencies. A fiat stablecoin needs:
- an FSC licence granted with the central bank's consent;
- full reserves held in trust at domestic institutions;
- no interest or yield of any kind.

Sources: [CNA](https://www.cna.com.tw/news/aipl/202606300063.aspx),
[ABMedia](https://abmedia.io/taiwan-virtual-asset-act-crypto-regulation).

A unit stable in kWh is outside that definition. It is still a virtual asset when it is traded, so
exchange, custody and distribution need licensed providers, and counsel must confirm the
classification. But it does not need fiat reserves, and it is not barred from being a reward.

The July 2026 "Monetary Foundation" design referenced a USD price, which would have put SPK inside the
stablecoin regime. SPK v2 drops that link: any USD figure is a translation for information, not a peg.

### What "stable in kWh" does and does not mean

SPK is stable in **quantity** by construction:
- 1 SPK is minted from at least 1.05 kWh of proven generation, because the factor is at most 0.952.
  Across every fault the mint-leakage benchmark tested, the worst case was 0.93 SPK per kWh that
  really happened.
- 1 SPK always covers exactly 1 kWh when retired.

The amount of SPK in circulation is the SPK minted from verified generation minus the SPK burned.

Its **price** in New Taiwan dollars is a different matter, and nothing holds it yet. There are three
tiers of stability, and only the first exists today:

| Tier | What it gives | Status |
| --- | --- | --- |
| 1. Quantity anchor | Supply comes only from verified clean generation, and each unit has a fixed use: it covers 1 kWh. | Built: issuance, hour pools, retirement |
| 2. Retirement demand | Buyers burn SPK for a verified record that their compute was covered by proven clean generation in the same hour. This record **complements** a T-REC; it does not replace one. The green claim stays with T-REC, so a buyer who needs that claim still needs the certificate. The price reflects what buyers pay for verified hourly matching. There is no hard cap or floor. | Needs real buyers |
| 3. Redemption at par | A licensed renewable retailer (再生能源售電業) accepts 1 SPK for 1 kWh of green power it delivers, which holds the price near its tariff. | Needs a partner retailer, with the limits below |

**What limits redemption at par.** A retailer can redeem only SPK that is backed by power it actually
receives. Self-consumed energy, like the rooftop example, is used on site and delivered nowhere. If a
retailer redeemed SPK minted from it, the retailer would owe power that no one gave it, and only fiat
reserves could cover that gap. Fiat reserves are exactly the structure SPK v2 avoids.

So redemption has a published capacity: the SPK-backed generation that producers deliver through the
redeeming retailer under contract. SPK is redeemed first come, first served up to that capacity. SPK
beyond it, including all SPK minted from self-consumption, keeps its quantity anchor and trades at a
market price.

The share of supply that is redeemable works like a reserve ratio and should be published. SPK
becomes a fully stable currency only as that share approaches 100%, which means most SPK has to come
from generation delivered through redeeming retailers.

This is feasible in Taiwan's market structure:
- **Retailers:** 122 renewable retailers were registered by February 2026
  ([CNA](https://cna.com.tw/news/afe/202610010224.aspx)).
- **Volume:** green power wheeled to companies over the grid was expected to reach about 12.8 billion
  kWh in 2026, double 2025's
  ([Liberty Times](https://ec.ltn.com.tw/article/paper/1765920)).
- **Who can sell:** only generators and retailers may sign wheeling contracts, so the redeemer must be
  a licensed retailer.
- **Hourly matching:** Taipower's green-power flexible-allocation pilot, which relaxes time matching,
  runs to September 2028
  ([Taipower](https://service.taipower.com.tw/powerwheeling/static/file/綠電市場彈性分配試行計畫.pdf)).

The redeemer's classification (energy-referenced, not fiat) has to be confirmed by counsel under both
the Electricity Act and the Virtual Asset Service Act.

### Why a sink makes reward and stability compatible

Rewards create new units, and new units push the price down unless something removes them. Burn-and-mint
designs pair issuance with removal tied to real use: Helium burns HNT for network data credits and
Render burns RENDER for rendering and AI jobs. Sources:
[Helium](https://docs.helium.com/tokens),
[Render](https://know.rendernetwork.com/basics/burn-mint-equilibrium),
[burn-and-mint as a control problem (arXiv)](https://arxiv.org/pdf/2210.12881v1.pdf).

In SPK both sides are physical:
- **Minting:** only verified generation can create SPK.
- **Retirement:** only metered consumption can retire it.

SPK itself stays fungible: one SPK is interchangeable with any other, as a currency must be. The time
provenance that hourly matching needs is held in **hour pools**, not in the coins. Each UTC hour
records how much SPK its verified generation backed (in Wh) and how much of that has been covered.
A retirement burns any SPK, draws on the pool of the matching hour, and is refused once the pool is
used up. No hour can therefore cover more compute than the clean generation of that hour. This is the
book-and-claim accounting that hourly certificate schemes use.

Supply is therefore minted only by verified generation and burned only by real use, not by
speculation.

**What hourly matching cannot do on its own.** Solar generates in daylight, while AI compute runs
around the clock. Hourly pools can cover only the compute that runs while the sun shines, about half
the day at best. Midday surplus hours will usually back more SPK than compute uses in those hours.

That leftover SPK does not expire. It stays in circulation and can still be retired under daily or
annual matching, redeemed through a retailer (tier 3), or held.

**Covering compute at night needs storage, and that is built** (`storage-shift`, and
`SpkHourPools.shiftBacking` on chain). A battery that charged from SPK-backed generation moves that
backing to the hours it discharges in, under these rules:
- charging draws only on uncovered backing;
- discharge never exceeds the charge times the declared round-trip efficiency;
- the state of charge stays between empty and the battery's capacity, hour by hour;
- **losses are consumption.** The backing a battery takes and does not return (round-trip losses,
  or energy left in it) is burned from the operator's SPK, exactly to the Wh (1 Wh = 0.001 SPK), so a
  small battery is not charged a whole kWh for a fraction of one. Circulating SPK therefore never
  exceeds what the hours back. A battery charges only from an hour's own generation, never from
  another battery's shifted backing. This is the same treatment EnergyTag's granular
  certificates give storage, where certificates out of storage are net of losses.
- **Night coverage carries a market price.** Each operator declares a fee per kWh of the backing it
  shifts. Whoever later retires against that backing pays the fee to the operator; it is a transfer,
  not a burn, so supply is unchanged. A retirement first draws the generation of every hour in its
  matching window, then shifted backing, cheapest fee first, so a buyer never pays a fee while free
  generation is left. The ledger carries shifted backing across runs, so a
  later retirement still pays the right battery.
  - The cap is 2 SPK per kWh (governance-set, `storagePolicy`). In Taipower's time-of-use tariff,
    evening peak costs about 3.5 times off-peak, so a cap at 0.5 SPK (the figure first proposed)
    would have priced storage out.
  - There is no floor: operators compete.

In the demo, a 13.5 kWh battery charges 10 kWh at 14:00 and 15:00 local and delivers 9 kWh at
22:00, so the AI cluster's night hour is covered. Its operator burns 1 SPK for the lost kWh and is
paid 3.6 SPK (9 kWh at 0.4 SPK) by the night retirement.

The pools are always hourly. Daily and annual matching draw on the hourly pools inside their window,
so the same hour of generation is never counted at two granularities.

### Why AI compute is the first sink

- **Energy per query:** a median frontier-model query uses about 0.3 Wh, so 1 SPK covers about 3,000
  typical queries ([Microsoft Research](https://www.microsoft.com/en-us/research/publication/energy-use-of-ai-inference-efficiency-pathways-and-test-time-compute)).
- **Growth:** electricity used by AI servers is projected to grow about 30% a year
  ([IEA](https://www.iea.org/reports/key-questions-on-energy-and-ai/executive-summary%C2%A0)).
- **Hour-by-hour demand:** large compute buyers increasingly want clean energy matched to the hour
  they used it, not to an annual total.

The `clean-compute-retirement` module does exactly that matching:
- hourly by default, with daily and annual matching available;
- each SPK unit retired once;
- coverage rounded down to whole kWh.

**The constraint that remains:** what a compute buyer values most is the green claim. In Taiwan T-REC
holds it, so SPK retirement shows matched clean generation without claiming the certificate. The
claim comes with it only where no certificate holds it, or with T-REC's (or abroad I-REC's or
EnergyTag's) cooperation.

## The three-layer idea

A kWh of solar energy can support three different claims:
- that it **happened** (a proof);
- that it was **green** (the environmental attribute);
- that something was **paid or issued** against it (value).

Energy tokens fail when one token tries to be all three at once. Then it double counts a
certificate, collides with national law, or has no reason to be held. The framework keeps the three
apart:
- **Policy Lab issues the proof** and checks every other claim against it.
- **The certificate system keeps the attribute.**
- **SPK is only the value layer**, minted against proven energy that nothing else has already been
  issued against.

## The three problems, and what the evidence says

### 1. Supply: there are no verified sites

A coin backed by checked energy needs energy owners who join. Today there are none, and Taiwan's
small sites already sell to Taipower or claim a T-REC. Asking them to join a coin first is the
chicken-and-egg that stalled earlier projects.

### 2. Double counting: a kWh's green claim can only be used once

- **T-REC's rules:** environmental benefits may not be counted twice. Each certificate is tracked
  in one national system, and a certificate cannot be transferred after it is used or declared
  ([T-REC overview](https://www.trec.org.tw/documents/81.pdf),
  [declaration guide](https://www.trec.org.tw/page/%E5%86%8D%E7%94%9F%E8%83%BD%E6%BA%90%E6%86%91%E8%AD%89%E5%AE%A3%E5%91%8A%E6%8C%87%E5%BC%95)).
- **The closest precedent:** in May 2022 Verra banned tokenising retired carbon credits, because a
  token claimed a benefit already consumed. It proposed instead that only *immobilised* credits,
  held in the registry and linked to the token, could be tokenised
  ([Verra](https://verra.org/verra-bans-greenwashing-cryptos-using-retired-credits/),
  [S&P Global](https://www.spglobal.com/energy/en/news-research/latest-news/energy-transition/052522-as-verra-halts-tokenization-of-carbon-credits-toucan-vows-to-keep-web3-ethos-alive)).
- **The lesson:** a token may carry the green claim only if the registry that issues it agrees and
  holds the underlying unit.

### 3. Demand: why would anyone hold SPK?

| Model | Precedent | Taiwan law | Assessment |
| --- | --- | --- | --- |
| Reward per kWh produced | SolarCoin: 1 SLR per MWh since 2014; market value listed at about US$0.75M ([CoinGecko](https://www.coingecko.com/en/coins/solarcoin), which flags its own data for this token as unreliable) | A virtual asset under the Virtual Asset Service Act (in force from Q1 2027 at the earliest) | Little reason to hold beyond speculation |
| Share of real revenue | Glow: farms pay their electricity revenue to the protocol and receive GLW ([Glow](https://glow.org/blog/glow-tokenomics-overview)); Daylight: GRID backed by solar-subscription receivables or Treasuries ([CoinDesk](https://www.coindesk.com/business/2025/12/08/a16z-backed-daylight-brings-electricity-markets-onchain-with-new-defi-protocol)) | A security: STO rules, Taipei Exchange review, licensed firms, at most two offerings a year ([Chambers 2026](https://chambers.com/practice-guides/guides/fintech-2026/taiwan/trends-and-developments)) | This is what attracts capital, but it is a regulated financial product |
| Stable unit (about 1 kWh, redeemable) | The July 2026 "Monetary Foundation" design in this repository | A stablecoin: central bank and FSC approval, full reserves in domestic trust, no yield ([Library of Congress](https://www.loc.gov/item/global-legal-monitor/2026-09-10/taiwan-virtual-asset-service-act-enacted), [TRM Labs](https://www.trmlabs.com/resources/blog/unpacking-taiwans-virtual-asset-service-act-what-crypto-and-stablecoin-issuers-need-to-know)) | Not feasible for a solo research project |
| Green certificate token | Toucan and KlimaDAO for carbon (above) | Collides with T-REC unless T-REC cooperates | Only through the registry |

**What the evidence says:** the energy tokens that attract real capital tie the token to cash flow
(Glow, Daylight). The pure reward model barely registers (SolarCoin). Every model with real demand
is regulated in Taiwan.

## The framework: three layers, kept apart

| Layer | What it asserts | Exclusivity | Who issues it |
| --- | --- | --- | --- |
| **Proof** | The energy happened and passed Policy Lab's checks | None: any number of proofs can describe the same kWh | Policy Lab (`generation-proof`) |
| **Attribute** | The energy is renewable and its benefit may be claimed | One claim per kWh across every scheme | The certificate system (T-REC in Taiwan, I-REC elsewhere), never SPK by default |
| **Value** | A token or payment was issued against the energy | One issuance per kWh among value schemes | SPK (`spk-issuance`), a feed-in tariff, any other energy token |

Energy overlap follows the readiness check:
- export and self-consumption are both parts of generation;
- so a generation claim overlaps both, while export and self-consumption do not overlap each other.

A value claim that also asserts the attribute (`carries_attribute`) competes in both layers.

### How each problem is fixed

**Supply: proof first, token later.** A site owner gets a generation proof without touching
crypto. It records what the file shows, what passed and what is missing, and it is useful now:
- preparing T-REC evidence, where small self-use sites currently report by uploading a monthly
  meter photo (see `docs/witness-node/DEMAND_RESEARCH.md`);
- showing performance to a lender, buyer or installer.

Every proof registers the site and its proven kWh. When SPK minting opens, it draws on supply that
already exists instead of having to recruit it.

**Double counting: SPK never carries the green claim by default.** On a site with a T-REC, SPK is
minted against the proof and explicitly leaves the attribute with T-REC. The issuance decision
states this in its receipt.

SPK may carry the attribute only where no certificate scheme holds it. In a registry-linked future,
that means only by holding the certificate *immobilised* and bridged with the registry's consent,
following the Verra precedent.

Within the value layer, a kWh that a feed-in tariff, another energy token or an earlier SPK mint
already issued against cannot back SPK again. On this kind of rooftop the feed-in tariff covers
exported energy and SPK can cover self-used energy, so the two coexist.

**Demand: separate what SPK is from how it is held.** The framework does not pretend SPK has value
by itself. It makes SPK's issuance the most trustworthy in the field, with numbers:
- the mint-leakage benchmark (`docs/research/spk_mint_leakage_v1`): at most 0.93 SPK per real kWh,
  with honest sites plus a record ahead of the best fraud tested;
- and now no double-counted green claim and no double issuance.

There are then three routes to demand, in order of feasibility:
1. **The issuance standard, offered to others.** Existing energy-token and DePIN projects already
   have sites and holders and need stronger verification. Policy Lab plus the layer rules is a
   "check before mint" they can adopt. SPK is the reference implementation that shows it working.
   This needs no licence for SolarPunk itself.
2. **Revenue-linked SPK through a licensed partner,** after the Act takes effect. If SPK is ever
   meant to carry yield, it is a security, and the route is an STO with a licensed firm. The proof
   layer supplies the verified production that such an offering needs.
3. **A stable energy unit:** only with a licensed issuer, full reserves and central bank consent.
   It stays a research design (the July "Monetary Foundation") until then.

## What is implemented now

- **`applications/energy-claims/layers.mjs`:** the layer rules. `findConflicts` returns the claims
  a new claim would double count against, and the layer they collide in. `attributeHolders` names
  the scheme that holds the green claim.
- **`applications/energy-claims/modules.mjs`:** three modules on the Policy Lab foundation.
  - `generation-proof`: a PASS readiness result becomes proven kWh (whole kWh, rounded down). It
    makes no green claim and names any attribute holder.
  - `spk-issuance`: takes the whole generation-proof decision, replays it, and reads the site,
    basis, period and proven kWh from it, so a mint cannot cite one site's proof for another site's
    energy. It mints proven kWh × the evidence-level mint factor from the mint v4 specification
    (levels 0 and 1 are not mintable, levels 2 and 3 are 95.238%), rounded down. Level 1 stopped
    minting on 2026-11-28: a fabricated site passes every free check, so issuance needs a record
    signed by a registered independent issuer, or a signed meter. It is
    blocked by another value issuance on overlapping energy, or by asserting a green claim a
    certificate scheme holds. What the factor withholds is held, not destroyed.
  - `holdback-reconciliation` (engineered by Gemini Hydrogen, 2026-11-29): an authenticated
    statement covering the claims it names releases the held SPK up to the energy it confirms.
    - **Over-issuance:** a statement showing the liquid SPK already exceeded the verified energy
      forfeits the holdback and flags the site.
    - **No statement:** a holdback unreconciled 400 days after its period is forfeited, and its site
      is flagged.
    - **Flagged sites** mint nothing until reviewed.
    - **No effect without authentication:** an unauthenticated or misdirected statement can neither
      release nor forfeit.
    - **Rounding:** the held amount is what the chain holds, rounded down to whole SPK, so a producer
      can lose under 1 SPK per claim to rounding.
  - `clean-compute-retirement` (the sink): a compute workload's metered Wh for one hour is
    covered by burning SPK against the hourly pools inside the matching window (the hour by
    default, or the day or year).
    - The SPK burned must equal the coverage requested.
    - Coverage never exceeds the record's uncovered whole kWh or the pools' remaining Wh.
    - A record can be covered in parts, but never beyond the energy it recorded.
    - A malformed hour gives a blocked decision with a receipt.
  - `hourPools` builds the pools from a passed readiness file:
    - It takes the claimed basis energy in each UTC hour, in whole Wh, times the mint factor,
      rounded down.
    - It then scales all pools to back no more than the SPK actually minted.
    - Intervals need explicit UTC offsets and may not overlap.
    - An interval that crosses a UTC hour, such as an hourly meter in a +05:30 zone, is split
      between the hours by time.
- **`packages/policy-foundation/src/productStandard.js` and `products/solarpunk/product.json`:**
  the product standard's eleven principles and SPK v2's manifest.
  `node scripts/check_product.mjs` reports that SPK conforms.
- **Tests:** `applications/energy-claims/test/energy-claims.test.mjs` runs nine tests, including an
  end-to-end path from the real readiness check on the fictional 5 kW Taiwan rooftop
  (`examples/readiness/`):
  - 11 proven kWh, coexisting with a self-use T-REC and a feed-in-tariff surplus sale;
  - 10 SPK at evidence level 2, with the green claim left to T-REC;
  - blocked when SPK asserts the attribute, or when another token already issued against the
    energy;
  - hour pools from the rooftop file backing at most 10,666 Wh of its 11.2 kWh of self-use;
  - AI compute covered by burning SPK against the same hour's pool, and refused for a different
    hour, an exhausted pool, burning more SPK than was used, or a record covered twice.

  `packages/policy-foundation/test/product-standard.test.mjs` runs seven tests of the standard
  itself. Every decision replays through `verifyApplicationAssessment`.

## What is on chain, and what is not yet

**Built (2026-11-27), local Hardhat only, never deployed:**
- **Hour pools and retirement: `contracts/mint/SpkHourPools.sol`.**
  - Attestors sign each mint's per-UTC-hour backing, with the same roles and threshold as minting.
    The contract refuses backing above what that readiness result actually minted (it reads
    `MintController.mintedOf`), and refuses recording it twice.
  - A compute buyer burns SPK against an attested consumption record. The contract enforces hourly
    daily or annual matching (the calendar year is computed exactly on chain), whole kWh, each hour's
    remaining backing and the record's energy.
  - SPK stays a fungible ERC-20 token; the pools carry the time provenance.
  - The pipeline's demo runs through it, and the covered Wh on chain match the bundle hour for hour.
  - Slither with CI's settings finds nothing.
- **Redemption:** the retailer receives the redeemed SPK and burns it. Capacity and the redeemable
  share are decided off chain by `retailer-redemption` and published with every run.

- **Claim layers in the registry.** `EnergyClaimRegistry.recordLayeredClaim` keeps the value layer
  and the attribute layer in the same day byte:
  - a certificate competes only with certificates;
  - a token or payment competes only with tokens and payments;
  - a value claim that carries the green claim competes with both.

  `MintController` records SPK as value without the attribute, so SPK coexists with a T-REC on
  chain, and the demo records SYNTH-04's T-REC before minting it. `recordClaim` keeps its original
  meaning (competes with everything).

**Decided (2026-11-28): SPK never carries the green claim.**
- **Why:** keeping it separate avoids any conflict with T-REC and keeps the legal picture simpler. A
  buyer who needs the green claim buys the certificate alongside SPK.
- **Consequence:** no `carriesAttribute` flag is built. SPK is always minted as a value claim without
  the attribute, which is what `MintController` does.
- **Changing it** would need a new decision, the registry's cooperation, a contract change and an
  audit.

Battery shifts are on chain (`shiftBacking`): attestors sign the shift, and the contract enforces
conservation (uncovered backing out, at most charge × efficiency in, once). Only the named operator
can submit a shift, and the contract burns the operator's SPK for the backing not returned, exactly
to the Wh. Storage
fees ride in the signed retirement permit and are transferred from the retiree to the operators. The
battery's state of charge is checked off chain by `storage-shift`.

All of this is local test code. Deployment needs an external audit and a fresh threat-model pass.

## Limits

- The layers rely on **declared** other claims. Policy Lab cannot see T-REC's or Taipower's
  databases. A false declaration is caught only by records, audits or the registry, as with every
  scheme today.
- The legal mapping above comes from secondary sources on an Act whose subordinate rules are still
  being drafted. **None of it is legal advice.** Counsel must confirm the route before any
  distribution, as the sale module already enforces.
- Proof demand among Taiwan site owners is **not yet validated**. The next step is to ask them (see
  `docs/witness-node/DEMAND_RESEARCH.md`).

## Decisions for the owner

1. **Decided (2026-11-24): what SPK is.** It is a stable unit in an energy-based currency system and
   also the producer's reward, with AI and compute consumption as its first use. The framework adopts
   stability in kWh, not USD, so SPK stays outside Taiwan's fiat-stablecoin regime. Counsel must
   confirm that classification before any distribution.
2. **Decided 2026-11-28: SPK never carries the green claim.** It coexists with certificates instead.
3. **Whether to offer the "check before mint" standard to existing energy-token projects** as an
   early route to real demand, alongside SPK itself.
4. **When to build the on-chain changes:** layer fields, the attribute flag, hour pools and retirement.
   The attribute flag follows decision 2. The pools and retirement do not depend on it.
5. **Whether to approach a renewable retailer about redeeming SPK at par** (tier 3 above). This is
   what would make SPK a stable currency rather than a commodity token.
