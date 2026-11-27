# Tonight's Policy Lab conversion package

Concrete deliverables: repaired verification software, a local reviewer kit, three bounded sample findings, independent replay, an evaluation response form and scorer, a fixed-scope pilot proposal, and outreach drafts.

Build a fresh pack from Node 22:

    npm run policy-lab:pilot-kit -- build --out /path/to/empty/reviewer-kit

It contains its own offline-installable package, local demo, readable sample outputs and required source acknowledgments. The generated manifest identifies the source revision and whether tracked changes were present.

`npm --prefix frontend run build` also generates `frontend/public/pilot/`, the browser preview, and `policy-lab-reviewer-kit-0.1.0-rc.2.zip`. This build needs Node 22, npm and Python 3. Only fictional and pinned public files enter that directory. The preview's forms download JSON locally; they do not transmit a request or accept an order.

The intended next evidence is three genuine professional review sessions, one agreed paid scope and a distinct second case. These are external outcomes, not generated artifacts. The initial evaluation-status.json honestly records no external responses and no measured revenue.

See PILOT_OFFER.md, REVIEW_PROTOCOL.md, OUTREACH_DRAFTS.md, METHODS.md and INTAKE.md. Historical commercialization proposals remain historical; this package is the current owner-requested preparation sprint, not evidence that their external gates were completed.

Verification: `npm run policy-lab:pilot-test` builds a fresh kit, checks its file fingerprints, installs with an empty offline cache and reproduces both sample decisions. With a built preview running, `CASE_WORKBENCH_URL=http://127.0.0.1:4173/ npm run policy-lab:test-browser` checks source/claim freshness in Chromium, Firefox and WebKit. Install those Playwright engines first, or select installed engines with `POLICY_LAB_BROWSERS`. The existing workbench capture also accepts `POLICY_LAB_BROWSER=firefox` or `webkit`.

