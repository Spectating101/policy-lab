import React from 'react';
import {describe,it,expect} from 'vitest';
import {render,screen,fireEvent} from '@testing-library/react';
import RealPVValidationReview from './RealPVValidationReview';
import data from '../../../../docs/research/data/external_engines/e6d_policy_validation.json';
describe('source-backed solar inverter validation reports genuine bad model fit',()=>{
 it('shows source-measured vs PVWatts error and never claims certification',()=>{
  render(<RealPVValidationReview/>);
  expect(screen.getByText(/Actual inverter records versus PVWatts/)).toBeInTheDocument();
  expect(screen.getByText('Validation outcome: model fit failed.')).toBeInTheDocument();
  expect(screen.getByText(/10,405.43 kWh/)).toBeInTheDocument();
  expect(screen.getByText(/7,287.66 kWh/)).toBeInTheDocument();
  expect(screen.getByText(/-29.96%/)).toBeInTheDocument();
  expect(screen.getByText(/not a live operator feed/i)).toBeInTheDocument();
  expect(data.comparison_metrics.every(c=>c.passes_research_thresholds===false)).toBe(true);
 });
 it('can independently inspect second plant, September and second predeclared tilt without fitting',()=>{
  render(<RealPVValidationReview/>);
  fireEvent.change(screen.getByRole('combobox',{name:/Published system/i}),{target:{value:'b'}});
  fireEvent.change(screen.getByRole('combobox',{name:/Complete measured month/i}),{target:{value:'2025-09'}});
  fireEvent.change(screen.getByRole('combobox',{name:/Predeclared fixed array/i}),
    {target:{value:'generic_fixed_30deg_south'}});
  expect(screen.getByText(/-26.86%/)).toBeInTheDocument();
  expect(screen.getByText(/7,108.21 kWh/)).toBeInTheDocument();
  expect(screen.getByText(/^0 kWh$/)).toBeInTheDocument();
 });
 it('changing real source assurance policies never promotes unsigned inverter readings to eligible surplus',()=>{
  render(<RealPVValidationReview/>);
  const policy=screen.getByRole('combobox',{name:/Source-assurance policy/i});
  expect(screen.getByText('SIGNED_EVIDENCE')).toBeInTheDocument();
  fireEvent.change(policy,{target:{value:'ENERGY-CASE-STRICT-006'}});
  expect(screen.getByText('EXTERNAL_CORROBORATION')).toBeInTheDocument();
  fireEvent.change(policy,{target:{value:'LAB-CASE-OPEN-004'}});
  expect(screen.getByText('POSITIVE_SURPLUS')).toBeInTheDocument();
  expect(screen.queryByText('EXTERNAL_CORROBORATION')).not.toBeInTheDocument();
  expect(screen.getByText(/^0 kWh$/)).toBeInTheDocument();
 });
});
