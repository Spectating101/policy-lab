# E5i — Germany EEG settlement evidence-access dossier and verified public DSO source

**Prepared 20 October 2026. No regulator, grid operator, individual or organization has yet been contacted.** The email/form submissions below are ready-to-send source requests, not reports of responses.

## What is already public: avoid requesting redundant data

The original official 2025 **EEG-Jahresabrechnung XLSX**, **Anlage 1h**, already contains an annual accounting by individual **SNB network-operator identifiers** and support category. An independent reparse of the original pinned official XLSX identified:

| TSO regional section | Published DSO-level rows | Annual XLSX source section |
|---|---:|---|
| 50Hertz | 158 | Rows 5–164 |
| Amprion | 215 | Rows 165–382 |
| TenneT | 350 | Rows 383–734 |
| TransnetBW | 127 | Rows 735–863 |
| **Total annual source rows** | **850** | National total row 864 |

**These are 850 reported regional DSO rows, not necessarily 850 unique companies.** The same SNB code can appear in multiple TSO areas. Regional rows labeled "(ÜNB)" are intermediate subtotals reproducing the DSO populations, NOT another payment: summing them along with the DSO rows would double-count billions of euros.

For all eight monetary categories, the published DSO rows sum to the regional totals within **€0.10**. The Amprion DSO summation is **€0.09 greater** than the officially printed market-premium regional total, and **€0.03 below** the feed-in regional total; those original-source minor differences are preserved rather than adjusted. This is entirely separate from E5g's **€13.99 discrepancy between movement records and the annual premium report**.

The source was checked via Python's built-in Office Open XML reader and pinned to the original independently verified E5d workbook SHA-256. No individual SNB identifiers are exported in the derived output.

## Exact missing information

E5e/E5f compare the original **2025 cash account** €18,512,613,956.02 principal EEG outlays with the subsequent **2025 adjusted recipient-year** €17,788,915,037.63 total: **€723,698,918.39 cross-report difference**. The published DSO annual ledger supports the second, eligibility-year side but not the actual *bank payment date*. E5h establishes that substantial EnFG §18/§19/§20 cash moved in September 2026. Still, its totals are mixed over original entitlement years and counterparties.

The priority should not be another 9-million-row extraction. Ask for **a source-native, publicly disclosable reconciliation** of (a) cash booking month/year, (b) original entitlement year, (c) TSO/DSO class, (d) EnFG/EEG settlement code, (e) reversal/advance/true-up classification, (f) signed euro amount. Prefer **aggregates by TSO × eligibility year × calendar booking month × statutory channel**, not identifiable installation data or bank accounts.

For the federal balance transfer, obtain the published EnFG §6 calculation for **May 2026 €1,540,265,654.47** versus the audited 2025 account closing **€1,540,002,991.72** (difference **€262,662.75**), without assuming interest, fees or errors.

## Regulatory data rights and holding institutions

- **[EnFG §19](https://www.gesetze-im-internet.de/enfg/__19.html)**: annual final settlements by **31 August** and settlement-related payment claims by **15 September** of the following year.
- **[EnFG §51(1)(2)(c)](https://www.gesetze-im-internet.de/enfg/__51.html)**: annual disclosure of end-of-year settlement information grouped by each DSO. Original Anlage 1h is one public realization of recipient-side annual financial rows. §51(8) permits use of information disclosed under §51 for both commercial and noncommercial purposes; it is not a blanket certification of reuse rights for every unrelated third-party dataset.
- **[EnFG §59(4)](https://www.gesetze-im-internet.de/enfg/__59.html)**: TSOs must submit original DSO final account/levy settlements and information needed to verify them to the Bundesnetzagentur by **15 September**. The law does not establish that all original bank journal records must be made public.
- **[Bundesnetzagentur's official EEG/EnFG data collection page](https://www.bundesnetzagentur.de/DE/Fachthemen/ElektrizitaetundGas/ErneuerbareEnergien/Datenerhebung/start.html)** lists **Referat 618**, email **eeg-kwkg@bnetza.de**.
- **[Netztransparenz official EEG contact form](https://www.netztransparenz.de/de-de/Impressum/Kontakt)** accepts category **EEG**, classification **Forschung/Lehre**, identity and contact details, message and privacy agreement. Direct official four-TSO publisher emails are listed on its [imprint](https://www.netztransparenz.de/de-de/Impressum).
- Public source archives: [2025 annual source and Anlage 1h](https://www.netztransparenz.de/de-de/Erneuerbare-Energien-und-Umlagen/EEG/EEG-Abrechnungen/EEG-Jahresabrechnungen); [EEG cash account reports](https://www.netztransparenz.de/de-de/Erneuerbare-Energien-und-Umlagen/EEG/Transparenzanforderungen/EEG-Konten%C3%BCbersicht).

### Draft 1 — Joint four-TSO EEG research inquiry (German, ready for form)

**Topic:** EEG. **Classification:** Forschung/Lehre. Use the official contact form; the source above lists required sender name, telephone, email and privacy consent, which must be supplied by the sender.

**Subject:** Forschungsanfrage zu EEG-Jahresendabrechnungen 2025 und Zuordnung der Zahlungen zu Abrechnungsjahren (§§ 19–20, 51 EnFG)

> Sehr geehrte Damen und Herren,
>
> für eine wissenschaftliche Auswertung der veröffentlichten EEG-Abrechnungen 2025 untersuchen wir die Vergleichbarkeit von Zahlungsströmen auf dem EEG-Konto und den späteren Jahresendabrechnungen.
>
> Die veröffentlichte EEG-Jahresabrechnung 2025 enthält in Anlage 1h bereits nach Verteilernetzbetreibern aufgeschlüsselte Vergütungs- und Korrekturbeträge. Für eine zeitliche Überleitung fehlt uns jedoch die Zuordnung der im Kalenderjahr gebuchten EEG-Kontozahlungen zum jeweiligen Leistungs- bzw. Abrechnungsjahr.
>
> Könnten Sie uns bitte mitteilen, ob eine veröffentlichte Tabelle oder eine anonymisierte Auswertung existiert, die EEG-Zahlungen nach Übertragungsnetzbetreiber, Leistungsjahr, Buchungsmonat (2025/2026), Rechtsgrundlage (§ 19/§ 20 EnFG bzw. EEG-Förderzahlung), Zahlungsrichtung sowie Abschlag/Jahresendabrechnung/nachträglicher Korrektur differenziert? Besonders relevant sind die im September 2026 ausgewiesenen Jahresendabrechnungspositionen sowie die Überleitung zur Jahresabrechnung 2025.
>
> Zusätzlich wäre ein Hinweis auf die Abrechnung des im Mai 2026 an den Bund zurückgeführten EEG-Kontoüberschusses nach § 6 EnFG hilfreich.
>
> Wir benötigen weder personenbezogene Anlagendaten noch Bankkontonummern oder nicht anonymisierte Einzelnachweise. Falls entsprechende Angaben nicht öffentlich bereitstehen, würden uns die zuständige Stelle und eine Erläuterung der verfügbaren aggregierten Abrechnung sehr helfen.
>
> Vielen Dank für Ihre Unterstützung.
>
> Mit freundlichen Grüßen
>
> [Name / institutionelle Zuordnung / Kontaktdaten]

### Draft 2 — Bundesnetzagentur Referat 618 (German)

**To:** eeg-kwkg@bnetza.de

**Subject:** Forschungsanfrage: Daten nach §§ 51 und 59 EnFG zur zeitlichen Überleitung der EEG-Jahresabrechnung 2025

> Sehr geehrte Damen und Herren des Referats 618,
>
> ich untersuche die öffentlich verfügbaren EEG-Jahresendabrechnungen 2025 und die EEG-Kontobewegungen 2025/2026.
>
> Nach § 51 Abs. 1 Nr. 2 Buchst. c EnFG werden Angaben zu Jahresendabrechnungen nach Verteilernetzbetreibern zusammengefasst veröffentlicht. Entsprechende jährliche Beträge lassen sich in Anlage 1h der EEG-Jahresabrechnung 2025 nachvollziehen. Für die Abgrenzung zu tatsächlich im Kalenderjahr gebuchten Zahlungen fehlen jedoch Leistungsjahr, Buchungsmonat und die Zuordnung der späteren Zahlungen oder Korrekturen nach §§ 19 und 20 EnFG.
>
> Können Sie mir bitte mitteilen, ob eine öffentlich zugängliche, nach Leistungsjahr und Zahlungsmonat gegliederte Überleitung zu den EnFG-/EEG-Zahlungskategorien existiert, oder welche anonymisierte Aggregation aus den nach § 59 Abs. 4 EnFG übermittelten Abrechnungen hierfür verfügbar wäre? Insbesondere interessieren die Abrechnungsvorgänge bis zum 15. September 2026 für das Leistungsjahr 2025 und die Abrechnung des EEG-Kontoüberschusses an den Bund nach § 6 EnFG.
>
> Eine aggregierte Auskunft nach ÜNB, Abrechnungsjahr, Rechtsgrundlage und Zahlungsmonat ist ausreichend; personenbezogene Anlagen- oder Bankdaten werden nicht angefragt. Über einen Verweis auf die zuständige Publikationsstelle würde ich mich ebenfalls freuen.
>
> Vielen Dank für Ihre Unterstützung.
>
> Mit freundlichen Grüßen
>
> [Name / institutionelle Zuordnung / Kontaktdaten]

## Audit and acquisition status

| Evidence stage | Status |
|---|---|
| 2025 annual DSO-level categories already publicly locatable | VERIFIED — source XLSX Anlage 1h |
| DSO row summation / regional/source precision | VERIFIED — 850 rows; minor Amprion cent differences retained |
| Legally designated publication path and regulator receiving annual account records | VERIFIED — EnFG §§51,59 and BNetzA page |
| Contact channel and addresses | VERIFIED — official publisher form / BNetzA email |
| Actual 2025 performance-year to 2025/2026 cash posting crosswalk | MISSING |
| Authorized original payment-level source files | NOT OBTAINED |
| TSO/BNetzA correspondence sent | **NOT SENT** |
| E5f remaining cash versus entitlement difference | **€723,698,918.39 — UNALLOCATED** |

**Next external dependency:** submit Draft 1 through the official Netztransparenz EEG/Forschung/Lehre form (identity/telephone/email and privacy consent required). Send Draft 2 to the BNetzA official address. Do not claim an external inquiry has been filed before it is actually sent. If the response provides a statutory public publication link, acquire the source and verify its year and cash-posting grain before adjusting E5f.
