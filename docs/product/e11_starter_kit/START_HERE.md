# Policy Lab Evidence Check — Starter Kit

**Research preview. No installation or account needed for the browser experience.**

Open the app at `#check`, choose a path, and export the decision JSON.

## Five-minute walkthrough

1. Choose **Try a worked example** to assess `sample-unsigned.csv` (fictional one-plant interval data).
2. Inspect the three policies: OPEN can return `ADMIT_WITH_LIMIT` **in a simulation**; PILOT and STRICT must `BLOCK` the unsigned source.
3. Download your research assessment JSON. `example-assessment.json` is a deterministic reference from the included CSV.
4. To use your own file, choose **Check my CSV**. It is read in-browser, not uploaded to a Policy Lab API. Declare nameplate kW; see `CSV_SCHEMA.md`.
5. For all technical objects, select **Open full technical review** inside the app.

## Bundle contents

- `sample-unsigned.csv`: fictional single-plant sample, L0
- `example-assessment.json`: policy decisions and default privacy-preserving export
- `CSV_SCHEMA.md`: field/schema and scope
- `LIMITS_AND_USE.md`: precise research/issuance boundaries
- `real-grid-context.csv`: real published *German national-grid aggregate* historical solar readings; **not** site evidence
- `real-grid-manifest.json`: full-source and extract hashes, attribution, units

**Keep the original private CSV locally** for independent replay. A matching decision digest checks calculation integrity, not physical custody, ownership or sales. This ZIP is a portable research sample/documentation kit, not a standalone offline application, installer or certification.
## Additional source interpretation (E12)

Choose the Inverter or Utility directional format from the local checker source selector. Use `real-site-inverter-hourly.csv` with **50 kW declared inverter capacity** and **explicit +03:00** for the June excerpt: all three policies BLOCK without surplus/export proof. Use `utility-directional-sample.csv` with declared 5 kW only as a **fictional** utility Wh demonstration. See `SOURCE_FORMATS.md`. No included sample represents certified grid export, and all sources remain L0.

## E13: Comparing two files does not independently authenticate them

Use **Check my CSV → Compare TWO sources** to load the actual published inverter excerpt and the **FICTIONAL** generated utility companion. The utility rows are 70% of the inverter output, **not actual utility statements**; perfect alignment is expected and meaningless as independent corroboration. See `CROSS_SOURCE_RECONCILIATION.md` and `FICTIONAL-matched-utility-70pct.csv`. A real utility record from the same site is not included.
