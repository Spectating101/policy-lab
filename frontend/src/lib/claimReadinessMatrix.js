/**
 * Bounded claim-level interpretation of the *actual* V2/V3/RC1 evidence report.
 * A source-labeled observation can be supported with limits even while the
 * legal/financial energy-rights decision remains blocked. No derived data or
 * custodian authentication is fabricated here.
 *
 * Internal, experimental reader assistance — not regulatory eligibility rules.
 */
import {verifyKnownResearchExtract} from '../../../packages/constraint-core/src/known-source-pins.js';
const POLICY_IDS=new Set([
  'LAB-CASE-OPEN-004','ENERGY-CASE-PILOT-005','ENERGY-CASE-STRICT-006'
]);
const SPECS=Object.freeze({
  BROWSER_LOCAL_INVERTER_PRODUCTION_CONTEXT:{
    metrics:[
      ['GROSS_PV_SOURCE_ESTIMATE','INVERTER_GENERATION_ESTIMATE_NOT_GRID_EXPORT','Approximate gross inverter AC production']
    ],
    absent:['INDEPENDENT_GRID_EXPORT','MEASURED_SITE_LOAD']
  },
  BROWSER_LOCAL_MAPPED_GENERATION_CSV:{
    metrics:[
      ['GROSS_PV_SOURCE_ESTIMATE','MAPPED_GENERATION_ESTIMATE_NOT_GRID_EXPORT','Source-labeled gross generation (mapped column)']
    ],
    absent:['INDEPENDENT_GRID_EXPORT','MEASURED_SITE_LOAD']
  },
  AUSGRID_STYLE_GROSS_METER_CHANNELS_L0_UNVERIFIED:{
    metrics:[
      ['GROSS_PV_SOURCE_READING','GROSS_PV_GENERATION_NOT_NET_EXPORT','Source-labeled gross PV generation'],
      ['GENERAL_CONSUMPTION_SOURCE_READING','GENERAL_CONSUMPTION_NOT_NET_GRID_IMPORT','Source-labeled general consumption'],
      ['CONTROLLED_LOAD_SOURCE_READING','CONTROLLED_CONSUMPTION_SEPARATE_CHANNEL','Source-labeled controlled load']
    ],
    absent:['INDEPENDENT_GRID_EXPORT','NET_SURPLUS']
  },
  FLUVIUS_STYLE_DIRECTIONAL_GRID_SOURCE_REPORTED_L0:{
    metrics:[
      ['DIRECTIONAL_GRID_EXPORT_SOURCE_READING','MEASURED_REGISTER_DIRECTION_SOURCE_REPORTED_NOT_SIGNED','Source-labeled grid export / injection'],
      ['DIRECTIONAL_GRID_IMPORT_SOURCE_READING','METER_IMPORT_NOT_SITE_CONSUMPTION','Source-labeled grid import / withdrawal'],
      ['GROSS_PV_SOURCE_READING','PV_GENERATION_NOT_GRID_EXPORT','Source-labeled separate PV generation']
    ],
    absent:['INDEPENDENTLY_AUTHENTICATED_GRID_EXPORT','INDEPENDENT_SITE_CONSUMPTION']
  }
});
const absentLabels={
  INDEPENDENT_GRID_EXPORT:'Independently metered grid export',
  MEASURED_SITE_LOAD:'Independently measured site load',
  NET_SURPLUS:'Valid net-surplus / physical export inference',
  INDEPENDENTLY_AUTHENTICATED_GRID_EXPORT:'Custodian-authenticated grid export',
  INDEPENDENT_SITE_CONSUMPTION:'Independently metered site consumption'
};
const ensure=(condition,message)=>{if(!condition)throw Error('Policy Lab claim readiness: '+message);};
const acceptableHash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);

/**
 * Returns null for currently unsupported report families. Fails closed for
 * contradictory or incomplete *recognized* families rather than inventing
 * a favorable claim. Caller should retain normal research-only warnings.
 */
export function makeClaimReadinessMatrix(report) {
  const spec=SPECS[report?.source_type];
  if(!spec)return null;
  ensure(report.provenance_level==='L0','recognized source must remain L0');
  ensure(Array.isArray(report.policies)&&report.policies.length===3,
    'three exact research decisions required');
  ensure(new Set(report.policies.map(p=>p.policy)).size===3 &&
    report.policies.every(p=>POLICY_IDS.has(p.policy)&&p.result==='BLOCKED'&&
      Number(p.admitted_maximum_kwh)===0),'unexpected policy admission or identity');
  ensure(Array.isArray(report.support),'source measurements missing');
  ensure(acceptableHash(report.source_record?.original_file_sha256),
    'original CSV digest missing');
  ensure(acceptableHash(report.source_record?.evidence_hash),
    'evidence digest missing');
  ensure(typeof report.case_id==='string'&&report.case_id.length>0,'case ID missing');
  const frozen=report.source_record.frozen_extract_reference;
  if(frozen){
    const family=report.source_type==='AUSGRID_STYLE_GROSS_METER_CHANNELS_L0_UNVERIFIED'
      ? 'AUSGRID_GROSS' : report.source_type==='FLUVIUS_STYLE_DIRECTIONAL_GRID_SOURCE_REPORTED_L0'
      ? 'DIRECTIONAL_REGISTERS' : 'INVERTER_AC';
    const verified=verifyKnownResearchExtract({
      referenceId:frozen.reference_id,family,
      actualSha256:report.source_record.original_file_sha256});
    ensure(frozen.exact_extract_bytes_matched===true &&
      frozen.source_assurance==='L0'&&
      frozen.frozen_manifest===verified.frozen_manifest,
      'inconsistent frozen source-identity metadata');
  }
  const metrics=spec.metrics.map(([claim,kind,label])=>{
    const found=report.support.filter(s=>s?.kind===kind);
    ensure(found.length===1,'missing/duplicate source measurement '+kind);
    const measurement=found[0];
    ensure(measurement.unit==='kWh'&&Number.isFinite(measurement.value)&&
      measurement.value>=0,'invalid observed quantity for '+kind);
    return {
      claim,classification:'SUPPORTED_WITH_SOURCE_LIMITS',label,
      value_kwh:measurement.value,
      basis:'UNSIGNED_SOURCE_LABELED_OBSERVATION_OR_ESTIMATE',
      independently_authenticated:false
    };
  });
  return {
    schema:'policylab.claim_readiness_matrix.v1',
    case_id:report.case_id,source_type:report.source_type,
    original_file_sha256:report.source_record.original_file_sha256,
    evidence_hash:report.source_record.evidence_hash,
    provenance_level:'L0',
    frozen_research_extract_match:Boolean(frozen),
    observation_claims:metrics,
    unestablished_claims:spec.absent.map(claim=>({
      claim,classification:'NOT_ESTABLISHED',label:absentLabels[claim],value_kwh:null
    })),
    energy_rights:{
      claim:'CERTIFICATE_ISSUANCE_OR_REVENUE_ENTITLEMENT',
      classification:'BLOCKED_BY_ALL_THREE_RESEARCH_POLICIES',
      value_kwh:null,
      policies:report.policies.map(p=>({id:p.policy,result:p.result,
        decision_id:p.decision_id,
        blocking_rules:Array.isArray(p.blocking_rules)?[...p.blocking_rules]:[]}))
    },
    next_evidence:Array.isArray(report.next_evidence)?[...report.next_evidence]:[],
    limitations:[
      'Matching source-labeled numeric columns does not authenticate physical meters or the true channel semantics.',
      'A frozen research-extract SHA match is not an original utility signature, source authorization or permission to redistribute private readings.',
      'This structured summary contains no interval rows and cannot independently replay the original calculations alone.',
      'No accredited certificate, property rights, revenue or actual settlement is established.'
    ],
    summary_only:true,independent_replay_possible_from_this_object:false
  };
}
