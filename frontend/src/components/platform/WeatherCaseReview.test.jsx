import React from 'react';
import {describe,it,expect} from 'vitest';
import {render,screen,fireEvent} from '@testing-library/react';
import WeatherCaseReview,{localHypotheticalOfftake} from './WeatherCaseReview';
import report from '../../../../docs/research/data/external_engines/e6c_weather_policy_decisions.json';

describe('2025 ERA5 reanalysis modeled case (not a measured project)',()=>{
 it('displays real year reanalysis model and observed spot assumptions with transparent labels',()=>{
  render(<WeatherCaseReview/>);
  expect(screen.getByText(/Modeled 1 MW German solar generation/i)).toBeInTheDocument();
  expect(screen.getByText(/ERA5 weather reanalysis/i)).toBeInTheDocument();
  expect(screen.getByText(/€47.07\/MWh/)).toBeInTheDocument();
  expect(screen.getByText(/€101.95\/MWh/)).toBeInTheDocument();
  expect(screen.getByText(/1.089 GWh/)).toBeInTheDocument();
  expect(screen.getByText(/Not a market quote or verified profit/i)).toBeInTheDocument();
 });
 it('local hypothetical PPA scenarios update EUR arithmetic, not frozen decision/receipt',()=>{
  const price55=localHypotheticalOfftake(55);
  expect(price55.gross_eur).toBeCloseTo(report.inspection.solar.pv_energy_kwh*55/1000,5);
  expect(price55.modeled_gross_less_fcr_eur).toBeCloseTo(price55.gross_eur-111000,5);
  expect(price55.claim_status).toContain('UNVERIFIED');
  expect(()=>localHypotheticalOfftake(-50)).toThrow();
  expect(()=>localHypotheticalOfftake(251)).toThrow();
  render(<WeatherCaseReview/>);
  const value=screen.getByRole('spinbutton',{name:/Illustrative fixed offtake/i});
  expect(value).toHaveValue(55);
  fireEvent.change(value,{target:{value:'75'}});
  expect(screen.getByText(/€81,656/)).toBeInTheDocument();
  expect(screen.getByText(/€-29,344/)).toBeInTheDocument();
  expect(screen.getByText(/0 kWh/)).toBeInTheDocument();
  fireEvent.change(value,{target:{value:'500'}});
  expect(screen.getByRole('alert')).toHaveTextContent(/between 0 and 250/i);
 });
 it('all three canonical policies remain blocked when review policy is changed',()=>{
  render(<WeatherCaseReview/>);
  const policy=screen.getByRole('combobox',{name:/Policy for the archived reanalysis example/i});
  expect(screen.getByText(/SIGNED_EVIDENCE/)).toBeInTheDocument();
  fireEvent.change(policy,{target:{value:'ENERGY-CASE-STRICT-006'}});
  expect(screen.getByText(/EXTERNAL_CORROBORATION/)).toBeInTheDocument();
  expect(screen.getByText(/0 kWh/)).toBeInTheDocument();
  fireEvent.change(policy,{target:{value:'LAB-CASE-OPEN-004'}});
  expect(screen.getByText(/POSITIVE_SURPLUS/)).toBeInTheDocument();
  expect(screen.queryByText(/EXTERNAL_CORROBORATION/)).not.toBeInTheDocument();
 });
});
