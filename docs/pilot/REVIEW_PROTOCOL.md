# Independent reviewer session

Target: three genuine domain professionals, with at least two reviewing roles represented. This is a small exploratory evaluation, not a statistical product-market-fit study.

1. Before opening the examples, write your actual review question, the evidence available, the decision you would make, missing proof and the workflow you normally use.
2. Use your usual spreadsheet, Python or other process. Record elapsed seconds, interruptions, conclusion and confidence. Do not invent a baseline time from memory.
3. Review the same permitted input with Policy Lab. Record elapsed seconds, the conclusion, false flags, missing support and whether another reviewer could follow the output.
4. Explain, in your own words, whether inverter production alone proves grid export and whether a consistency PASS authorizes a certificate.
5. State whether anything changed: the decision, a request for missing proof, confidence in an unchanged conclusion, or the time needed for handoff.
6. Identify a distinct second case if you have one. A repeated click on the same example does not establish repeat demand.
7. Open review.html and download your response. Return it through the contact channel agreed with the person sharing this kit. Do not include source data or customer identifiers.

The fictional accepted case establishes consistency with supplied declarations. The overlapping-claim case blocks. The published inverter supports approximate production, while export and rights remain unknown.

Run the installed package independently using README.txt and RUN_EXAMPLES.mjs. If you need coaching, record that fact. Do not count a coached or automated rehearsal as an unaided independent session.

The response form records self-reported observations. It does not verify identity or independence. The source CLI can score a JSON array of completed responses with:

    node scripts/pilot_kit.mjs score --responses responses.json --out summary.json

Empty responses remain EXTERNAL_REVIEW_PENDING. Internal rehearsals stay INTERNAL_REHEARSAL_ONLY. No commercial conversion or causal productivity improvement is inferred from responses.

Choose a new summary filename. The scorer refuses existing files, including aliases of the response source, and records the response file's SHA-256. Its output is owner-readable/writable by default; choose the output location and any sharing permissions deliberately.

