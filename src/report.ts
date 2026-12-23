import { totals, type GateResult } from './evolution/eval-gate.js';

export function formatGate(r: GateResult, baseline: string | undefined, candidate: string): string {
  const column = (name: string, scores: GateResult['cand']) => {
    const t = totals(scores);
    return [name, `${t.passes}/${t.trials}`, `$${t.meanCostUsd.toFixed(4)}`, `${(t.medianMs / 1000).toFixed(1)}s`];
  };
  const rows = [['version', 'passes', 'cost/run', 'median latency'],
    ...(baseline ? [column(baseline, r.base)] : []), column(candidate, r.cand)];
  const table = rows.map((row) => row.map((cell) => cell.padEnd(14)).join('')).join('\n');
  return `${table}\n\n${r.verdict.toUpperCase()}: ${r.reason}  (${r.evalRunId})`;
}

/** Model-written text goes to a terminal for a person to judge; it must not be able to hide or reorder lines. */
export const printable = (text: string) => text.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
