// Shared by policy_lab_assess.mjs (writes the statement) and
// policy_lab_verify_assessment.mjs (rebuilds it and compares). Keeping one builder
// means the verifier checks the whole statement, not a hand-picked subset.

export const INTOTO_STATEMENT_TYPE = 'https://in-toto.io/Statement/v1';
export const PREDICATE_TYPE = 'https://spectating101.github.io/solarpunk-coin/predicates/claim-decision/v0.1';

// An unsigned in-toto Statement describing the decision. It carries two subjects:
// the canonical evidence digest and the SHA-256 of the evidence-envelope.json file
// bytes, so off-the-shelf tooling that matches subject digests to artifact bytes
// has something to match. It holds no raw rows. This tool signs nothing.
export function buildStatement({ summary, receipt, envelopeFileSha256 }) {
  return {
    _type: INTOTO_STATEMENT_TYPE,
    subject: [
      {
        name: `policy-lab-evidence/${summary.case_id}`,
        digest: { sha256: summary.evidence.evidence_hash },
      },
      {
        name: 'evidence-envelope.json',
        digest: { sha256: envelopeFileSha256 },
      },
    ],
    predicateType: PREDICATE_TYPE,
    predicate: {
      digest_basis: 'subject[0]: sha256 of the canonical (sorted-key JSON) evidence envelope body. subject[1]: sha256 of the bytes of evidence-envelope.json.',
      source_file: { name: summary.source.file, sha256: summary.source.sha256 },
      case_id: summary.case_id,
      policy: summary.policy,
      assurance: { level: summary.assurance.actual_level, declared_by_user: false },
      decision: {
        result: summary.decision.result,
        decision_id: summary.decision.decision_id,
        admitted_maximum: summary.decision.admitted_maximum,
        unit: summary.decision.unit,
        blocking_rules: summary.decision.blocking_rules,
        binding_constraints: summary.decision.binding_constraints,
        reproduced: summary.decision.reproduced,
      },
      evaluated_rules: receipt.evaluated_rules,
      runtime: receipt.runtime,
      evaluated_at: receipt.evaluated_at,
      boundary: summary.boundary,
      not_claimed: [
        'source truth, custody or operator identity',
        'additionality, baselines or double counting',
        'legal issuance authority or monetary value',
      ],
    },
  };
}
