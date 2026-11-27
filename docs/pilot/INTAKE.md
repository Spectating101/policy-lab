# Private pilot intake

Start with a description of the review question and file schema, not a transfer of raw files.

Agree:
- the source owner and the person authorized to run the review;
- what the file actually measures, units, time window and UTC offset;
- the declared installed capacity;
- any source or independent records and what they can genuinely establish;
- the customer's review requirements and appointed domain reviewer;
- which outputs may be shared, who can access the full evidence, and retention/deletion responsibilities.

The initial workflow runs locally on a customer-controlled machine. The package does not offer hosted storage, accounts or a raw-data upload endpoint. Filesystem permissions do not establish encryption, backup control, independent custody or contractual authorization.

The standalone package supports interval CSV screening and declared claim-readiness checks. Supply the case request and source files locally. Use the package help and the included examples.

For a three-policy full dossier, use the matching repository's maintained E19/E20 workflow. E19's supported source is generic, explicitly zoned interval-kWh CSV with export or generation plus site load. It refuses unsupported formats, symlinks and absent permission acknowledgment:

    node scripts/e19_authorized_dossier.mjs build --csv /private/source.csv --capacity-kw 5 --out /private/new-dossier --acknowledge-authorized

    node scripts/e19_authorized_dossier.mjs verify --dir /private/new-dossier --expect-manifest-sha256 DIGEST_RECEIVED_SEPARATELY

The acknowledgment is a self-declaration, not verification of permission. Full dossiers contain raw evidence and are private. The separately exported E19 summary omits original readings, filenames, time windows, quantities and source fingerprints; even coarse outcomes must be reviewed before sharing. E20 adds local retention controls; deletion still requires its operator or a configured scheduler.

Do not email meter files or credentials in response to the public pilot request. Resolve unsupported meanings or unavailable rights with the source owner and appropriate reviewer.

