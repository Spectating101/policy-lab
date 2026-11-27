# HS and Policy Lab: executed engineering-policy loop

This run connects real saved Hardware Splicer digital studies to Policy Lab's existing application foundation. Both Fielddeck baselines were rebuilt with the native CAD/calculation pipeline. A Policy Lab review then returned explicit higher-load requirements, which HS used to execute and retain a new revision. All seven policy reviews reproduced from their original evidence files.

## Observed results

| Saved design and policy | Conservative modeled work runtime | Modeled work power | Decision |
|---|---:|---:|---|
| Fielddeck 7, original engineering targets | 2.781818 h | Not projected into this evidence packet | HS requirements passed |
| Fielddeck 7, minimum 3-hour product target | 2.781818 h | Not required by this policy | BLOCKED |
| Fielddeck 5, minimum 3-hour product target | 3.166 h | 7.25 W | ADMIT_WITH_LIMIT |
| Same Fielddeck 5 evidence, minimum 4-hour target | 3.166 h | 7.25 W | BLOCKED |
| Fielddeck 5, 3-hour / 8-watt / 0.3-amp-margin targets | 3.166 h | 7.25 W | ADMIT_WITH_LIMIT |
| Fielddeck 5 revision 2, higher modeled Pi workload | 2.55 h | 9.0 W | BLOCKED |
| Fielddeck 5 evidence requested for physical operation | 3.166 h | 7.25 W | BLOCKED: physical evidence required |
| Fielddeck 5 policy requiring measured energy | Missing | Missing | BLOCKED: missing fact |

The ordinary modeled supply margin was 0.48 A in both Fielddeck 5 revisions. The higher-load trial changed the declared Pi work-current assumption from 1.0 A to 1.35 A and the minimum runtime requirement from 2.5 to 3.0 hours. It held the other registered design inputs fixed. The native job completed successfully while its engineering requirement failed; both engines preserved that distinction.

The three-hour and eight-watt thresholds are explicit pilot product targets, not a newly inferred user specification. The smaller display is an existing HS engineering variant. This run compares and evaluates those existing designs; it does not establish a universal optimizer or automatically discover a redesign.

## Connected responsibilities

| Layer | Executed behavior |
|---|---|
| HS engineering engine | Builds the saved digital design, runs native checks, retains requirements, metrics, limitations and artifact hashes. |
| HS exchange | Exports the exact revision, complete study, package identity and explicitly unit-mapped modeled facts. |
| Policy Lab application | Applies configurable product targets through the existing decision foundation and preserves exact input/result bytes in the existing job store. |
| Feedback to HS | Replays the review, validates the source revision and proposed requirements, then the explicit pilot command runs a new native revision. |

The importer itself produces a proposal; it does not silently enqueue work. The pilot runner explicitly calls the existing HS revision engine after review replay.

## Verification

- 73 numeric-unit mappings and both exchange schemas matched across repositories.
- Seven distinct reviews passed original-evidence replay.
- The returned proposal produced one actual native HS revision, with its execution result retained.
- Revision-1 feedback was rejected after revision 2 existed.
- Altered evidence and a substituted expected digest were rejected.
- Missing measured-energy data and requests for physical operation remained blocked.
- Focused local suites passed: 14 HS tests, 12 hardware-policy tests and 12 unchanged foundation tests. Test fixtures and this native experiment are separate evidence.

### Active-engine compatibility follow-up

The first Optiplex smoke test exposed a legacy drone case detail: its metric dictionary also retains Boolean outcome flags and a final-position vector. Adapter **1.0.1** preserves that metadata and still projects only explicit finite scalar facts. Known numeric metrics reject Boolean, array and string substitutions; nested nonfinite values remain invalid.

The corrected code passed **13 hardware-policy tests and 12 unchanged foundation tests on Node 22.21.1**, alongside the **14 HS tests** already passed on the Optiplex Python environment. The existing Policy Lab preflight passed. A real saved drone project then completed the active HS export → Policy Lab review → original-byte replay → HS feedback validation sequence. Its five-gram payload change remained an unexecuted proposal.

The original native Fielddeck execution and its version-1.0.0 receipts remain unchanged. All seven original source/policy combinations were also assessed afresh under version 1.0.1; every decision stayed the same and every new review replayed. Those records are in [current-code/summary.json](current-code/summary.json). The native calculations were not repeated for this compatibility fix. Full Optiplex validation and installation records are in [optiplex-verification.json](optiplex-verification.json).

The full structured results are in [summary.json](summary.json), the native successor is in [revision-execution.json](revision-execution.json), and all retained payload files are listed in [artifact-manifest.json](artifact-manifest.json). Original exported bytes are under `evidence/`; each review has its policy decision, readable report, replay result and job receipt under `reviews/`. The original calculation and CAD source identities remain inside each HS export's full study manifest.

## Source identity

HS adapter source was published as `84d88ba7d84c4ec99e76f8c0d5dc84a934ed2596`, based on the active committed engineering engine `f28a29e6269d54fc5db308119c0c21b8913e87d0`. Policy Lab adapter source was published as `2c9bfe49da8c4ee79892701648b0c14fde703342`, based on `68e7ac2279129b036038db009ca2195cef7040b5` plus an unchanged copy of the existing local owner-product foundation. That foundation's source SHA-256 is `3fcb5225faa646e5eefdeeb1a3e925779c1075dddfa9b2b8dab851319faced17`.

The experiment ran before those code commits were published. The evidence accurately records a dirty exporter checkout at the base revision and hashes the exporter source itself. Policy Lab receipts bind the actual adapter/foundation/core implementation hashes. Commit labels do not substitute for those byte identities. Source and output paths identify the finite experiment workspace; they are not portable installation requirements.

## Reproduction

With the HS digital dependencies and Node installed, run from this Policy Lab checkout:

```bash
python applications/hardware-policy/fielddeck-pilot.py \
  --hs /absolute/path/to/hardware-splicer \
  --out /absolute/path/to/a-new-pilot-directory
```

Use `--resume` only with the original saved project directory. Saved reviews are bound to the implementation files that evaluated them; a code change requires a fresh evaluation. Native project IDs and timestamps will differ in a new run, while the modeled outcomes and decisions should reproduce from the same retained source.

## Limits

These are digital geometry and declared calculation results. They do not establish physical fit, measured battery runtime, source authentication, purchase readiness, price validity, legal authority or monetary performance. The run performs no physical operation or payment. The solar-storage economic model and measured Energy Log are separate application layers and are not invoked by this first engineering-policy connection.
