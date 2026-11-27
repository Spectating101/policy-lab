# Policy Lab — typed mechanical fixture review

This opt-in local backend application receives original bytes of the new HS mechanical fixture evidence, verifies the supplied export SHA, typed facts/units, source identity and engineering check consistency, and assesses explicit nominal geometry targets through Policy Lab's existing application foundation. It refuses unverified physical-operation requests and produces proposal-only requirement feedback.

    node applications/mechanical-fixture-policy/run.mjs review --evidence /actual/hs/mechanical-evidence.json --sha256 HASH --policy applications/mechanical-fixture-policy/example-policy.json --out /new/review
    node applications/mechanical-fixture-policy/run.mjs verify --evidence /actual/hs/mechanical-evidence.json --review /new/review/review.json
    node --test applications/mechanical-fixture-policy/test/*.test.mjs

An ADMIT_WITH_LIMIT decision is about **digital declared nominal geometry**, not manufacturing readiness, source authentication, real connector fit, bench measurement or ESD safety. The receiver does not reopen native CAD or call an external LLM. The current canonical Policy Lab surface and UI are deliberately unchanged; promoting this opt-in prototype requires a separate reviewed release.
