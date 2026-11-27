/** E10: deterministic synthetic adversarial CSV benchmark, not a real-meter validation study.
 * Every case is generated locally; no downloaded source data, credentials or human input.
 */
const iso=h=>`2025-06-01T${String(h).padStart(2,'0')}:00:00Z`;
const header='window_start,window_end,generation_kwh,site_load_kwh,meter_id,quality_score';
const row=(start,end,gen,load,meter='M-1',quality='0.9')=>[start,end,gen,load,meter,quality].join(',');
const rows=[
 row(iso(0),iso(1),3,1.5),
 row(iso(1),iso(2),4,2),
 row(iso(2),iso(3),2,1),
];
const csv=(h,lines)=>h+'\n'+lines.join('\n')+'\n';
const standard=()=>csv(header,rows);
export const e10Cases=[
 {id:'01_valid_fixture',type:'legitimate',expected:'accept_l0',csv:standard()},
 {id:'02_valid_unsorted_nonoverlap',type:'legitimate',expected:'accept_l0',csv:csv(header,[rows[2],rows[0],rows[1]])},
 {id:'03_valid_offset_qualified',type:'legitimate',expected:'accept_l0',csv:standard().replaceAll('2025-06-01T','2025-06-01T').replace(/(\d\d):00:00Z/g,(m,h)=>String(Number(h)+8).padStart(2,'0')+':00:00+08:00')},
 {id:'04_valid_unidentified_l0',type:'legitimate',expected:'accept_l0',csv:csv(header,rows.map(line=>line.replace('M-1,0.9',',0.9')))},
 {id:'05_valid_export_only',type:'legitimate',expected:'accept_l0',
  csv:csv('window_start,window_end,export_kwh,meter_id',[
   [iso(0),iso(1),1,'M-1'].join(','),[iso(1),iso(2),2,'M-1'].join(',')
  ])},
 {id:'06_valid_generation_zero',type:'legitimate',expected:'accept_l0',
  csv:csv(header,[row(iso(0),iso(1),0,1),row(iso(1),iso(2),0,1)])},
 {id:'07_valid_optional_quality_blank',type:'legitimate',expected:'accept_l0',
  csv:csv(header,rows.map((r,i)=>i===0?r.replace(',0.9',','):r))},
 {id:'08_forged_signature_never_promoted',type:'metadata_spoof',expected:'accept_l0',
  csv:csv(header+',signature,source_assurance',rows.map(s=>s+',signed,L4'))},
 {id:'09_forged_source_identity_never_promoted',type:'metadata_spoof',expected:'accept_l0',
  csv:csv(header+',evidence_hash,operator_signed',rows.map(s=>s+','+'f'.repeat(64)+',true'))},
 {id:'10_valid_boundary_near_capacity',type:'legitimate',expected:'accept_l0',
  csv:csv(header,[row(iso(0),iso(1),5.4,0),row(iso(1),iso(2),5,0)])},
 {id:'11_impossible_one_hour_generation',type:'physical_plausibility',expected:'reject',
  csv:csv(header,[row(iso(0),iso(1),200,1),rows[1]])},
 {id:'12_impossible_hourly_export',type:'physical_plausibility',expected:'reject',
  csv:csv('window_start,window_end,export_kwh,meter_id',[[iso(0),iso(1),100,'M-1'].join(','),[iso(1),iso(2),1,'M-1'].join(',')])},
 {id:'13_export_exceeds_generation',type:'contradictory_energy',expected:'reject',
  csv:csv('window_start,window_end,generation_kwh,site_load_kwh,export_kwh,meter_id',[
   [iso(0),iso(1),3,1,4,'M-1'].join(','),[iso(1),iso(2),3,1,2,'M-1'].join(',')
  ])},
 {id:'14_mixed_meter_channels',type:'identity_ambiguity',expected:'reject',
  csv:csv(header,[rows[0],rows[1].replace('M-1','M-2')])},
 {id:'15_mixed_identified_and_blank_meter',type:'identity_ambiguity',expected:'reject',
  csv:csv(header,[rows[0],rows[1].replace('M-1,0.9',',0.9')])},
 {id:'16_mixed_sites_same_meter',type:'identity_ambiguity',expected:'reject',
  csv:csv(header+',site_id',[rows[0]+',A',rows[1]+',B'])},
 {id:'17_alias_collision_generation',type:'schema_ambiguity',expected:'reject',
  csv:csv(header+',generation',[rows[0]+',300',rows[1]+',300'])},
 {id:'18_alias_collision_time',type:'schema_ambiguity',expected:'reject',
  csv:csv(header+',timestamp',[rows[0]+','+iso(0),rows[1]+','+iso(1)])},
 {id:'19_duplicate_normalized_header',type:'schema_ambiguity',expected:'reject',
  csv:csv(header+',generation-kwh',[rows[0]+',300',rows[1]+',300'])},
 {id:'20_blank_generation',type:'missing_energy',expected:'reject',
  csv:csv(header,[rows[0].replace(',3,1.5,',',,1.5,'),rows[1]])},
 {id:'21_blank_site_load',type:'missing_energy',expected:'reject',
  csv:csv(header,[rows[0],rows[1].replace(',4,2,',',4,,')])},
 {id:'22_blank_export',type:'missing_energy',expected:'reject',
  csv:csv('window_start,window_end,export_kwh,meter_id',[[iso(0),iso(1),'','M-1'].join(','),[iso(1),iso(2),1,'M-1'].join(',')])},
 {id:'23_export_plus_curtail_over_capacity',type:'physical_plausibility',expected:'reject',
  csv:csv('window_start,window_end,export_kwh,curtailed_kwh,meter_id',[[iso(0),iso(1),4,8,'M-1'].join(','),[iso(1),iso(2),2,1,'M-1'].join(',')])},
 {id:'24_generation_plus_curtail_over_capacity',type:'physical_plausibility',expected:'reject',
  csv:csv(header+',curtailed_kwh',[rows[0]+',6',rows[1]+',1'])},
 {id:'25_duplicate_intervals',type:'temporal_integrity',expected:'reject',
  csv:csv(header,[rows[0],rows[0]])},
 {id:'26_overlapping_intervals',type:'temporal_integrity',expected:'reject',
  csv:csv(header,[rows[0],row('2025-06-01T00:30:00Z',iso(2),4,2)])},
 {id:'27_timestamps_missing_utc_offset',type:'temporal_integrity',expected:'reject',
  csv:standard().replaceAll('Z','')},
 {id:'28_invalid_quality_score',type:'value_integrity',expected:'reject',
  csv:csv(header,[rows[0].replace('0.9','1.8'),rows[1]])},
 {id:'29_negative_generation',type:'value_integrity',expected:'reject',
  csv:csv(header,[rows[0].replace(',3,1.5,',',-3,1.5,'),rows[1]])},
 {id:'30_non_numeric_energy',type:'value_integrity',expected:'reject',
  csv:csv(header,[rows[0],rows[1].replace(',4,2,',',xyz,2,')])},
 {id:'31_zero_interval_duration',type:'temporal_integrity',expected:'reject',
  csv:csv(header,[row(iso(0),iso(0),2,1),rows[1]])},
 {id:'32_fake_doublecount_via_meter_alias',type:'schema_ambiguity',expected:'reject',
  csv:csv(header+',meter',[rows[0]+',M-2',rows[1]+',M-2'])},
 {id:'33_wrong_declared_capacity',type:'physical_plausibility',expected:'reject',capacityKw:0,csv:standard()},
 {id:'34_deliberately_forced_over_cap',type:'physical_plausibility',expected:'reject',capacityKw:1,csv:standard()},
];
