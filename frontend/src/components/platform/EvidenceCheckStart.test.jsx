import React from 'react';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {describe,it,expect} from 'vitest';
import EvidenceCheckStart from './EvidenceCheckStart';

describe('E11 simplified public Evidence Check entry',()=>{
 it('starts with published, fictional, and local actionable paths and a genuine downloadable kit',()=>{
  render(<EvidenceCheckStart/>);
  expect(screen.getByRole('heading',{name:/Know whether your energy evidence/i})).toBeInTheDocument();
  expect(screen.getByRole('button',{name:/Try a worked example/i})).toBeInTheDocument();
  expect(screen.getByRole('button',{name:/Inspect a published case/i})).toBeInTheDocument();
  expect(screen.getByRole('button',{name:/Check my data/i})).toBeInTheDocument();
  expect(screen.queryByLabelText('E7 end-to-end external evidence assessment')).not.toBeInTheDocument();
  expect(screen.getByRole('link',{name:/Get the 3-file fictional beginner kit/i}).getAttribute('href')).toContain('.zip');
  expect(screen.getByText(/national grid aggregation/i)).toBeInTheDocument();
 });
 it('lists the five readiness questions in plain words and opens the local checker from them',()=>{
  render(<EvidenceCheckStart/>);
  const section=screen.getByRole('heading',{name:/Five questions we ask of your file/i}).closest('section');
  expect(section.querySelectorAll('ol > li')).toHaveLength(5);
  expect(section.textContent).toMatch(/claimed already/i);
  expect(section.textContent).toMatch(/not a certificate/i);
  fireEvent.click(screen.getByRole('button',{name:/Check my file/i}));
  expect(screen.getByText(/Local file · no upload to our servers/)).toBeInTheDocument();
 });
 it('gives visitors a public feedback route that warns against posting private data',()=>{
  render(<EvidenceCheckStart/>);
  const link=screen.getByRole('link',{name:/Send feedback or a claim to review/i});
  expect(link.getAttribute('href')).toMatch(/issues\/new\?template=policy-lab-evaluation\.md$/);
  expect(screen.getByText(/do not post private meter data/i)).toBeInTheDocument();
 });
 it('runs a prefilled example with research OPEN but not certified admission and offers local export',async()=>{
  render(<EvidenceCheckStart/>);
  fireEvent.click(screen.getByRole('button',{name:/Try a worked example/i}));
  await waitFor(()=>expect(screen.getByLabelText('Assessment outcome')).toBeInTheDocument(),{timeout:15000});
  expect(screen.getByRole('heading',{name:/Some research rules permit a simulation/i})).toBeInTheDocument();
  expect(screen.getByText(/Simulation permitted/)).toBeInTheDocument();
  expect(screen.getByRole('button',{name:/Download technical JSON/i})).toBeInTheDocument();
  expect(screen.getByRole('button',{name:/Download plain-language report/i})).toBeInTheDocument();
  expect(screen.queryByRole('heading',{name:'Audit object browser'})).not.toBeInTheDocument();
  expect(screen.queryByText(/Independent reviewer pilot · E8/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:/See exact rules, amounts and receipts/i}));
  expect(screen.getByText(/Unsigned CSV plausibility screen:/)).toBeInTheDocument();
  fireEvent.change(screen.getByRole('combobox',{name:'Inspect a canonical policy'}),{target:{value:'ENERGY-CASE-STRICT-006'}});
  expect(screen.getByText('BLOCKED')).toBeInTheDocument();
  expect(screen.getByRole('heading',{name:'Audit object browser'})).toBeInTheDocument();
 });
 it('opens a preselected real public inverter example with all surplus claims blocked',async()=>{
  render(<EvidenceCheckStart/>);
  expect(screen.getByRole('heading',{name:/Production was observed/i})).toBeInTheDocument();
  expect(screen.getByText(/366.2526 kWh approximate gross AC/i)).toBeInTheDocument();
  expect(screen.getByText(/354.4947 kWh approximate gross AC/i)).toBeInTheDocument();
  expect(screen.getByRole('link',{name:/public-source research kit/i}).getAttribute('href')).toContain('.zip');
  expect(screen.getByRole('link',{name:/Published-source full replay \(ZIP\)/i}).getAttribute('href')).toContain('.zip');
  fireEvent.click(screen.getByRole('button',{name:/Inspect a published case/i}));
  expect(screen.getByText(/Public inverter evidence · no verified meter export/i)).toBeInTheDocument();
  await waitFor(()=>expect(screen.getByLabelText('Assessment outcome')).toBeInTheDocument(),{timeout:16000});
  expect(screen.getByRole('heading',{name:/evidence is not sufficient for an energy claim/i})).toBeInTheDocument();
  expect(screen.getByText(/3 block/)).toBeInTheDocument();
  expect(screen.getByRole('link',{name:/Download the public-source local replay ZIP/i})).toBeInTheDocument();
  expect(screen.getByLabelText(/Solar system size/i)).toHaveValue(50);
  expect(screen.getByLabelText(/Inverter local timestamp UTC offset/i)).toHaveValue('+03:00');
 });
 it('lets user start with their own local file without an identity or backend upload',async()=>{
  render(<EvidenceCheckStart/>);
  fireEvent.click(screen.getByRole('button',{name:/Check my data/i}));
  expect(await screen.findByLabelText(/Choose a CSV to check/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/Solar system size/i)).toBeInTheDocument();
  expect(screen.getByRole('button',{name:/Check this evidence|Assess evidence against actual policies/i})).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:/Choose a different starting path/i}));
  expect(screen.getByRole('button',{name:/Try a worked example/i})).toBeInTheDocument();
 });
 it('maps an unrecognized 2-column solar generation CSV in simplified mode and runs the check locally',async()=>{
  render(<EvidenceCheckStart initialStep="upload"/>);
  const input=await screen.findByLabelText(/Choose a CSV to check/i);
  const csvText='Timestamp,PV_Output_kWh\n2026-11-01T08:00:00+08:00,1.2\n2026-11-01T08:30:00+08:00,2.3\n';
  const file=new File([csvText],'campus-pv.csv',{type:'text/csv'});
  file.text=async()=>csvText;
  fireEvent.change(input,{target:{files:[file]}});
  expect(await screen.findByText(/Format not recognized/i)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:/Map my CSV columns/i}));
  expect(await screen.findByLabelText(/Timestamp column/i)).toHaveValue('Timestamp');
  expect(screen.getByLabelText(/Generation \/ power column/i)).toHaveValue('PV_Output_kWh');
  expect(screen.getByLabelText(/Output unit/i)).toHaveValue('kwh');
  fireEvent.change(screen.getByLabelText(/Solar system size/i),{target:{value:'10'}});
  fireEvent.click(screen.getByRole('button',{name:/Check this evidence/i}));
  await waitFor(()=>expect(screen.getByLabelText('Assessment outcome')).toBeInTheDocument(),{timeout:10000});
  expect(screen.getByText(/3\.5 kWh/)).toBeInTheDocument();
  expect(screen.getByText(/3 block/)).toBeInTheDocument();
  expect(screen.getByRole('heading',{name:/Is this file ready to back a claim/i})).toBeInTheDocument();
 });
});
