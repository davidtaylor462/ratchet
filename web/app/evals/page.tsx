'use client';
import { Failure } from '@/components/ui';
import { useApi, type Case } from '@/lib/api';

export default function Page() {
  const { data, error } = useApi<Case[]>('/api/cases');
  return (
    <>
      <Failure message={error} />
      <p className="text-sm mb-2" style={{ color: 'var(--muted)' }}>Hidden tests are never shown to the optimizer. You can see them here.</p>
      <div className="card">
        <table>
          <thead><tr><th>Test</th><th>Set</th><th>Ticket</th><th>Why</th><th>Checks</th></tr></thead>
          <tbody>
            {data?.map((c) => (
              <tr key={c.id}>
                <td>{c.id}{c.status !== 'active' && <div className="text-xs">({c.status})</div>}</td>
                <td>{c.split === 'holdout' ? 'hidden' : 'open'}</td>
                <td>{c.input.body}</td>
                <td>{c.source.note}</td>
                <td><pre className="m-0">{[...c.assertions.map((a) => JSON.stringify(a)), ...c.rubric.map((r) => r.criterion)].join('\n')}</pre></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
