'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Failure, seconds, Status, usd } from '@/components/ui';
import { post, useApi, type Run } from '@/lib/api';

export default function Page() {
  const { data, error, reload } = useApi<Run[]>('/api/runs');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setProblem(undefined);
    try {
      await post('/api/runs', Object.fromEntries(new FormData(form)));
      form.reset();
      reload();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Failure message={problem ?? error} />
      <form onSubmit={submit} className="card mb-4 grid gap-2">
        <strong>Run a ticket</strong>
        <div className="flex gap-2">
          <input name="ticketId" placeholder="Ticket id, e.g. T-1" required aria-label="Ticket id" />
          <input name="customerId" placeholder="Customer id, e.g. C-1" required aria-label="Customer id" />
        </div>
        <textarea name="body" placeholder="What the customer wrote" required aria-label="Ticket text" rows={3} />
        <div><button disabled={busy}>{busy ? 'Running…' : 'Run'}</button></div>
      </form>
      <div className="card">
        <table>
          <thead><tr><th>Run</th><th>Ticket</th><th>Version</th><th>Model</th><th>Result</th><th>Cost</th><th>Time</th></tr></thead>
          <tbody>
            {data?.map((r) => (
              <tr key={r.id}>
                <td><Link href={`/runs/${r.id}`}>{r.id}</Link></td>
                <td>{r.ticket.slice(0, 80)}</td>
                <td>{r.version}</td>
                <td className="whitespace-nowrap">{r.model.replace('claude-', '')}</td>
                <td><Status value={r.status} />{r.feedback.length > 0 && <div className="text-xs">⚑ flagged</div>}</td>
                <td>{usd(r.costUsd)}</td>
                <td>{seconds(r.durationMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data?.length === 0 && <p>No runs yet.</p>}
        {data?.length === 200 && <p className="text-sm">Showing the newest 200 runs.</p>}
      </div>
    </>
  );
}
