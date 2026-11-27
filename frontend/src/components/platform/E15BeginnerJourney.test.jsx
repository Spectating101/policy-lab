import React from 'react';
import {describe,it,expect} from 'vitest';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import E7ExternalReview from './E7ExternalReview';
import realInverter from '../../lib/e12PublishedSample';
const basic='window_start,window_end,generation_kwh,site_load_kwh,meter_id,quality_score\n'
 +'2025-06-01T00:00:00Z,2025-06-01T01:00:00Z,3,1.5,T-1,0.9\n'
 +'2025-06-01T01:00:00Z,2025-06-01T02:00:00Z,4,2,T-1,0.9\n'
 +'2025-06-01T02:00:00Z,2025-06-01T03:00:00Z,2,1,T-1,0.9\n';
async function upload(text,name){
 const input=screen.getByLabelText(/Choose a CSV to check/i);
 const file=new File([text],name,{type:'text/csv'});
 file.text=async()=>text;
 fireEvent.change(input,{target:{files:[file]}});
 await waitFor(()=>expect(screen.getByText(new RegExp(name))).toBeInTheDocument());
}
describe('E15 beginner journey',()=>{
 it('detects a new interval CSV, refuses a silent 5 kW assumption, and prioritizes readable results',async()=>{
  render(<E7ExternalReview simplified/>);
  expect(screen.getByRole('button',{name:'Check this evidence'})).toBeDisabled();
  await upload(basic,'solar-local.csv');
  expect(screen.getByText(/Detected: Energy interval readings/)).toBeInTheDocument();
  expect(screen.getByLabelText(/File type/i)).toHaveValue('csv');
  expect(screen.getByLabelText(/Solar system size/i)).toHaveValue(null);
  expect(screen.getByRole('button',{name:'Check this evidence'})).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Solar system size/i),{target:{value:'5'}});
  fireEvent.click(screen.getByRole('button',{name:'Check this evidence'}));
  await waitFor(()=>expect(screen.getByLabelText('Assessment outcome')).toBeInTheDocument(),{timeout:12000});
  const result=screen.getByLabelText('Assessment outcome');
  expect(result).toHaveTextContent(/independent proof|unverified/i);
  expect(result).toHaveTextContent(/Simulation permitted/i);
  expect(result).toHaveTextContent(/Claim blocked/i);
  expect(screen.queryByRole('heading',{name:'Audit object browser'})).not.toBeInTheDocument();
  expect(screen.getByRole('button',{name:/Download plain-language report/i})).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:/See exact rules/i}));
  expect(screen.getByRole('heading',{name:'Audit object browser'})).toBeInTheDocument();
 });
 it('detects published inverter-format headers without inventing time zone, capacity, or grid export',async()=>{
  render(<E7ExternalReview simplified/>);
  await upload(realInverter,'huawei-hourly.csv');
  expect(screen.getByText(/Detected: Solar inverter output/)).toBeInTheDocument();
  expect(screen.getByLabelText(/File type/i)).toHaveValue('inverter');
  expect(screen.getByRole('button',{name:'Check this evidence'})).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Solar system size/i),{target:{value:'50'}});
  expect(screen.getByRole('button',{name:'Check this evidence'})).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Inverter local timestamp UTC offset/i),{target:{value:'+03:00'}});
  fireEvent.click(screen.getByRole('button',{name:'Check this evidence'}));
  await waitFor(()=>expect(screen.getByLabelText('Assessment outcome')).toBeInTheDocument(),{timeout:12000});
  expect(screen.getAllByText('Claim blocked')).toHaveLength(3);
  expect(screen.queryByText(/Simulation permitted/)).not.toBeInTheDocument();
 });
 it('refuses to guess an unknown file type, requiring explicit selection and then strict validator',async()=>{
  render(<E7ExternalReview simplified/>);
  await upload('datetime,wind_mw\n2025-06-01T00:00:00Z,5\n','other.csv');
  expect(screen.getByText(/Format not recognized/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/Solar system size/i),{target:{value:'5'}});
  expect(screen.getByRole('button',{name:'Check this evidence'})).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:/Confirm this file format manually/i}));
  fireEvent.click(screen.getByRole('button',{name:'Check this evidence'}));
  await waitFor(()=>expect(screen.getByRole('alert')).toBeInTheDocument(),{timeout:12000});
  expect(screen.queryByLabelText('Assessment outcome')).not.toBeInTheDocument();
 });
});
