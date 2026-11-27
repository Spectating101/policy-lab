# Locked cohort and intake diagnostic scope

The selection rule was committed in `defe39b` before acquisition or screening.
The native CSV acquisition inventory has now reached 20 systems in May 2019.
The IDs and source hashes in preparation.json are fixed before any CLI run.
No system will be replaced in response to an importer error or a HOLD.

Preparation found 90 negative AC values in 14 of the 20 systems.
They are all retained in the ignored diagnostic CSVs. This is a blocked
preparation, not a claim that the cohort satisfies the importer contract.
The next invocations will record the unmodified installed CLI response to
the whole cohort and each original system, including input errors.
Input refusal is not HOLD, false alarm, detection or a successfully screened
system. Successful isolated imports cannot establish fleet PASS.
No sentinel-to-missing conversion, alternate month, smaller replacement fleet,
clock repair or planted data will be used to bypass this preparation failure.
The first-five PASS audit and first-three PASS injections remain conditional
on real fleet PASS results under the original rule.
