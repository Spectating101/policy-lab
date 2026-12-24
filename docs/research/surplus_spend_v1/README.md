# Coins for spending spare power: rule, tests and first public run

SPK is a test unit. It has no monetary or environmental value and is not for sale.

## The rule

`surplus-spend` 3.0.0 (`applications/energy-claims/`) allows test coins for energy that had no buyer, was used in
the same hour, and came on top of what that meter usually uses at that hour. Usual is the average of the ten most
recent days with nothing spare. Extra and shortfall are added up over whole calendar months. Both the spare energy
and the use need an outside record. Stored energy does not count until it is used.

## What was tested

- **Homes that were offered nothing** (299 Sydney homes, a year of real readings, so every coin is a mistake): the
  first version paid on about 22% of use. This one pays on 4 to 5%, and under 2% when 50 homes claim together.
- **Against OpenDSM 1.2.7** on 100 of those homes: 3.9 to 5.3% against 7.5 to 11.7%, for this one job. The switch rule was
  written before the run. Plans, code and results: <https://github.com/Spectating101/solarpunk/tree/main/studies/usual-use>.
- **The chance test** in `scripts/surplus_measure.mjs`: 3 of 300 full-year tests on idle homes wrongly came out clear.
  For one home over one to three months it was up to 9 in 100, and about half of planted 31% rises were missed.

The response in these tests was planted. A later test used 914 London homes that really were offered cheap hours in 2013. The rule told them apart from homes that were not, but it counted 7.2% extra where a comparison with flat-price homes and the year before gives 2.9%. It can pay for more than was added, because "usual" is the same meter's own recent days. [Method and results](https://github.com/Spectating101/solarpunk/tree/main/studies/london).

## First public run, 24 December 2026 (UTC)

567,580.999 test SPK were minted on Sepolia for November 2026:
[transaction](https://sepolia.etherscan.io/tx/0xffcd7ea74efb0226a5ef3dd5b9a9fee5be9e09a0d3b024f68163e9d4ed2d4f22).
Two keys signed. The chain refused one signature, the same permit a second time, and the same days a second time.

**The spare power is real and the machine is not.** The hours and amounts are power the grid switched off at a wind
farm in Shetland, scaled to a 10 MW share (Elexon). The 3 MW boiler that uses it is a model. Both evidence levels were
declared for the test, and both signing keys belong to this project.

| File | What it is |
| --- | --- |
| `readings.csv` | The hourly spare power and modelled use, from 23 August to 30 November 2026 |
| `report.md` | What the tool said |
| `permit.json` | The permit that was signed |
| `sepolia-mint.json` | Addresses, transactions and refusals |

```sh
node scripts/surplus_measure.mjs --csv docs/research/surplus_spend_v1/readings.csv --from 2026-11 \
  --spare-level 2 --use-level 2 --use-record "modelled boiler meter" --kind heat --site demo-shetland-boiler
```

Contains BMRS data © Elexon Limited copyright and database right 2026.
