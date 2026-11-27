/** Deterministic PLRS-5 instrumentation *readiness* report only, no hardware. */
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {makeSyntheticCapture,auditSyntheticInstrumentPaths} from './instrument_gate.mjs';
const root=process.cwd(),dir=path.join(root,'docs/product/energy_reference_v2');
const sh=x=>createHash('sha256').update(x).digest('hex');
const protocolBytes=await readFile(path.join(dir,'FROZEN_PROTOCOL.json'));
const p=JSON.parse(protocolBytes);
const sourceRaw=await readFile(path.join(root,'docs/product/energy_reference_v1/FROZEN_PROTOCOL.json'),'utf8');
const source=JSON.parse(sourceRaw);
const candidates=JSON.parse(await readFile(path.join(dir,'CANDIDATE_MATRIX.json'),'utf8'));
if(p.stage!=='FROZEN_BEFORE_CHECKER_IMPLEMENTATION' ||
 candidates.status!=='CANDIDATES_NOT_PROCURED' ||
 candidates.instruments.some(x=>!x.manufacturer))
 throw Error('PLRS5 reference protocol/catalog was not frozen or verified');
const capture=makeSyntheticCapture(p,source,sourceRaw);
const validation=auditSyntheticInstrumentPaths({capture,protocol:p,plrs4Protocol:source,sourceRaw});
if(validation.physical_ready||validation.spk_real_issuance_allowed ||
 validation.candidate_sensor_10a_current_range_headroom<1.5)
 throw Error('PLRS5 physical/claim gate violated');
const readingsPath=path.join(root,'dist/research/energy-reference-v2/');
await mkdir(readingsPath,{recursive:true,mode:0o700});
await writeFile(path.join(readingsPath,'SIMULATED_CAPTURE.json'),JSON.stringify(capture,null,2)+'\n',{mode:0o600});
const results={
 schema:'policylab.plrs5_meter_readiness_result.v1',prototype:'PLRS-5',
 protocol_sha256:sh(protocolBytes),protocol_frozen_commit:'a7f6c69e97845da4224560a08c3467559b8fb255',
 source_profile_sha256:sh(sourceRaw),
 candidate_matrix_sha256:sh(await readFile(path.join(dir,'CANDIDATE_MATRIX.json'))),
 instrument_gate_source_sha256:sh(await readFile('scripts/energy_reference_v2/instrument_gate.mjs')),
 measurement_capture_kind:capture.capture_kind,
 validated_channels:Object.keys(capture.channels).sort(),
 validation,
 catalog:{supplier_snapshot_date:candidates.researched_on,
  candidates:candidates.instruments.map(({id,model,role,buying_decision})=>({id,model,role,buying_decision})),
  equipment_purchased:false,lab_access_verified:false,availability_not_guaranteed:true},
 blockers:['No independently calibrated physical instruments at the user site',
  'No independent raw capture or verified custodian signature',
  'No safety-reviewed electrical topology or isolated bench actually assembled',
  'No demonstrated simultaneous independent PV/load measurement and UTC logger synchronization',
  'Vendor chip-level accuracy does not establish installed instrumentation uncertainty',
  'No utility grid export measurement, certified energy or legal claims',
  'No confirmed external demand or pricing for the integrated device'],
 decision:'SIMULATED_INSTRUMENT_GATE_PASS_HARDWARE_BUILD_AND_SP_K_REAL_ISSUANCE_NO_GO'
};
await writeFile(path.join(dir,'RESULTS.json'),JSON.stringify(results,null,2)+'\n');
console.log(JSON.stringify({protocol_sha256:results.protocol_sha256,
 rated_current_a:validation.proposed_24v_120w_nominal_current_a,
 current_range_headroom:validation.candidate_sensor_10a_current_range_headroom,
 instrument_capture:results.measurement_capture_kind,
 physical_ready:validation.physical_ready,decision:results.decision},null,2));
