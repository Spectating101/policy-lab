# The Policy Lab product standard

**Version 1 (2026-11-24).** This is what any product built on Policy Lab must meet.

Policy Lab is the foundation. It checks evidence, applies versioned rules, and records decisions that
anyone can replay. A product is something built on that foundation which issues, moves or removes
value. SolarPunk (SPK) is the first such product and the proof that the standard can be met.

The standard is checkable:
- A product describes itself in a manifest (`policylab.product_manifest.v1`).
- `checkProductManifest` in `packages/policy-foundation` checks the manifest against every principle.
- The command line runs it: `node scripts/check_product.mjs products/solarpunk/product.json`.

The check covers the manifest and the modules it names. It does not check each deployed policy.
A policy that sets a mint factor above the manifest's maximum is still visible, because every
receipt records its policy, but the validator does not catch it. Whether a deployed system matches
its manifest is a matter for the product's own tests and audits.

## The principles

Each principle comes from a failure that has already happened somewhere, or from a result measured in
this repository.

| # | Principle | Rule | Why |
| --- | --- | --- | --- |
| P1 | Evidence before value | Value is issued only against an admitted proof decision. | Tokens issued on trust are only as good as the issuer. Policy Lab exists to make issuance follow evidence. |
| P2 | Bounded issuance | Issuance never exceeds proven quantity times a factor of at most 1, rounded down. A request for more is blocked, not quietly reduced. | Rounding up and silent clipping both let issuance drift above what the evidence supports. A blocked request leaves a record. |
| P3 | Measured factors | Issuance factors come from a published measurement of what the checks catch and miss. The manifest cites each measurement as a JSON results file, and the check reads it. | The claim-readiness benchmark and the mint-leakage benchmark measured how much inflated energy still passes at each evidence level. Factors chosen by hand would not be defensible. |
| P4 | One claim per layer | Every claim names its layer: proof, environmental attribute or value. The attribute and value layers refuse overlapping energy. | Double counting is the failure certificate schemes exist to prevent. Verra banned tokens built on retired credits in 2022 for exactly this reason. |
| P5 | Real anchor | A unit of value stands for a finite amount of a listed physical quantity (Wh, kWh, MWh, GWh, kg, t, m3, L) and is issued from anchored production, not from scarcity or computational work. | Proof-of-work coins spend energy to create scarcity. Reward tokens with no anchor (SolarCoin) end up with little reason to hold them. |
| P6 | Real sink | Units leave circulation through a declared sink (retirement, redemption or burn) run by a registered module that is not the issuance or proof module. | A unit that is only ever issued and never used up is held for speculation alone. Burn-and-mint designs (Helium, Render) tie supply to use. |
| P7 | Replayable decisions | Every decision is made by a registered module whose receipts replay from their inputs. | This is the foundation's own guarantee: anyone can check that a decision followed from its evidence and rules. |
| P8 | Bounded blast radius | Per-epoch caps, at least two attestors, a pause and timelocked governance limit the damage of a failure. | Every check can be wrong or bypassed. These limits cap the loss when one is. |
| P9 | Human gates | Deployment needs a human decision. Distribution needs a legal sign-off that the code itself checks. | Code cannot decide whether something may legally be offered. The SPK sale deploy script refuses to run without `deploy/LEGAL_SIGNOFF.json`. |
| P10 | Declared classification | The product declares its legal classification in each jurisdiction. A unit linked to a fiat currency names the licence it needs. | Taiwan's Virtual Asset Service Act defines stablecoins by their link to fiat currency and requires a licence, full reserves and no yield. A product must know which side of that line it is on. |
| P11 | Stated limits | The product states what it does not prove, including, in those words, that declared facts are not authenticated. | Policy Lab records what was declared. It cannot see a meter or a registry by itself, and a product must not imply that it can. |

Principles P1 to P3, P5, P6 and P8 apply to products that issue value. A product issues value if it lists the value layer, names an issuance module or names a sink; leaving the value layer out does not exempt it. A product that writes only
proofs must still meet P4, P7, P9 (deployment), P10 and P11.

## The three claim layers (P4)

| Layer | Asserts | Exclusive |
| --- | --- | --- |
| Proof | The energy (or other quantity) happened and passed the checks | No: any number of proofs can describe it |
| Attribute | The environmental benefit, which can be claimed only once | Yes, across every scheme |
| Value | A token or payment was issued against it | Yes, among value schemes |

A value claim that also carries the attribute competes in both exclusive layers. The rule is
implemented in `applications/energy-claims/layers.mjs` (`policylab.claim_layers.v1`).

## SolarPunk as the first conforming product

[`products/solarpunk/product.json`](../../products/solarpunk/product.json) describes SPK v2:
- **Anchor:** 1 SPK stands for 1 kWh of verified clean generation. It is stable in energy and not
  linked to any fiat currency.
- **Issuance (the reward):** a producer receives proven kWh times the evidence-level factor (at most
  0.952). Issuance goes through `generation-proof`, then `spk-issuance`.
- **Sink:** `clean-compute-retirement`. An AI or other compute workload's metered energy for an hour
  is covered by burning SPK against the hourly pools of SPK-backed generation in the same hour. SPK stays fungible; the pools carry the time provenance.
- **Attribute:** not carried. Where T-REC holds the environmental claim, it stays there.
- **Limits:** these come from the mint v4 contracts: an epoch cap, an attestor threshold of 2, a pause
  and a timelock.
- **Gates:** a human deploys it, and distribution needs a legal sign-off.
- **Classification (Taiwan):** an energy-referenced virtual asset. It is not a fiat stablecoin under
  the Virtual Asset Service Act. Counsel has to confirm this.

```text
$ node scripts/check_product.mjs products/solarpunk/product.json
solarpunk-spk-v2: conforms to the Policy Lab product standard
  pass  P1  EVIDENCE_BEFORE_VALUE
  ...
  pass  P11 STATED_LIMITS
```

The tests (`packages/policy-foundation/test/product-standard.test.mjs`) also check that a
Bitcoin-style coin fails P1, P5 and P6. A fiat-pegged reward coin that names no licence fails P10.
Clipping requests, rounding up, an uncited measurement, a single attestor, a missing legal gate and
an unregistered module each fail their principle.

## What the standard does not settle

- **Whether a product is legal.** P10 makes the product declare its classification. It does not make
  the declaration correct. The SPK classification is unconfirmed until counsel reviews it.
- **Whether the energy is real.** The standard requires evidence, measured factors and stated limits.
  How strong the evidence is depends on its evidence level, which the factors price in.
- **Whether a market will value the unit.** The standard makes issuance trustworthy and gives the
  unit a use. Demand still has to be shown.

## Changing the standard

The standard is versioned in the schema names. A change that makes a principle stricter, or adds one,
needs a new manifest schema version and a record of which products still conform. Relaxing a
principle needs the reason written here, with the evidence for it.
