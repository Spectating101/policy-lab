// Reproductions of logic.mjs L1.b/c/f, L3.f and csv.mjs C5.c/d from
// portfolio-ops auto/pl-stack-review-4-20261113, commit 0933ca9226e10611728c14a9f88c79cc22de0a8b.
// Use the maintained bundled example and the review's exact mutations/rounding.
import { syntheticExample } from '../../../policy-lab/scripts/build-demo.mjs';

export const example = syntheticExample();
const [header, ...lines] = example.trim().split('\n');
const keys = header.split(',');
export const exampleRows = () => lines.map(line => Object.fromEntries(line.split(',').map((value, i) => [keys[i], value])));
export const toCsv = rows => [header, ...rows.map(row => keys.map(key => row[key]).join(','))].join('\n') + '\n';

export function reviewCases() {
  const inflate = rows => rows.forEach(row => {
    if (row.site === 'SYNTH-03') row.kwh = (Number(row.kwh) * 1.8).toFixed(4);
  });
  const damaged = [...new Set(exampleRows().map(row => row.site))].filter(id => id !== 'SYNTH-03').slice(0, 6);
  return [
    ...['L1.b', 'L1.c', 'L1.f'].map(id => {
      let rows = exampleRows();
      inflate(rows);
      if (id === 'L1.f') rows = rows.filter(row => row.site === 'SYNTH-03' || Number(row.kwh) !== 0);
      else rows.forEach(row => {
        if (row.site !== 'SYNTH-03' && Number(row.kwh) === 0 && (id === 'L1.b' || damaged.includes(row.site))) {
          row.kwh = id === 'L1.b' ? '-0.0100' : '-1000000.0';
        }
      });
      return { id, csv: toCsv(rows), target: 'SYNTH-03', peers: id === 'L1.c' ? 5 : 0, check: 'PEER_YIELD' };
    }),
    ...['C5.c', 'C5.d'].map(id => {
      const rows = exampleRows();
      if (id === 'C5.c') rows.find(row => row.site === 'SYNTH-05' && row.timestamp.startsWith('2026-06-02T12:00')).kwh = '25';
      else rows.forEach(row => { row.kwh = (Number(row.kwh) * 1000).toFixed(1); });
      return { id, csv: toCsv(rows), target: id === 'C5.c' ? 'SYNTH-05' : 'SYNTH-03', check: 'CAPACITY_BOUND' };
    }),
    (() => {
      const rows = exampleRows();
      const last = rows.filter(row => row.site === 'SYNTH-05').at(-1);
      rows.push({ ...last, timestamp: new Date(Date.parse(last.timestamp) + 1800000).toISOString(), kwh: 'NaN' });
      return { id: 'L3.f', csv: toCsv(rows), target: 'SYNTH-05', check: 'DATA_READINGS' };
    })(),
  ];
}

export function evidence(report, target) {
  const result = report.results.find(r => r.site_id === target);
  return { target, status: result.status, pass: report.results.filter(r => r.status === 'PASS').length,
    hold: report.results.filter(r => r.status === 'HOLD').length,
    findings: result.findings.map(f => f.split(':')[0]),
    peer: result.checks.find(c => c.id === 'PEER_YIELD'), neighbours: result.peer_comparison.neighbours,
    capacity: result.checks.find(c => c.id === 'CAPACITY_BOUND') };
}
