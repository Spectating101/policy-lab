import React from 'react';
import {describe,it,expect} from 'vitest';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import E7ExternalReview from './E7ExternalReview';

const run=async()=>{
 fireEvent.click(screen.getByRole('button',{name:/Check this evidence|Assess evidence against actual policies/i}));
 await waitFor(()=>expect(screen.getByLabelText('Assessment outcome')).toBeInTheDocument(),{timeout:8000});
};
describe('E7 full external evidence assessment workflow',()=>{
 it('replays a frozen failed new-season PVDAQ study and shows original model error, missing evidence and real blockers',async()=>{
  render(<E7ExternalReview/>);
  expect(screen.getByLabelText('E7 end-to-end external evidence assessment')).toBeInTheDocument();
  await run();
  expect(screen.getAllByText(/PVDAQ 2020 weather-only season holdout/i).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/15.791|15.79/).length).toBeGreaterThan(0);
  expect(screen.getByText(/FAILED EXTERNAL WEATHER SEASON HOLDOUT/)).toBeInTheDocument();
  expect(screen.getByText('POSITIVE_SURPLUS')).toBeInTheDocument();
  expect(screen.getByText('SIGNED_EVIDENCE')).toBeInTheDocument();
  expect(screen.getByText(/Independent policy replay/i)).toBeInTheDocument();
  fireEvent.change(screen.getByRole('combobox',{name:'Inspect a canonical policy'}),
   {target:{value:'ENERGY-CASE-STRICT-006'}});
  expect(screen.getByText('EXTERNAL_CORROBORATION')).toBeInTheDocument();
  expect(screen.getAllByText(/BLOCKED/).length).toBeGreaterThan(0);
 });
 it('shows a conditionally passing site-sensor model while refusing external financial and energy issuance proof',async()=>{
  render(<E7ExternalReview/>);
  fireEvent.change(screen.getByRole('combobox',{name:'Choose your source'}),
   {target:{value:'e6e'}});
  await run();
  expect(screen.getAllByText(/PVDAQ 2020 sensor-conditioned conversion/).length).toBeGreaterThan(0);
  expect(screen.getByText(/CONDITIONAL SENSOR ASSISTED MODEL FIT/)).toBeInTheDocument();
  expect(screen.getByText('2.445 %')).toBeInTheDocument();
  expect(screen.getByText('BLOCKED')).toBeInTheDocument();
 });
 it('loads a clearly identified local CSV fixture and admits only under the open research policy',async()=>{
  render(<E7ExternalReview/>);
  fireEvent.change(screen.getByRole('combobox',{name:'Choose your source'}),
   {target:{value:'csv'}});
  fireEvent.click(screen.getByRole('button',{name:/Use clearly labeled unsigned sample data/i}));
  expect(screen.getByText(/BUNDLED FIXTURE/)).toBeInTheDocument();
  await run();
  expect(screen.getByText(/Browser-local interval CSV/)).toBeInTheDocument();
  expect(screen.getByText(/Unsigned CSV plausibility screen:/)).toBeInTheDocument();
  expect(screen.getByText(/3 intervals examined against a user-declared/)).toBeInTheDocument();
  expect(screen.getByText(/Source truth, device signatures and operator control are not established/)).toBeInTheDocument();
  expect(screen.getAllByText(/BLOCKED/).length).toBeGreaterThan(0);
  fireEvent.change(screen.getByRole('combobox',{name:'Inspect a canonical policy'}),
   {target:{value:'LAB-CASE-OPEN-004'}});
  expect(screen.getByText('ADMIT_WITH_LIMIT')).toBeInTheDocument();
  expect(screen.getByText(/A lab demonstration admission does not grant legal claim rights/)).toBeInTheDocument();
  expect(screen.getByText(/research-policy only/)).toBeInTheDocument();
 });
 it('rejects invalid CSV capacity without fabricating evidence or a decision',async()=>{
  render(<E7ExternalReview/>);
  fireEvent.change(screen.getByRole('combobox',{name:'Choose your source'}),
   {target:{value:'csv'}});
  fireEvent.click(screen.getByRole('button',{name:/Use clearly labeled unsigned sample data/i}));
  fireEvent.change(screen.getByRole('spinbutton',{name:/Solar system size/i}),{target:{value:'0'}});
  fireEvent.click(screen.getByRole('button',{name:/Check this evidence|Assess evidence against actual policies/i}));
  await waitFor(()=>expect(screen.getByRole('alert')).toHaveTextContent(/positive nameplate capacity/i));
  expect(screen.queryByLabelText('Assessment outcome')).not.toBeInTheDocument();
 });
});
