// Reporting only: none of these summaries decides or changes a site's verdict.
const DATA_CHECKS = ['DATA_COMPLETENESS', 'CAPACITY_BOUND', 'DAYLIGHT_FLATLINE', 'REPEATED_DAYS', 'NIGHT_OUTPUT', 'COPIED_SERIES'];
export const DATA_COMPLETENESS_REQUIREMENT = 'Any missing interval inside the screening period holds the site, even above the minimum share. Regular spacing and full period coverage are required.';

export function withScreenOutcomes(result, { neighbours = result.peer_comparison?.neighbours ?? null, required = result.peer_comparison?.required ?? 10 } = {}) {
  const checks = result.checks.filter(c => c.id !== 'PEER_YIELD');
  const ids = [...new Set([...DATA_CHECKS, ...checks.map(c => c.id)])];
  const ran = checks.filter(c => !c.could_not_check);
  const unavailable = ids.filter(id => !ran.some(c => c.id === id));
  const findingCount = result.findings.filter(f => !f.startsWith('PEER_YIELD:')).length;
  const peer = result.checks.find(c => c.id === 'PEER_YIELD');
  const unavailableChecks = result.checks.filter(c => c.could_not_check).map(c => c.id);
  const requiredNotRun = result.not_run.map(s => s.split(':')[0]).filter(id => id !== 'WEATHER_YIELD');
  return { ...result,
    data_checks: {
      status: findingCount ? 'findings' : !ran.length ? 'not_run' : unavailable.length ? 'incomplete' : 'passed',
      passed: ran.filter(c => c.status === 'PASS').length, run: ran.length, total: ids.length,
      finding_count: findingCount, unavailable_checks: unavailable,
    },
    peer_comparison: { status: !peer ? 'not_run' : peer.could_not_check ? 'not_possible' : peer.status === 'PASS' ? 'passed' : 'findings', neighbours, required },
    evidence: { status: unavailableChecks.length || requiredNotRun.length || !result.checks.length ? 'insufficient' : 'sufficient', unavailable_checks: [...new Set([...unavailableChecks, ...requiredNotRun])] },
  };
}

export function dataChecksText(result) {
  const d = result.data_checks;
  const count = `${d.run} of ${d.total} run${d.unavailable_checks.length ? `; ${d.unavailable_checks.length} unavailable` : ''}`;
  const outcome = { passed: 'passed', incomplete: 'no problems found', not_run: 'not run', findings: 'findings need review' }[d.status];
  return `Data checks: ${outcome} (${count})`;
}

export function peerComparisonText(result) {
  const p = result.peer_comparison;
  const outcome = { passed: 'passed', not_possible: 'not possible', not_run: 'not run', findings: 'needs review' }[p.status];
  return `Peer comparison: ${outcome} (${p.neighbours ?? 'unknown'} of ${p.required} neighbours)`;
}

export function screenCheckSummary({ id, status, metric, threshold, could_not_check, requirement }) {
  return { id, status, metric, threshold, ...(could_not_check ? { could_not_check: true } : {}), ...(requirement ? { requirement } : {}) };
}
