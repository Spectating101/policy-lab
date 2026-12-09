import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import ResearchPage from './ResearchPage';
import BuildPage from './BuildPage';
import ArchivePage from './ArchivePage';

// The Build page embeds the controlled cases; their own test covers them.
vi.mock('../ControlledCases', () => ({ default: () => null }));

describe('Research page', () => {
  it('shows every control and all 16 planted faults, with study files served from the site', () => {
    render(<ResearchPage />);
    expect(screen.getByRole('heading', { level: 1, name: /measured before we looked/i })).toBeInTheDocument();
    // Study 1: 3 controls + 16 faults. Study 2: real homes + 5 forgers.
    expect(screen.getAllByRole('row').length).toBe(1 + 3 + 16 + 1 + 1 + 5);
    expect(screen.getByText(/claim 1% higher than the file/i)).toBeInTheDocument();
    expect(screen.getByText(/a tenth of the energy claimed twice/i)).toBeInTheDocument();
    expect(screen.getAllByText(/never passes/i).length).toBeGreaterThanOrEqual(2);
    for (const link of screen.getAllByRole('link')) {
      expect(link.getAttribute('href')).toMatch(/^research\/|^https:\/\/github\.com\/Spectating101\/policy-lab\/issues\/new\?template=question-or-data\.md$/);
    }
  });

  it('reports the fabricated-site study under the protocol\'s own definition of a hold', () => {
    render(<ResearchPage />);
    expect(screen.getByRole('heading', { level: 2, name: /do not exist passed the free checks 99\.0% of the time/i })).toBeInTheDocument();
    // Real homes in the areas and months where fakes were placed, under the same definition of a hold.
    expect(screen.getByRole('row', { name: /real homes in the same areas/i })).toHaveTextContent('96.6%');
    expect(screen.getByRole('row', { name: /scaled to each day’s public sunshine record/i })).toHaveTextContent('100.0%');
    expect(screen.getByText(/five of seven predictions\s+held/i)).toHaveTextContent(/held\s+1\.4%.*held\s+4\.0%.*99\.4% of fakes and 97\.8% of real homes/s);
    expect(screen.getByText(/issued\s+0\.8 test SPK per kWh/i)).toHaveTextContent(/not tested here/);
    expect(screen.getByRole('link', { name: /fingerprints of every fake/i })).toHaveAttribute('href', 'research/fabricated-site-v1/FAKE_HASHES.csv');
  });
});

describe('Build on it page', () => {
  it('states the two capacity rules and the SPK limits, and opens the earlier SPK demo', () => {
    const onNavigate = vi.fn();
    render(<BuildPage onNavigate={onNavigate} />);
    expect(screen.getByText(/more than 10% above the declared capacity/i)).toBeInTheDocument();
    expect(screen.getByText(/1\.5 times the declared capacity/i)).toBeInTheDocument();
    expect(screen.getByText(/signed independent record backs a passing screen/i)).toBeInTheDocument();
    expect(screen.getByText(/public-data\s+checks alone mint nothing/i)).toBeInTheDocument();
    expect(screen.getByText(/test network, has no value\s+and is not for sale/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /see the earlier demo/i }));
    expect(onNavigate).toHaveBeenCalledWith({ section: 'currency' });
  });
});

describe('Earlier tools page', () => {
  it('opens analysis tools in full mode and others directly', () => {
    const onNavigate = vi.fn();
    const onOpenFull = vi.fn();
    render(<ArchivePage onNavigate={onNavigate} onOpenFull={onOpenFull} />);
    const items = screen.getAllByRole('listitem');
    const open = (title) => fireEvent.click(items.find((item) => item.textContent.includes(title)).querySelector('button'));
    open('Analysis lab');
    expect(onOpenFull).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenLastCalledWith({ section: 'analysis' });
    open('Operator-format intake');
    expect(onOpenFull).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenLastCalledWith({ section: 'field' });
    open('Public-data case and programme view');
    expect(onOpenFull).toHaveBeenCalledTimes(2);
    expect(onNavigate).toHaveBeenLastCalledWith({ section: 'lab' });
  });
});
