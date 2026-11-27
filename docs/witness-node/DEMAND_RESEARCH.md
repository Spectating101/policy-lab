# Is a witness device actually wanted, and how would we build it?

Desk research, 2026-11-24. The question is whether the hardware Hardware Splicer
would build for Policy Lab (a signed, independently clocked energy logger) meets a
real need, and what it would have to do to be accepted. Sources are listed at the
end. Most are official scheme pages; vendor and blog claims are marked.

## Bottom line

**There is a real need, but it is not "a cheaper meter".** The schemes that pay for
solar energy now want three things a file cannot give:
- data captured automatically at the source;
- protection against editing;
- an independent cross-check.

Policy Lab plus a witness device supplies all three.

The fraud that has actually been prosecuted, however, is mostly in the
**paperwork**: false installer declarations, systems that were never installed, and
forged install dates. Edited meter files are not the main pattern. So the device
must prove **that a system exists, where it is, and since when**, not just count
kWh.

## Demand evidence

| Where | What they require or reward | What it means for us | Strength |
| --- | --- | --- | --- |
| **Taiwan T-REC, small self-use sites** | Sites report either by **automatic upload every 15 minutes** or by a **monthly meter photo** uploaded by the 3rd of the month. Automatic upload may not lapse for more than 3 days. Sites that upload automatically, or that are 50 kW or below, are audited every 3 years instead of yearly. Self-use sites of 50 kW or below with no certificate transfer are exempt from fees. Counting starts from a meter reading photographed by the inspector. Since 2026-01-22, small monthly amounts are issued as fractional certificates. | The monthly-photo route is weak evidence that a witness could replace. A device that meets the 15-minute automatic-upload rule fits an existing slot. **Unknown:** which devices T-REC accepts for automatic upload. One blog says Taipower installs a smart meter; this is unconfirmed. | Strong hook, one open question |
| **Taiwan market** | RE100 reported at SEMICON Taiwan 2026 that green power is only 6% of manufacturing use, and supply lags demand. Taipower added small-volume green power products in 2026. | Buyers want more certified green kWh, so small sites have a reason to certify. | Strong, indirect |
| **Carbon digital MRV** | Verra approved the first digital-MRV credits from a solar farm in February 2026. Gold Standard runs a digital-MRV pilot whose auditors must check that the system can "accurately capture, transmit, store" data and that it has "security measures to prevent manipulation", including cross-checks between sources. The World Bank describes cross-checking smart-meter generation against solar irradiance. | This is exactly Policy Lab (cross-checks) plus a witness (capture and tamper evidence). The standards bodies now ask for it explicitly. | Strong |
| **D-REC (distributed solar, emerging markets)** | Small devices are grouped and validated as a group. The plausibility check is capacity × specific yield × a 1.2 tolerance. Pay-as-you-go solar firms already send meter data by API. | Their check is much weaker than Policy Lab's screen, which is room for Policy Lab. The hardware already exists there, so the gap is verification, not devices. | Medium |
| **Energy DePIN** | Sourceful's Zap (ESP32-C3) reads utility smart meters and signs JWTs with ECDSA; its firmware is alpha. Its separate gateway has a crypto chip. | This is the same pattern as our logger and confirms it is buildable and wanted. It is not a differentiator on its own. | Medium |

## What fraud actually looks like

- **Australia (Clean Energy Regulator, 2025–2026):**
  - convictions for false statutory declarations behind small-scale certificates;
  - a jail sentence for claiming installs that never happened;
  - 21 companies suspended over false install statements;
  - certificates created for non-compliant installs.

  We found no prosecution for edited meter data.
- **Glow (from earlier research, 2024):** 7 of 11 farms forged their install dates.
  Data checks could not see it.
- **Taiwan:** no published fraud case was found. The rules allow certificate
  revocation and inspector follow-up.
- **Research:** a May 2026 paper (IEEE Transactions on Smart Grid) treats
  prosecutors' tampering with meter data to over-claim generation as a known threat.

**Implication:** a witness is most useful when its first signed record, its GPS
position and its install photo prove existence and start date. Policy Lab's screen
then covers whether the kWh are plausible.

## What the device must do to be useful

Derived from the requirements above:
1. **Count from a certified meter, not a hobby sensor.**
   - Read the S0 pulse output of a MID-certified meter. For example, the Eastron
     SDM120 pulse variant is class B, 1000 pulses/kWh, rated 120 or 230 V, about
     US$75 abroad; no Taiwan price was found.
   - An INA219 is fine for a bench rig and not acceptable as evidence.
2. **Report every 15 minutes, automatically,** and survive outages of up to 3 days
   with backfill. This matches T-REC's automatic-upload rule.
3. **Sign each record in a secure element and chain the records,** so edits,
   deletions and replays show.
4. **Prove place and time:** a GPS position and GPS time, plus a first signed
   "install" record.
5. **Provide an independent cross-check:** either an irradiance reference cell
   beside the panels, or the clear-sky and weather models Policy Lab already has.
   IEC 61724-1 classes A and B call for plane-of-array irradiance sensors, which
   would be the formal route.
6. **Hand its output to Policy Lab:** a signed log, which the checker verifies and
   converts to the screen's CSV format, as in `firmware/tools/verify_log.py`.

## How we would build it here

| Stage | What | Status | Hardware Splicer's job |
| --- | --- | --- | --- |
| 0 | Bench rig: ESP32, INA219, DS3231, NEO-6M, SD card, small panel and load | Design passes HS checks (#352); firmware written and compiled, not run | Parts list, wiring sheet, board |
| 1 | **S0 witness:** the same core, reading a MID meter's pulse output through an optocoupler | Design passes HS checks (#352); firmware still needs a pulse-count path | Isolation, enclosure, mains-side safety review |
| 2 | Add an ATECC608 secure element, 15-minute upload with 3-day backfill, and a signed install record with GPS and photo hash | Not started | Footprint, key provisioning procedure |
| 3 | Add an irradiance reference cell for an independent check | Not started | Mounting and sensor interface |
| 4 | "Fake it" switch for the cheating-meter test bench | Not started | Fault-injection mode |

**Where to run it legally:**
- We found no Taiwan rule allowing plug-in balcony solar on a home circuit.
- So stage 0 runs **off-grid**: a panel into a load or battery, with nothing
  connected to the house.
- Stage 1 and later need **an existing, licensed site**, where the device only reads
  the certified meter's pulse output and touches nothing in the power circuit.

## Questions only a person can answer

1. **T-REC Centre:** what device or data path qualifies for automatic 15-minute
   upload, and must the meter be a BSMI-verified revenue meter? One email or phone
   call settles the biggest open question.
2. **One real small self-use site** (≤50 kW) willing to host a stage-1 witness: an
   installer contact, a school, or family.
3. **Prices in Taiwan** for an S0-output DIN-rail meter rated for 110/220 V.

## Limits of this research

- These are desk sources. Several official T-REC pages are marked as being revised.
- The I-REC and EnergyTag rulebooks were not read directly.
- The Taiwan legal status of balcony solar is "no rule found", not "illegal".
- No device or meter was tested.

## Sources

- T-REC: [FAQ](https://www.trec.org.tw/faq), [application and management procedure](https://www.trec.org.tw/page/%E5%86%8D%E7%94%9F%E8%83%BD%E6%BA%90%E6%86%91%E8%AD%89%E7%94%B3%E8%AB%8B%E5%8F%8A%E7%AE%A1%E7%90%86%E4%BD%9C%E6%A5%AD%E7%A8%8B%E5%BA%8F), [fractional monthly certificates (2026-01-16)](https://www.trec.org.tw/hot-news/2026-01-16%2013-58-24), [implementation rules](https://www.trec.org.tw/page/zh-tw_Certificated%20Test%20Points), [revised procedure summary](https://www.dajia.taichung.gov.tw/media/1241313/再生能源憑證申請及管理作業程序修正總說明.pdf)
- Taiwan market: [Bnext on the 2026 green power shortage](https://www.bnext.com.tw/article/90848/2026-green-power-shortage-crisis), [SEMI on surplus renewables](https://www.semi.org/en/blogs/making-renewable-energy-available-and-making-better-use-of-it-the-next-step-for-surplus-re-in-taiwan), [Eco-Business on Taipower green power sales](https://www.eco-business.com/id/news/taiwan-utility-expands-green-power-sales-as-firms-seek-renewable-supply/)
- Digital MRV: [SustainCERT on Verra's digital MRV for renewables](https://www.sustain-cert.com/news/DMRV-for-renewable-energy-vcs), [SustainCERT on the Gold Standard pilot](https://sustain-cert.com/news/gold-standard-dmrv-pilot), [Gold Standard dMRV VVB requirements v0.1](https://globalgoals.goldstandard.org/standards/DMRV-Programme-VVB-Requirements-v.0.1.pdf), [World Bank document](https://documents1.worldbank.org/curated/en/099605006272210909/pdf/%20IDU0ca02ce8009a2404bb70bb6d0233b54ffad5e.pdf), [Oxford Institute for Energy Studies on digital MRV for hydrogen](https://www.oxfordenergy.org/publications/digital-mrv-for-green-hydrogen-a-scoping-study-on-granular-electricity-matching-and-hydrogen-certification/)
- D-REC: [dMRV technology overview](https://d-rec.github.io/drec-origin/introduction/dmrv-technology-overview.html), [Okra Solar on D-RECs](https://okrasolar.com/blog/d-recs-enabling-new-finance-opportunities-for-off-grid-energy-access)
- DePIN: [Sourceful Zap firmware](https://awesome.ecosyste.ms/projects/github.com%2Fsrcfl%2Fsrcful-zap-firmware), [Srcful gateway](https://github.com/srcfl/srcful-gateway), [DePIN Hub on Srcful](https://depinhub.io/projects/srcful/)
- Fraud: [CER: installer convicted over false declarations (2026)](https://cer.gov.au/news-and-media/news/2026/september/solar-installer-convicted-over-false-statutory-declarations), [CER quarterly compliance update](https://cer.gov.au/news-and-media/media/2026/october/solar-industry-under-compliance-spotlight-latest-quarterly-update), [RenewEconomy: 21 companies suspended](https://reneweconomy.com.au/regulator-suspends-21-companies-in-crackdown-on-false-statements-over-solar-and-battery-installs/amp/), [arXiv 2605.17039, PV generation fraud detection](https://arxiv.org/abs/2605.17039)
- Standards and hardware: [Hukseflux on IEC 61724-1:2021](https://www.hukseflux.com/uploads/inline/iec_61724-1_2021_version-what_is_new_v2403_0.pdf), [Eastron SDM120 datasheet](https://cdn.shopify.com/s/files/1/1033/7545/files/SDM120_Series_Datasheet.pdf)
- Balcony solar: [Reccessary on plug-in PV](https://www.reccessary.com/zh-tw/insight/balcony-PV-trend) (no Taiwan rule found)
