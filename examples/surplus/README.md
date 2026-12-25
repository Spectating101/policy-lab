# Did people use the spare power?

`offered.csv` holds 24 made-up homes that are told about spare power from 1 March. They then use 25% more in spare hours
and 8% less in all others. `comparison.csv` holds 48 homes that are told nothing. `make_offered_example.mjs` writes both.

```sh
node scripts/surplus_measure.mjs --csv examples/surplus/offered.csv --compare examples/surplus/comparison.csv
```

The homes really added 356 kWh. The tool says 357. Their own recent days alone would have said 427, because their
ordinary use fell.

It needs Node 22 and nothing else (writing a mint permit also needs `npm ci`). The same measurement runs in a browser at
<https://spectating101.github.io/solarpunk/measure/>.

- **Your own files issue nothing.** Add `--spare-level 2 --use-level 2 --compare-level 2 --use-record NAME --compare-record NAME`
  when independent parties supplied the records. The levels are what you declare: the tool does not check who signed them.
- **Without `--compare`, people's use issues nothing.** `homes.csv` (six made-up homes, from `make_example.mjs`) shows that.
  A machine that is normally off needs no comparison.
- **Both files** need every hour, starting at least 28 days before the first spare hour.
- **Claiming every month:** keep the earlier months in the files and add `--from 2026-04`.
- **`--out folder`** writes the report, the replayable decision and, if anything is allowed, the mint permit.
- **Chance:** the tool redraws the homes on both sides 200 times. It needs at least 10 homes with the offer and 20 without.
  Groups of 50 that were offered nothing were never wrongly clear in 100 tries, but a real 5% rise was clear in only 23.
- **Not caught:** a machine moved onto the meter, or a comparison group picked to look good.

SPK is a test unit. It has no monetary value and is not for sale.
