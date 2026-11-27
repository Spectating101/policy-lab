# Policy Lab experimental witness-station operating-envelope review

This backend-only application reuses the current Policy Lab shared application assessment foundation. It independently checks declared HS witness station source, frozen optimization policy and native software fixture hashes, recomputes candidate electrical constraints and produces a replay-verifiable decision.

Example:

    node applications/witness-envelope/cli.mjs review \
      --feasibility /HS/run/feasibility.json \
      --experiment /HS/source/experiment-20261120.json \
      --station /HS/source/station-spec-5v.json \
      --native /HS/run/original-verification.json \
      --sha256 EXACT_LOWERCASE_64_CHARACTER_SHA256 --load 13 --out /NEW/OUTPUT

Use the analogous verify action with the same four source file parameters and --review /OUTPUT/review.json. The SHA input is the lowercase 64-character digest, not a path.

Results under the analyst-frozen assumptions: 10 ohm BLOCKED, 13 ohm ADMIT_WITH_LIMIT (DIGITAL ONLY), 15 ohm BLOCKED. This does not grant authority to fabricate, power on, calibrate, claim metrological independence or mint energy tokens. The measured reference was synthetic, and actual shunt/source/component selection remains unresolved. The selected voltage range, load tolerance, headroom and current floor are *trial assumptions* rather than verified component specifications.

The shared Policy Lab foundation is reused, not replaced. This is an opt-in research application branch; the canonical Policy Lab UI and current surface are not altered.
