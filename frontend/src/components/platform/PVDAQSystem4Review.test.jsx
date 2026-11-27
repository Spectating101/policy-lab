import React from 'react';
import {describe,it,expect} from 'vitest';
import {render,screen,fireEvent} from '@testing-library/react';
import PVDAQSystem4Review from './PVDAQSystem4Review';
import evidence from '../../../../docs/research/data/external_engines/e6e_pvdaq_system4_policy_assessment.json';

describe('NLR PVDAQ system 4 holdout in the actual Verification Hub',()=>{
 it('shows heldout partial-coverage measured sensor results with conditional model-only pass',()=>{
  render(<PVDAQSystem4Review/>);
  expect(screen.getByText(/PVDAQ System 4 — original observations/)).toBeInTheDocument();
  expect(screen.getByText(/not forecast weather/i)).toBeInTheDocument();
  expect(screen.getByText(/35.381 kWh/)).toBeInTheDocument();
  expect(screen.getByText(/36.246 kWh/)).toBeInTheDocument();
  expect(screen.getByText('2.44%')).toBeInTheDocument();
  expect(screen.getByText('21.04 W')).toBeInTheDocument();
  expect(screen.getByText(/9,653 \/ 10,080/)).toBeInTheDocument();
  expect(screen.getByText(/CONDITIONAL PASS/)).toBeInTheDocument();
  expect(evidence.authorized_issuance).toBe(false);
 });
 it('zero-loss heldout case visibly fails while 2019 period is kept separate',()=>{
  render(<PVDAQSystem4Review/>);
  fireEvent.change(screen.getByRole('combobox',{name:/Predefined loss assumption/i}),
    {target:{value:'pvwatts_zero_loss_optimistic'}});
  expect(screen.getByText('19.25%')).toBeInTheDocument();
  expect(evidence.quality.holdout_2020.fixed_models.pvwatts_zero_loss_optimistic.passes_illustrative_research_screen).toBe(false);
  fireEvent.change(screen.getByRole('combobox',{name:/Frozen evaluation period/i}),
    {target:{value:'development_2019'}});
  expect(screen.getByText('20.40%')).toBeInTheDocument();
  expect(screen.getByText(/10,040 \/ 10,080/)).toBeInTheDocument();
 });
 it('selecting actual Policy Lab strict policy cannot issue model measurements',()=>{
  render(<PVDAQSystem4Review/>);
  fireEvent.change(screen.getByRole('combobox',{name:/Review source assurance policy/i}),
    {target:{value:'ENERGY-CASE-STRICT-006'}});
  expect(screen.getByText('EXTERNAL_CORROBORATION')).toBeInTheDocument();
  expect(screen.getByText('BLOCKED')).toBeInTheDocument();
  expect(screen.getByText('0 kWh')).toBeInTheDocument();
 });
});
