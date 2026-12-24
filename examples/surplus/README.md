# Did people use the spare power?

`homes.csv` holds six made-up homes over ten weeks, hour by hour. Homes 1 to 4 use about 40% more when power is
spare, and homes 5 and 6 change nothing. `make_example.mjs` writes it.

```sh
node scripts/surplus_measure.mjs --csv examples/surplus/homes.csv
```

It needs Node 22 and nothing else (writing a mint permit also needs `npm ci`). The same measurement runs in a browser at
<https://spectating101.github.io/solarpunk/measure/>.

- **Your own file issues nothing.** Add `--spare-level 2 --use-level 2 --use-record NAME` when independent parties
  supplied both records. The levels are what you declare: the tool does not check who signed them.
- **Claiming every month:** keep the earlier months in the file and add `--from 2026-04`.
- **`--out folder`** writes the report, the replayable decision and, if anything is allowed, the mint permit.
- **Chance:** the tool moves the spare hours to days when nothing was spare and does the same sum. In 300 full-year
  tests on real homes that were offered nothing, 3 wrongly came out clear. For one home over one to three months it was up to 9 in 100,
  and about half of real 31% rises were missed. Use a group or a full year.
- **Not caught:** using less on ordinary days to lower "usual", or moving a machine onto the meter.

SPK is a test unit. It has no monetary value and is not for sale.
