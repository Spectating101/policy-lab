# What to check before paying out on household solar claims

*For schemes that pay, credit or mint against small solar sites: energy tokens, certificate issuers and aggregators, feed-in and community energy programmes. Based on a pre-registered test on 300 real homes; method and caveats in [README.md](README.md).*

## The menu

| Step | What it needs | What it stops | Honest claims held | Inflation that usually still passes |
|---|---|---|---:|---|
| **1. File checks** | The claimant's meter or inverter file, declared capacity and dates | Claims larger than the file, energy already sold, readings before installation, gross oversizing | 1.5% | **+25%** of every reading (passes 79% of the time) |
| **2. + Free public-data checks** | Postcode or coordinates; public weather data | Also copied days (99%), output at night (100%), household use passed off as solar (99.96%), most noisy copies (68%) | 2.2% | **+25%** (passes 62% of the time) |
| **3. + Shared registry** | Schemes compare claimed readings, or their fingerprints, across sites | Also another site's readings claimed as yours: 30% → **99%** | 2.2% | +25% |
| **4. + One independent record** | A bill, utility data or second meter for the period | Uniform inflation: +10% caught **99%** of the time | 2.2% | +5% (passes about half the time) |

**Expected loss to an attacker who inflates as far as usually passes:** about 20 kWh per 100 honest kWh with step 1, 15.5 with step 2, and about 2.5 once a record is required.

## What we would tell a scheme

1. **Turn on steps 1 and 2 now.** They are automatic, need no hardware and no cooperation, and catch the clumsy fakes, such as copied days, night output and swapped channels. That costs under one extra honest claim per hundred held for review. Policy Lab's fleet screen does this for a whole fleet in one run (`npm run fleet:screen`; see [`docs/examples/fleet_screen`](../../examples/fleet_screen/README.md)).
2. **If anything of real value is paid or minted, require step 4.** Quiet uniform inflation of 10 to 25% is the cheapest fraud and the most profitable one, and nothing free sees it. One independent number for the period (a utility bill, a utility data feed or a second meter) does.
3. **Share fingerprints with other schemes (step 3).** Copied data is invisible to one scheme on its own and nearly always visible across schemes. This is also the only practical guard against the same rooftop being paid twice by two programmes.
4. **Hold, don't reject.** A hold means "look before paying". Honest holds cluster in a few sites whose recorded capacity is wrong; fixing the record clears them for good.
5. **Recalibrate yearly.** Thresholds set on one year held twice their target share of honest claims the next year.

## What none of this catches

- A site that existed before it was registered, or a forged installation date. Glow found 7 of 11 farms doing this in 2024; it was caught through historical satellite imagery.
- An installer who was never on site, which the Australian Clean Energy Regulator has prosecuted.
- A meter that lies at the source.

These need imagery, registry history, audits or signed meters. This test does not measure them.

*Faults were planted in real data; the second record was simulated; one network, 2010-13. Treat the numbers as the shape of the trade-off, not as the rate of fraud in any scheme.*
