import React from 'react';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {describe,it,expect} from 'vitest';
import ModelEvidenceReview from './ModelEvidenceReview';
import evidence from '../../../../docs/research/data/external_engines/evidence_assessment.json';

describe('model evidence review: source-pinned but non-metered',()=>{
  it('displays mathematically reproduced model outputs without asserting they are realized receipts',()=>{
    render(<ModelEvidenceReview/>);
    expect(screen.getByText(/Synthetic 1 MW PVWatts annual generation/i)).toBeInTheDocument();
    expect(screen.getByText(/Realized customer savings or project NPV/i)).toBeInTheDocument();
    expect(screen.getByText(/synthetic project inputs/i)).toBeInTheDocument();
    expect(screen.getAllByText('MODELED ONLY')).toHaveLength(3);
    expect(screen.getAllByText('NOT ESTABLISHED').length).toBeGreaterThan(0);
    expect(screen.getByText(/fixed to the source-pinned E6b archive/i)).toBeInTheDocument();
    expect(evidence.research_evidence.summary.total_eligible_surplus_kwh).toBe(0);
  });
  it('shows real blocking rules across all three policies without issuing model cash',()=>{
    render(<ModelEvidenceReview/>);
    const selector=screen.getByRole('combobox',{name:/Choose policy/i});
    expect(screen.getByText(/Provenance level:/)).toBeInTheDocument();
    expect(screen.getByText(/SIGNED_EVIDENCE/)).toBeInTheDocument();
    fireEvent.change(selector,{target:{value:'ENERGY-CASE-STRICT-006'}});
    expect(screen.getByText(/EXTERNAL_CORROBORATION/)).toBeInTheDocument();
    expect(screen.getByText(/0 kWh/)).toBeInTheDocument();
    fireEvent.change(selector,{target:{value:'LAB-CASE-OPEN-004'}});
    expect(screen.getByText(/POSITIVE_SURPLUS/)).toBeInTheDocument();
    expect(screen.queryByText(/EXTERNAL_CORROBORATION/)).not.toBeInTheDocument();
  });
});
