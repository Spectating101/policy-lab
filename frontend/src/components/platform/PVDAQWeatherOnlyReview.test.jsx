import React from 'react';
import {describe,it,expect} from 'vitest';
import {render,screen,fireEvent} from '@testing-library/react';
import PVDAQWeatherOnlyReview from './PVDAQWeatherOnlyReview';
import study from '../../../../docs/research/data/external_engines/e6f_pvdaq_weather_policy_assessment.json';
describe('externally reconstructed ERA5 weather-only PVDAQ holdout',()=>{
 it('shows unfavorable precommitted September as a failed weather-only benchmark',()=>{
  render(<PVDAQWeatherOnlyReview/>);
  expect(screen.getByText(/New-season weather-only holdout/)).toBeInTheDocument();
  expect(screen.getByText(/Historical ERA5 is an ex-post reanalysis/i)).toBeInTheDocument();
  expect(screen.getAllByText(/15.79%/).length).toBeGreaterThan(0);
  expect(screen.getByText(/Research screen: FAIL/)).toBeInTheDocument();
  expect(screen.getByText(/10,080 \/ 10,080/)).toBeInTheDocument();
  expect(study.classification).toContain('FAILED_DIFFERENT_SEASON');
 });
 it('compares June successfully while keeping the fixed September failure classification',()=>{
  render(<PVDAQWeatherOnlyReview/>);
  const p=screen.getByRole('combobox',{name:/Evaluation period/i});
  fireEvent.change(p,{target:{value:'june_seen_2020'}});
  expect(screen.getAllByText(/7.38%/).length).toBeGreaterThan(0);
  expect(screen.getByText('Research screen: PASS')).toBeInTheDocument();
  expect(study.comparison.september_unseen_2020.fixed_loss_reference.research_screen.passes).toBe(false);
 });
 it('favorable shifted timing sensitivity cannot overwrite original failure or claim creation',()=>{
  render(<PVDAQWeatherOnlyReview/>);
  const model=screen.getByRole('combobox',{name:/Frozen physical variant/i});
  fireEvent.change(model,{target:{value:'weather_time_shift_diagnostic_minus_one_hour'}});
  expect(screen.getByText(/Diagnostic alternative only/i)).toBeInTheDocument();
  expect(screen.getByText(/12.47%/)).toBeInTheDocument();
  expect(screen.getByText(/0 kWh/)).toBeInTheDocument();
  fireEvent.change(screen.getByRole('combobox',{name:/Canonical research-evidence policy/i}),
   {target:{value:'ENERGY-CASE-STRICT-006'}});
  expect(screen.getByText('EXTERNAL_CORROBORATION')).toBeInTheDocument();
 });
});
