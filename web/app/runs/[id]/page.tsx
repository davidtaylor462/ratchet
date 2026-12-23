'use client';
import { useParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Failure, seconds, Status, usd } from '@/components/ui';
import { post, useApi, type RunDetail } from '@/lib/api';

type Compiled = { caseId: string; split: string; test?: object };

export default function Page() {
  const { id } = useParams<{ id: string }>();
  const { data, error, reload } = useApi<RunDetail>(`/api/runs/${encodeURIComponent(id)}`);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [compiled, setCompiled] = useState<Compiled>();
  if (!data) return <Failure message={error} />;

  async function flag(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const expected = new FormData(event.currentTarget).get('expected');
    setBusy(true);
    setProblem(undefined);
    try {
      setCompiled(await post<Compiled>(`/api/runs/${encodeURIComponent(id)}/fail`, { expected }));
      reload();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const { run, task, output, events, feedback } = data;
  return (
    <div className="grid gap-4">
      <Failure message={problem ?? error} />
      <section className="card">
        <h1 className="text-lg font-semibold">{run.id} <Status value={run.status} /></h1>
        <p className="text-sm" style={{ color: 'var(--muted)' }}>{run.version} · {run.model} · {usd(run.costUsd)} · {seconds(run.durationMs)}</p>
        <p><strong>{task.ticketId}</strong> from {task.customerId}</p>
        <pre>{task.body}</pre>
      </section>
      <section className="card">
        <strong>Answer</strong>
        <pre>{output ? JSON.stringify(output, null, 2) : 'No answer.'}</pre>
      </section>
      <section className="card">
        <strong>Trace</strong>
        <table>
          <tbody>
            {events.map((e) => (
              <tr key={e.seq}><td>{e.seq}</td><td>{e.type}</td><td>{e.toolName}</td><td><pre className="m-0">{JSON.stringify(e.payload)}</pre></td></tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="card">
        <strong>Was this wrong?</strong>
        {feedback.map((f) => (
          <p key={f.id} className="text-sm">⚑ {f.kind}{f.expected ? `: ${f.expected}` : ''}{f.compiledEvalId ? ` → ${f.compiledEvalId}` : ''}</p>
        ))}
        <form onSubmit={flag} className="grid gap-2 mt-2">
          <textarea name="expected" required minLength={5} rows={2} aria-label="What should have happened" placeholder="What should have happened?" />
          <div><button disabled={busy}>{busy ? 'Writing the test…' : 'Flag and write a test'}</button></div>
        </form>
        {compiled && (
          <>
            <p>✓ Added {compiled.caseId} to the {compiled.split === 'holdout' ? 'hidden' : 'open'} tests.</p>
            {compiled.test && <pre>{JSON.stringify(compiled.test, null, 2)}</pre>}
          </>
        )}
      </section>
    </div>
  );
}
