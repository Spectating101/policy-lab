import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const dir='docs/product/spk_reference_v3/';
const sha=x=>createHash('sha256').update(x).digest('hex');
const protocol=await readFile(dir+'ADVERSARIAL_RECHECK_PROTOCOL.json');
const r=JSON.parse(await readFile('dist/research/plrs-v3/RECHECK_RESULTS.json'));
const check=(p,msg)=>{if(!p)throw Error('PLRS3 recheck: '+msg)};
check(r.schema==='policylab.plrs3_adversarial_recheck_result.v1','unrecognized results');
check(r.protocol_sha256===sha(protocol),'frozen protocol hash mismatch');
check(r.case_count===6 && r.regressions_prevented===3 &&
 r.expected_legitimate_flows_allowed===1 && r.intentional_remaining_risks===2,
 'missing replay/negative cases');
const b=Object.fromEntries(r.observed.map(x=>[x.id,x]));
check(Object.keys(b).length===6,'duplicate case');
for(const k of ['SAME_CANONICAL_EVIDENCE_DIFFERENT_CLAIM',
 'SAME_SOURCE_INTERVAL_DIFFERENT_EVIDENCE','SHIFTED_OVERLAPPING_INTERVAL']){
 check(b[k]?.blocked===true&&!b[k].openRisk,'double issuance permitted: '+k);
}
check(!b.ADJACENT_NONOVERLAPPING_INTERVAL?.blocked &&
 !b.ADJACENT_NONOVERLAPPING_INTERVAL?.openRisk,'adjacent legitimate windows rejected');
for(const k of ['FRAUDULENT_ALTERNATE_METER_IDENTITY',
 'PHYSICALLY_IMPLAUSIBLE_ENERGY_DENSITY']){
 check(b[k]?.openRisk===true&&!b[k].blocked,'hidden source-truth failure: '+k);
}
check(r.production_no_go && r.baseline_double_issuance_locally_reproduced_before_fix &&
 !r.raw_physical_source_verified && !r.physical_energy_issuance_approved &&
 !r.old_spk_deployment_changed,'unsafe assurances');
await writeFile(dir+'ADVERSARIAL_RECHECK_RESULTS.json',JSON.stringify(r,null,2)+'\n');
console.log(JSON.stringify({three_double_issue_paths_blocked:true,
 adjacent_valid_intervals_permitted:true,two_critical_source_truth_risks_open:true,
 production_no_go:true,protocol_sha256:sha(protocol)},null,2));