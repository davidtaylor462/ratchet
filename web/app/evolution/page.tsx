'use client';
import { useState } from 'react';
import { Failure, percent, seconds, Status, usd } from '@/components/ui';
import { post, useApi, type Totals, type Version } from '@/lib/api';

const Row = ({ name, t }: { name: string; t: Totals }) => (
  <tr><td>{name}</td><td>{t.passes}/{t.trials} ({percent(t.passes, t.trials)})</td><td>{usd(t.meanCostUsd)}</td><td>{seconds(t.medianMs)}</td></tr>
);

export default function Page() {
  const { data, error, reload } = useApi<Version[]>('/api/versions');
  const [problem, setProblem] = useState<string>();

  async function approve(version: string, evalRunId?: string | null) {
    if (!window.confirm(`Make ${version} the active harness?`)) return;
    setProblem(undefined);
    try {
      await post(`/api/versions/${version}/approve`, { evalRunId });
      window.location.reload();
    } catch (e) {
      setProblem((e as Error).message);
      reload();
    }
  }

  return (
    <div className="grid gap-4">
      <Failure message={problem ?? error} />
      <p className="text-sm" style={{ color: 'var(--muted)' }}>New versions are proposed with <code>ratchet evolve</code> in the terminal. Newest first.</p>
      {data && [...data].reverse().map((v) => (
        <section key={v.version} className="card">
          <h2 className="font-semibold">{v.version} <Status value={v.status} /></h2>
          {v.parent && <p className="text-sm" style={{ color: 'var(--muted)' }}>built on {v.parent}</p>}
          {v.rationale && <p>{v.rationale}</p>}
          {v.verdict && <p><Status value={v.verdict} /> when last checked against {v.comparedWith}: {v.reason}</p>}
          {v.baseline && v.candidate && (
            <>
              <table className="mb-2">
                <thead><tr><th>Version</th><th>Passed</th><th>Cost per run</th><th>Median latency</th></tr></thead>
                <tbody><Row name={v.parent!} t={v.baseline} /><Row name={v.version} t={v.candidate} /></tbody>
              </table>
              <p className="text-xs" style={{ color: 'var(--muted)' }}>On {v.comparedCases} of {v.totalCases} tests that both have been scored on.</p>
            </>
          )}
          {v.scripts?.map((s) => (
            <details key={s.path} open={v.status === 'pending'}><summary>⚠ New script: {s.path}</summary><pre>{s.source}</pre></details>
          ))}
          {v.diff && <details><summary>Changes</summary><pre>{v.diff}</pre></details>}
          <Failure message={v.diffProblem ?? undefined} />
          {v.status === 'pending' && (
            v.superseded
              ? <p>◔ Built on {v.parent}, which is no longer active, so it cannot be approved.</p>
              : v.diffProblem
              ? <p>◔ Cannot be approved here because the change cannot be shown.</p>
              : v.needsRetest
              ? <p>◔ The tests changed since this passed. Run <code>ratchet eval {v.version}</code> before approving.</p>
              : <button onClick={() => approve(v.version, v.evalRunId)}>Approve {v.version}</button>
          )}
        </section>
      ))}
    </div>
  );
}
