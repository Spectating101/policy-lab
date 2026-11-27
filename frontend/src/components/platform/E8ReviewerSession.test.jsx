import React from 'react';
import {describe,it,expect,vi,afterEach} from 'vitest';
import {render,screen,fireEvent} from '@testing-library/react';
import E8ReviewerSession from './E8ReviewerSession';
import tasks from '../../../../docs/product/e8_reviewer_packet/tasks.json';
import manifest from '../../../../docs/product/e8_reviewer_packet/manifest.json';
const e6f={source_type:'FROZEN_EXTERNAL_RESEARCH_SPECIMEN',case_id:'e6f',
 policies:[{policy:'ENERGY-CASE-STRICT-006',decision_id:'a'.repeat(64)}]};
const local={source_type:'BROWSER_LOCAL_UNSIGNED_CSV',case_id:'LOCAL-E7-EXAMPLE',
 source_record:{original_file_sha256:manifest.files.find(x=>x.file==='sample-unsigned.csv').sha256},
 policies:[{policy:'LAB-CASE-OPEN-004',decision_id:'b'.repeat(64)}]};
afterEach(()=>vi.restoreAllMocks());
describe('E8 unaided browser evaluator response',()=>{
 it('offers all eight unscored questions without disclosing answers or sending participant data',()=>{
  const {container}=render(<E8ReviewerSession report={null} selectedPolicy="ENERGY-CASE-PILOT-005"/>);
  expect(screen.queryByText(tasks.tasks[0].prompt)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:/Open reviewer response/i}));
  expect(screen.getByText(tasks.tasks[0].prompt)).toBeInTheDocument();
  expect(screen.getAllByRole('combobox').length).toBe(13);
  expect(screen.getByLabelText(/Session classification/i)).toHaveValue('internal_trial');
  expect(screen.getByText(/nothing is submitted to a server/i)).toBeInTheDocument();
  expect(container.textContent).toContain('anonymous');
 });
 it('captures exact policy IDs from actual E7 context rather than copying an arbitrary value',()=>{
  const {rerender}=render(<E8ReviewerSession report={e6f} selectedPolicy="ENERGY-CASE-PILOT-005"/>);
  fireEvent.click(screen.getByRole('button',{name:/Open reviewer response/i}));
  const capture=screen.getByRole('button',{name:/Capture .*decision ID/i});
  expect(capture).toBeDisabled();
  rerender(<E8ReviewerSession report={e6f} selectedPolicy="ENERGY-CASE-STRICT-006"/>);
  fireEvent.click(screen.getByRole('button',{name:/Capture E6f STRICT decision ID/i}));
  expect(screen.getByText(/E6f STRICT: Captured/)).toBeInTheDocument();
  rerender(<E8ReviewerSession report={{...local,source_record:{original_file_sha256:'0'.repeat(64)}}} selectedPolicy="LAB-CASE-OPEN-004"/>);
  expect(screen.getByRole('button',{name:/Capture .*decision ID/i})).toBeDisabled();
  rerender(<E8ReviewerSession report={local} selectedPolicy="LAB-CASE-OPEN-004"/>);
  fireEvent.click(screen.getByRole('button',{name:/Capture CSV OPEN decision ID/i}));
  expect(screen.getByText(/E6f STRICT: Captured · CSV OPEN: Captured/)).toBeInTheDocument();
  expect(screen.getByRole('button',{name:/Hide reviewer response/i})).toHaveTextContent('2/2 decision IDs');
 });
 it('downloads a privacy-bounded questionnaire record with the pinned protocol, even when partially answered',()=>{
  const {container}=render(<E8ReviewerSession report={e6f} selectedPolicy="ENERGY-CASE-STRICT-006"/>);
  fireEvent.click(screen.getByRole('button',{name:/Open reviewer response/i}));
  fireEvent.change(screen.getByLabelText(/T1\./),{target:{value:'B'}});
  fireEvent.change(screen.getByLabelText(/Did you complete this without guidance/i),{target:{value:'yes'}});
  fireEvent.change(screen.getByLabelText(/Elapsed time/i),{target:{value:'10'}});
  const create=vi.fn(()=> 'blob:e8');
  vi.stubGlobal('URL',{...URL,createObjectURL:create,revokeObjectURL:vi.fn()});
  const click=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
  fireEvent.click(screen.getByRole('button',{name:/Download anonymous E8 response JSON/i}));
  expect(create).toHaveBeenCalledOnce();
  expect(click).toHaveBeenCalledOnce();
  expect(container.textContent).toContain('Anonymous response downloaded locally');
  vi.unstubAllGlobals();
 });
});
