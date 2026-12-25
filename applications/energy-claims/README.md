# Energy claims: proofs, attributes and SPK issuance

Modules on the Policy Lab application foundation, plus the rules that keep three kinds of claim
on the same kWh apart. The reasoning is in
[`docs/economics/SPK_ECONOMIC_FRAMEWORK.md`](../../docs/economics/SPK_ECONOMIC_FRAMEWORK.md).

| Layer | Asserts | Exclusive |
| --- | --- | --- |
| proof | the energy happened and passed the checks | never |
| attribute | the energy is renewable and its benefit may be claimed | one per kWh across every scheme |
| value | a token or payment was issued against the energy | one per kWh among value schemes |

- **`generation-proof`:** a PASS readiness result becomes proven kWh, rounded down to whole kWh. It
  makes no green claim, so it coexists with a T-REC or a feed-in tariff.
- **`spk-issuance`:** proven kWh times the mint factor of the evidence level, rounded down. It is
  blocked by another value issuance on overlapping energy, or by asserting a green claim that a
  certificate scheme holds.
- **`clean-compute-retirement`:** the sink. A compute workload's metered energy for an hour is
  covered by burning fungible SPK against the hourly pools of SPK-backed generation inside the
  matching window (the hour, or the day or year by policy). The burn must equal the coverage, pools
  never cover more than their hours' generation, and a consumption record is never covered beyond
  the energy it recorded. `hourPools` builds the pools from a passed readiness file.
- **`surplus-spend`:** energy that had no buyer and was used in the same hour, on top of what that meter
  usually uses. Extra and shortfall are added up over whole calendar months. People's use must also be held to a
  comparison group that got no offer, and each month counts the smaller answer. A machine that is normally off needs
  none. The spare energy, the use and the comparison group all need an outside record. Stored energy does not count until it is used. The measurement is in `surplus.mjs`, which has no
  imports, so the web page runs the same file. Try it: [`examples/surplus/`](../../examples/surplus/README.md).

SolarPunk's manifest (`products/solarpunk/product.json`) names these modules. The
[product standard](../../docs/standard/POLICY_LAB_PRODUCT_STANDARD.md) checks it.

```sh
node --test applications/energy-claims/test/*.test.mjs
```

Claims are declared inputs. A decision records and replays what was declared; it does not
authenticate meters, registries or certificate holdings.
