/**
 * Fixed, previously recorded research-extract identity checks.
 *
 * These hashes are committed in frozen result manifests and corroborate ONLY
 * that received CSV bytes equal a specific reference extract. They do not
 * authenticate the source publisher, the physical meter, channel meaning,
 * owner authorization, calibration, issuance, or use/redistribution rights.
 * This register contains no household identifiers or original meter rows.
 *
 * New user-provided files MUST remain unpinned L0 unless exactly equal to a
 * reviewed, committed reference. Do not add a user-defined pin override.
 */
const REFERENCES = Object.freeze({
  RC1_INVERTER_SITE_A: Object.freeze({
    family: 'INVERTER_AC',
    sha256: 'c75822f7a7aa40bc690eeb7a75ecceeb5a1a2cafcb0257e3555067d768e8a319',
    manifest: 'docs/product/rc1/results.json'
  }),
  RC1_INVERTER_SITE_B: Object.freeze({
    family: 'INVERTER_AC',
    sha256: '14fb51a4148e2029f98a92a7ff6d41d10e3c8fa0134ed9b8b582f97cb591f64',
    manifest: 'docs/product/rc1/results.json'
  }),
  AUSGRID_V2_CASE_1: Object.freeze({
    family: 'AUSGRID_GROSS',
    sha256: '60bd310db6ee4e1b5010358e7f69e2c00f976bf6e1f3aba389f04601cbaa2872',
    manifest: 'docs/product/value_benchmark_v2/RESULTS.json'
  }),
  AUSGRID_V2_CASE_2: Object.freeze({
    family: 'AUSGRID_GROSS',
    sha256: '89960b6c7d5fcfa3585e266ef33eb663fdfb34b850af60a7057d8826389e2f1e',
    manifest: 'docs/product/value_benchmark_v2/RESULTS.json'
  }),
  EUROPEAN_DIRECTIONAL_V3: Object.freeze({
    family: 'DIRECTIONAL_REGISTERS',
    sha256: '12de3cb264c0def1aee8012e453b749c67056e56012aaac6d1da2779501a8f63',
    manifest: 'docs/product/value_benchmark_v3/RESULTS.json'
  })
});

export function verifyKnownResearchExtract({referenceId,family,actualSha256}={}) {
  const prefix='Policy Lab frozen source pin: ';
  if(typeof referenceId!=='string'|| !Object.hasOwn(REFERENCES,referenceId))
    throw Error(prefix+'unknown reference: fail closed, no user-defined source identity');
  const known=REFERENCES[referenceId];
  if(family!==known.family) throw Error(prefix+'wrong measurement family for '+referenceId);
  if(typeof actualSha256!=='string'||!/^[0-9a-f]{64}$/.test(actualSha256))
    throw Error(prefix+'invalid computed SHA-256');
  if(actualSha256!==known.sha256)
    throw Error(prefix+'byte mismatch for '+referenceId+'; plausible channel or unit substitutions cannot pass this frozen reference');
  return Object.freeze({
    schema:'policylab.frozen_research_extract_match.v1',
    reference_id:referenceId,
    frozen_manifest:known.manifest,
    digest_algorithm:'SHA-256',
    exact_extract_bytes_matched:true,
    independent_original_meter_custody_verified:false,
    signed_source_authority_verified:false,
    physical_channel_semantics_verified:false,
    legal_energy_entitlement_verified:false,
    source_assurance:'L0',
    boundary:'Matches a precommitted research CSV extract only. This is not a signed custodian statement, secure origin proof, permission, or a certificate.'
  });
}
