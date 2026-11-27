import React from 'react';
import {describe,it,expect} from 'vitest';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import E7ExternalReview from './E7ExternalReview';

describe('E13 two-source self-service reconciliation',()=>{
 const open=()=>{
  render(<E7ExternalReview simplified/>);
  fireEvent.click(screen.getByRole('button',{name:/Have two separate files/i}));
  expect(screen.getByLabelText('E13 cross-source energy reconciliation')).toBeInTheDocument();
 };
 it('requires deliberate same-installation assumption and produces an explicit synthetic-only comparison',async()=>{
  open();
  expect(screen.getByLabelText(/Hourly inverter AC production/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/Utility export\/import directions in Wh/i)).toBeInTheDocument();
  expect(screen.getByRole('button',{name:/Compare both sources/i})).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:/Try the example \(real inverter \+ fictional meter\)/i}));
  expect(screen.getByRole('checkbox',{name:/I confirm for this comparison/i})).toBeChecked();
  fireEvent.click(screen.getByRole('button',{name:/Compare both sources/i}));
  await waitFor(()=>expect(screen.getByLabelText('E13 reconciliation outcome')).toBeInTheDocument(),{timeout:15000});
  expect(screen.getByRole('heading',{name:'CONSISTENT WITH SCREEN ONLY'})).toBeInTheDocument();
  expect(screen.getByLabelText('E13 reconciliation outcome')).toHaveTextContent(/48 exactly aligned UTC windows/i);
  expect(screen.getByText(/No provenance promotion/)).toBeInTheDocument();
  expect(screen.getByRole('button',{name:/Download readable comparison/i})).toBeInTheDocument();
  expect(screen.getByRole('button',{name:/Export reproducibility JSON/i})).toBeInTheDocument();
  expect(screen.getByRole('checkbox',{name:/Include derived per-hour quantities/i})).not.toBeChecked();
 });
 it('reset and capacity changes cannot retain the previous assessment as valid',async()=>{
  open();
  fireEvent.click(screen.getByRole('button',{name:/Try the example \(real inverter \+ fictional meter\)/i}));
  fireEvent.click(screen.getByRole('button',{name:/Compare both sources/i}));
  await waitFor(()=>expect(screen.getByLabelText('E13 reconciliation outcome')).toBeInTheDocument(),{timeout:15000});
  fireEvent.change(screen.getByLabelText(/Solar system size/i),{target:{value:'0'}});
  expect(screen.queryByLabelText('E13 reconciliation outcome')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:/Compare both sources/i}));
  await waitFor(()=>expect(screen.getByRole('alert')).toHaveTextContent(/capacity/i));
  expect(screen.queryByLabelText('E13 reconciliation outcome')).not.toBeInTheDocument();
  expect(screen.queryByRole('button',{name:/Back to one-source checker/i})).not.toBeInTheDocument();
 });
});
