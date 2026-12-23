'use client';
import { LineChart } from '@/components/LineChart';
import { Failure, percent, seconds, usd } from '@/components/ui';
import { useApi, type Overview } from '@/lib/api';

export default function Page() {
  const { data, error } = useApi<Overview>('/api/overview');
  if (!data) return <Failure message={error} />;
  const { counts, curve } = data;
  const tiles = [
    ['Active version', data.activeVersion],
    ['Live runs', `${counts.runs} (${counts.flagged} flagged)`],
    ['Tests', `${counts.gateCases} open + ${counts.holdoutCases} hidden`],
    ['Waiting for approval', String(counts.pending)],
  ];
  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
        {tiles.map(([label, value]) => (
          <div key={label} className="card">
            <div className="text-sm" style={{ color: 'var(--muted)' }}>{label}</div>
            <div className="text-xl font-semibold">{value}</div>
          </div>
        ))}
      </div>
      {curve.length === 0 ? (
        <p className="card">No comparable scores yet. Run <code>ratchet evolve</code> or <code>ratchet eval</code> to score the active version.</p>
      ) : (
        <>
          <p className="text-sm mb-2" style={{ color: 'var(--muted)' }}>
            The active version and its ancestors, compared on the {data.comparedCases} of {data.totalCases} tests that all of them have been scored on.
          </p>
          <div className="grid md:grid-cols-3 gap-3 mb-3">
            <LineChart title="Trials passed" max={100} format={(v) => `${Math.round(v)}%`} points={curve.map((p) => ({ label: p.version, value: (p.passes / p.trials) * 100 }))} />
            <LineChart title="Cost per run" format={(v) => `$${v.toFixed(3)}`} points={curve.map((p) => ({ label: p.version, value: p.meanCostUsd }))} />
            <LineChart title="Median latency" format={seconds} points={curve.map((p) => ({ label: p.version, value: p.medianMs }))} />
          </div>
          <div className="card">
            <table>
              <thead><tr><th>Version</th><th>Passed</th><th>Cost per run</th><th>Median latency</th></tr></thead>
              <tbody>
                {curve.map((p) => (
                  <tr key={p.version}><td>{p.version}</td><td>{p.passes}/{p.trials} ({percent(p.passes, p.trials)})</td><td>{usd(p.meanCostUsd)}</td><td>{seconds(p.medianMs)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
