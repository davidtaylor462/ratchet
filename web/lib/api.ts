'use client';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

// Taken from every reply, so the warning follows whichever server produced the data on screen.
let simulated = false;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useSimulated = () => useSyncExternalStore(subscribe, () => simulated, () => false);

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  const flag = res.headers.get('x-ratchet-simulated');
  if (flag && (flag === '1') !== simulated) {
    simulated = flag === '1';
    listeners.forEach((notify) => notify());
  }
  const body = await res.json().catch(() => ({ error: 'No answer from the API. If it is not running, start it with: npm run ratchet -- serve. If you just sent something, check Runs or Tests before sending it again.' }));
  if (!res.ok) throw new Error(body.error ?? res.statusText);
  return body as T;
}

export const post = <T,>(path: string, body: unknown) =>
  call<T>(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export function useApi<T>(path: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const reload = useCallback(() => {
    call<T>(path).then((d) => { setData(d); setError(undefined); }, (e: Error) => setError(e.message));
  }, [path]);
  useEffect(reload, [reload]);
  return { data, error, reload };
}

export type Totals = { passes: number; trials: number; meanCostUsd: number; medianMs: number };
export type Overview = {
  simulated: boolean; activeVersion: string; comparedCases: number; totalCases: number;
  counts: { runs: number; flagged: number; gateCases: number; holdoutCases: number; pending: number };
  curve: (Totals & { version: string })[];
};
export type Run = { id: string; version: string; status: string; model: string; costUsd: number; durationMs: number; ticket: string; feedback: string[]; startedAt: string };
export type RunDetail = {
  run: Omit<Run, 'ticket' | 'feedback'>;
  task: { ticketId: string; customerId: string; body: string };
  output: Record<string, string> | null;
  events: { seq: number; type: string; toolName: string | null; payload: unknown }[];
  feedback: { id: number; kind: string; expected: string | null; compiledEvalId: string | null }[];
};
export type Case = {
  id: string; split: 'gate' | 'holdout'; status: string; input: { body: string };
  source: { kind: string; note: string }; assertions: object[]; rubric: { criterion: string }[];
};
export type Version = {
  version: string; parent: string | null; status: string; rationale: string | null;
  verdict?: string | null; reason?: string | null; baseline?: Totals | null; candidate?: Totals | null;
  comparedCases?: number; totalCases?: number; needsRetest?: boolean; diff?: string; diffProblem?: string | null;
  comparedWith?: string | null; evalRunId?: string | null; superseded?: boolean;
  scripts?: { path: string; source: string }[];
};
