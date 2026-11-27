import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ControlledCases from './ControlledCases';
import { useCaseWorkbench } from '../app/CaseWorkbenchProvider';

vi.mock('../app/CaseWorkbenchProvider', () => ({ useCaseWorkbench: vi.fn() }));

function workbenchValue() {
  return {
    pack: {
      cases: [{ case_id: 'TYN-001', subject: 'Taoyuan controlled energy case' }],
      policies: [{ id: 'ENERGY-CASE-PILOT-005', name: 'Pilot policy' }],
      scenarios: [{ scenario_id: 'PROVENANCE-L0-BASE', name: 'Sample fixture assurance' }],
    },
    activeCaseId: 'TYN-001',
    activePolicyId: 'ENERGY-CASE-PILOT-005',
    activeScenarioId: 'PROVENANCE-L0-BASE',
    settlementMultiplier: 0.4,
    activeRun: {
      evidence: { evidence_hash: 'evidence-0123456789abcdef', summary: { total_eligible_surplus_kwh: 180 } },
      decision: {
        decision: 'ADMIT_WITH_LIMIT',
        decision_id: 'decision-l2-fedcba9876543210',
        admission: { blocking_rules: [] },
        capacity: { admitted_maximum: 126, binding_constraints: ['PROVENANCE_POLICY_CAPACITY'] },
      },
    },
    activeStress: { available: true, settlement: { result: 'PARTIAL', covered_quantity: 50.4, shortfall_quantity: 75.6 } },
    selectCase: vi.fn(),
    selectPolicy: vi.fn(),
    selectScenario: vi.fn(),
    setSettlementMultiplier: vi.fn(),
    loading: false,
    error: null,
  };
}

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('ControlledCases', () => {
  it('shows the decision in plain words and links to the earlier tools', () => {
    useCaseWorkbench.mockReturnValue(workbenchValue());
    const onNavigate = vi.fn();
    render(<ControlledCases onNavigate={onNavigate} />);
    expect(screen.getByText('180')).toBeInTheDocument();
    expect(screen.getByText('126')).toBeInTheDocument();
    expect(screen.getByText('50.4')).toBeInTheDocument();
    expect(screen.getByText(/capped by how well the source is proven/i)).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /sample file, source not proven \(L0\)/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /all earlier tools/i }));
    expect(onNavigate).toHaveBeenCalledWith({ section: 'archive' });
  });
});
