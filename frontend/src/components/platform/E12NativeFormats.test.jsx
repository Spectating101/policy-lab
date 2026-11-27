import React from 'react';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {describe,it,expect} from 'vitest';
import E7ExternalReview from './E7ExternalReview';
const assess=async()=>{fireEvent.click(screen.getByRole('button',{name:/Check this evidence|Assess evidence against actual policies/i}));await waitFor(()=>expect(screen.getByLabelText('Assessment outcome')).toBeInTheDocument(),{timeout:12000});};
describe('E12 source-aware first-use check',()=>{
 it('loads pinned published Site A and never converts inverter production into export',async()=>{
  render(<E7ExternalReview simplified/>);
  fireEvent.change(screen.getByLabelText(/File type \(automatically suggested/i),{target:{value:'inverter'}});
  expect(screen.getByLabelText(/Inverter local timestamp UTC offset/i)).toHaveValue('');
  fireEvent.click(screen.getByRole('button',{name:/Load published Romanian inverter Site A sample/i}));
  expect(screen.getByLabelText(/Inverter local timestamp UTC offset/i)).toHaveValue('+03:00');
  expect(screen.getByLabelText(/Solar system size/i)).toHaveValue(50);
  await assess();
  expect(screen.getByText(/not sufficient for an energy claim/i)).toBeInTheDocument();
  expect(screen.getAllByText(/Claim blocked/).length).toBe(3);
  fireEvent.click(screen.getByRole('button',{name:/See exact rules, amounts and receipts/i}));
  expect(screen.getAllByText(/462\.804/).length).toBeGreaterThanOrEqual(2);
  expect(screen.getByText(/Still not established:/)).toBeInTheDocument();
  expect(screen.getByText(/Inverter AC generation — export and load not available/)).toBeInTheDocument();
  expect(screen.getByText('BLOCKED')).toBeInTheDocument();
  expect(screen.getByText(/Net surplus and utility grid export/i)).toBeInTheDocument();
  expect(screen.queryByText('ADMIT_WITH_LIMIT')).not.toBeInTheDocument();
 });
 it('interprets directional Wh as export only in OPEN research simulation',async()=>{
  render(<E7ExternalReview simplified/>);
  fireEvent.change(screen.getByLabelText(/File type \(automatically suggested/i),{target:{value:'utility'}});
  fireEvent.click(screen.getByRole('button',{name:/Load fictional utility import\/export sample/i}));
  await assess();
  expect(screen.getByText(/Simulation permitted/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:/See exact rules, amounts and receipts/i}));
  expect(screen.getByText(/7\.1 kWh/)).toBeInTheDocument();
  expect(screen.getByText(/Directional utility screen:/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Inspect a canonical policy'),{target:{value:'LAB-CASE-OPEN-004'}});
  expect(screen.getByText('ADMIT_WITH_LIMIT')).toBeInTheDocument();
  expect(screen.getByText(/utility custody remains unauthenticated/i)).toBeInTheDocument();
 });
});
