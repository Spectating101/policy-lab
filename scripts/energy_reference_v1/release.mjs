/** Fully local, reproducible synthetic DC energy source reference build. */
import {mkdtemp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateFrozenReference} from './validate.mjs';
import {assessOffGridReferenceForPolicy} from './policy_bridge.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const docs=path.join(root,'docs/product/energy_reference_v1');
const scratch=path.join(root,'dist/research/energy-reference-v1');
const sha=x=>createHash('sha256').update(x).digest('hex');
const check=(x,msg)=>{if(!x)throw Error('PLRS4 release: '+msg)};
const protocolBytes=await readFile(path.join(docs,'FROZEN_PROTOCOL.json'));
const protocol=JSON.parse(protocolBytes);
check(protocol.schema==='policylab.reference_station_dc_plant.v1.frozen','wrong reference protocol');
await mkdir(scratch,{recursive:true,mode:0o700});
const work=await mkdtemp(path.join(scratch,'run-'));
const oracleDir=path.join(work,'py');
const jsDir=path.join(work,'js');
const py='scripts/energy_reference_v1/generate_oracle.py';
const js='scripts/energy_reference_v1/validate.mjs';
const bridge='scripts/energy_reference_v1/policy_bridge.mjs';
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,encoding:'utf8',timeout:90000,stdio:['ignore','pipe','pipe']});
try{
 run('python3',[py,'--out',oracleDir]);
 run(process.execPath,[js,'--csv',path.join(oracleDir,'synthetic_offgrid_dc_readings.csv'),
  '--oracle',path.join(oracleDir,'PYTHON_ORACLE.json'),'--out',jsDir]);
}catch(e){throw Error('independent oracle or verifier failed: '+(e.stderr??e.message));}
const csv=await readFile(path.join(oracleDir,'synthetic_offgrid_dc_readings.csv'),'utf8');
const oracleText=await readFile(path.join(oracleDir,'PYTHON_ORACLE.json'),'utf8');
const validator=validateFrozenReference(csv,oracleText,protocolBytes.toString('utf8'));
const policy=await assessOffGridReferenceForPolicy({csv,protocol});
check(policy.provenance==='L0'&&policy.policy_decisions.length===3&&
 policy.policy_decisions.every(x=>x.decision==='BLOCKED'&&x.eligible_quantity===0)&&
 !policy.spk_mint_allowed,'Policy Lab promoted off-grid synthetic energy');
check(validator.totals.pv_wh===107.5&&validator.totals.load_wh===90&&
 validator.totals.grid_export_wh===0&&validator.battery_soc_final_wh>80&&
 validator.whole_system_residual_wh===0,'reference amounts disagree with frozen expected values');
check(validator.release_gate.actual_spk_issuance_allowed===false,'real issuance incorrectly enabled');
const output={schema:'policylab.plrs4_energy_reference_release.v1',
 protocol_sha256:sha(protocolBytes),frozen_protocol_commit:'284c999f413236fa15beb07066f3be8463304aaa',
 source_profile_sha256:sha(csv),
 implementation:{python_decimal_oracle_sha256:sha(await readFile(path.join(root,py))),
  independent_js_validator_sha256:sha(await readFile(path.join(root,js))),
  actual_policy_bridge_sha256:sha(await readFile(path.join(root,bridge)))},
 source_class:'ENTIRELY_SYNTHETIC_ISOLATED_DC_BUS',
 independent_paths:'Python Decimal and JS number implementation, manually frozen expected answer key',
 independent_physical_meters_count:0,
 intervals:validator.rows,solar_generation_wh:validator.totals.pv_wh,
 dc_load_wh:validator.totals.load_wh,
 curtailed_wh:validator.totals.spill_wh,
 battery_bus_charge_wh:validator.totals.charge_bus_wh,
 battery_bus_discharge_wh:validator.totals.discharge_bus_wh,
 battery_final_soc_wh:validator.battery_soc_final_wh,
 battery_internal_loss_wh:validator.battery_internal_loss_wh,
 secondary_simulated_observer:{solar_wh:validator.totals.secondary_pv_wh,
  load_wh:validator.totals.secondary_load_wh,
  terminal_soc_wh:Number(protocol.measurement.terminal_soc_observer_wh)},
 bus_energy_residual_wh:validator.bus_energy_residual_wh,
 whole_system_residual_wh:validator.whole_system_residual_wh,
 measured_grid_export_wh:null, // No grid meter exists; do not conflate ZERO of a constraint with a measurement.
 eligible_export_wh:0,
 evidence_level:'L0',policy_lab_decisions:policy.policy_decisions,
 source_sha256_in_evidence_envelope:policy.input_sha256,
 flags:{physically_built:false,instrument_calibrated:false,
  two_independent_physical_observers:false,
  source_operator_authorized:false,actually_grid_connected:false,
  physical_meter_identity_verified:false,certified_energy_or_rec:false,
  actual_spk_issuance_allowed:false,
  hardware_design_approved:false},
 decision:'SOFTWARE_REFERENCE_PASS_PHYSICAL_AND_COMMERCIAL_NO_GO',
 notes:['No installed instrument or physically measured source.',
  'A second synthetic readout is not independent physical sensing.',
  'No grid connection: battery discharge / PV excess cannot be recorded as grid export.',
  'Python and JS use separate implementations but the same frozen artificial profile.',
  'Reference is not a physical gold standard, licensed utility proof, or issuer.']
};
await writeFile(path.join(docs,'RESULTS.json'),JSON.stringify(output,null,2)+'\n');
console.log(JSON.stringify({protocol_sha256:output.protocol_sha256,
 source_profile_sha256:output.source_profile_sha256,
 verified_wh:{pv:output.solar_generation_wh,load:output.dc_load_wh,
  losses:output.battery_internal_loss_wh,export:output.eligible_export_wh},
 policies:output.policy_lab_decisions.map(x=>x.decision),decision:output.decision},null,2));
