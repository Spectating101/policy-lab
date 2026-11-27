import React from 'react';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {describe,it,expect} from 'vitest';
import ClaimReadinessPanel from './ClaimReadinessPanel';
import {normalizeGenericCsv} from '../../../../packages/constraint-core/src/index.js';

// Fictional: four hours, 10 kWh generated and 6 exported each hour (24 exported, 16 self-used).
const rows=['window_start,window_end,generation_kwh,export_kwh,meter_id,site_id'];
for(let h=8;h<12;h++)rows.push(`2026-03-01T${String(h).padStart(2,'0')}:00:00Z,2026-03-01T${String(h+1).padStart(2,'0')}:00:00Z,10,6,M1,S1`);
const intervals=normalizeGenericCsv(rows.join('\n')+'\n',{timestamp:'window_start',window_end:'window_end',
 generation_kwh:'generation_kwh',export_kwh:'export_kwh',meter_id:'meter_id',site_id:'site_id'}).intervals;

const fill=(label,value)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});

describe('Claim readiness panel',()=>{
 it('reports missing evidence when the visitor is not sure about other claims and gives no bill',async()=>{
  render(<ClaimReadinessPanel intervals={intervals} capacityKw={15}/>);
  expect(screen.getByRole('button',{name:/Check claim readiness/i})).toBeDisabled();
  fill(/How much \(kWh\)/i,'16');
  fireEvent.click(screen.getByRole('button',{name:/Check claim readiness/i}));
  await waitFor(()=>expect(screen.getByRole('heading',{name:/Result: Missing evidence/i})).toBeInTheDocument());
  expect(screen.getByRole('heading',{name:/What to collect next/i})).toBeInTheDocument();
  expect(screen.getByText(/Not already claimed somewhere else: Missing evidence/i)).toBeInTheDocument();
 });

 it('passes a complete self-use claim and offers the report downloads',async()=>{
  render(<ClaimReadinessPanel intervals={intervals} capacityKw={15}/>);
  fill(/How much \(kWh\)/i,'16');
  fill(/Installation date/i,'2025-06-01');
  fill(/Grid connection date/i,'2025-06-15');
  fill(/Permit, registration/i,'TPC-0001');
  fill(/Document that states the capacity/i,'inverter datasheet');
  fill(/claimed anywhere else/i,'some');
  fill(/What is the other claim/i,'surplus sale to Taipower');
  fill(/Which energy does it cover/i,'export');
  fill(/Its size \(kWh\)/i,'24');
  fill(/Bill: energy exported/i,'24.5');
  fill(/Bill: energy imported/i,'3');
  // Stack review H4: a bill states export only, so on its own it cannot support a self-use claim.
  fireEvent.click(screen.getByRole('button',{name:/Check claim readiness/i}));
  await waitFor(()=>expect(screen.getByRole('heading',{name:/Result: Missing evidence/i})).toBeInTheDocument());
  expect(screen.getByText(/Matches an independent record[^:]*: Missing evidence/i)).toBeInTheDocument();
  fill(/Separate generation meter/i,'40.5');
  fireEvent.click(screen.getByRole('button',{name:/Check claim readiness/i}));
  await waitFor(()=>expect(screen.getByRole('heading',{name:/Result: Pass/i})).toBeInTheDocument());
  expect(screen.getByRole('button',{name:/Download readiness report/i})).toBeInTheDocument();
  expect(screen.getByRole('button',{name:/Download readiness JSON/i})).toBeInTheDocument();
 });

 it('blocks a claim on exported energy that is already sold',async()=>{
  render(<ClaimReadinessPanel intervals={intervals} capacityKw={15}/>);
  fill(/What are you claiming/i,'export');
  fill(/How much \(kWh\)/i,'24');
  fill(/claimed anywhere else/i,'some');
  fill(/Which energy does it cover/i,'export');
  fill(/Its size \(kWh\)/i,'24');
  fireEvent.click(screen.getByRole('button',{name:/Check claim readiness/i}));
  await waitFor(()=>expect(screen.getByRole('heading',{name:/Result: Blocked/i})).toBeInTheDocument());
  expect(screen.getByText(/Not already claimed somewhere else: Blocked/i)).toBeInTheDocument();
 });

 it('invalidates a prior pass and downloads when the claim or its evidence changes',async()=>{
  const {rerender}=render(<ClaimReadinessPanel intervals={intervals} capacityKw={15}/>);
  fill(/What are you claiming/i,'generation'); fill(/How much \(kWh\)/i,'20');
  fill(/Installation date/i,'2025-06-01'); fill(/Grid connection date/i,'2025-06-15');
  fill(/Permit, registration/i,'SYNTHETIC'); fill(/Document that states the capacity/i,'SYNTHETIC');
  fill(/claimed anywhere else/i,'none'); fill(/Separate generation meter/i,'40');
  fireEvent.click(screen.getByRole('button',{name:/Check claim readiness/i}));
  await screen.findByRole('heading',{name:/Result: Pass/i});
  fill(/How much \(kWh\)/i,'999');
  expect(screen.queryByRole('heading',{name:/Result: Pass/i})).not.toBeInTheDocument();
  expect(screen.queryByRole('button',{name:/Download readiness JSON/i})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:/Check claim readiness/i}));
  await screen.findByRole('heading',{name:/Result: Blocked/i});
  rerender(<ClaimReadinessPanel intervals={intervals} capacityKw={20}/>);
  expect(screen.queryByRole('heading',{name:/Result: Blocked/i})).not.toBeInTheDocument();
 });
});
