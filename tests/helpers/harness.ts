import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const method = (over: Record<string, unknown> = {}) => ({
  id: 'default', match: { category: '*' }, tier: 0, model: 'claude-opus-5-6', effort: 'medium',
  skill: null, preScripts: [], maxTurns: 12, maxBudgetUsd: 0.5, ...over,
});

export const config = (over: Record<string, unknown> = {}) => ({
  schemaVersion: 1, version: 'v001', parent: null,
  router: { model: 'claude-haiku-5-5', effort: 'low', categories: ['bug', 'billing', 'how-to', 'account', 'other'] },
  methods: [method()], ...over,
});

export const evalCase = (id: string, over: Record<string, unknown> = {}) => ({
  schemaVersion: 1, id, split: 'gate', status: 'active',
  source: { kind: 'seed', runId: null, note: 'test' },
  input: { ticketId: 'T-1', customerId: 'C-1', body: 'help' },
  world: { customers: [], docs: [], tickets: [], refunds: [] },
  assertions: [{ type: 'output_equals', path: 'category', value: 'billing' }],
  rubric: [], ...over,
});

export const manifest = (over: Record<string, unknown> = {}) => ({
  schemaVersion: 1, workflow: 'ops-triage', activeVersion: 'v001', promotion: 'manual',
  gate: { trials: 3, minCostOrLatencyGain: 0.1, maxEvalUsd: 20 },
  judge: { model: 'claude-haiku-5-5', effort: 'low' },
  optimizer: { model: 'claude-opus-5-6', effort: 'high' }, ...over,
});

export function put(root: string, path: string, content: unknown) {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
}

export function makeHarness(opts: { config?: object; cases?: { id: string }[]; files?: Record<string, string> } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ratchet-'));
  put(root, 'harness/manifest.json', manifest());
  put(root, 'harness/versions/v001/harness.json', opts.config ?? config());
  put(root, 'harness/versions/v001/prompts/system.md', 'You triage tickets.');
  for (const [path, content] of Object.entries(opts.files ?? {})) put(root, `harness/versions/v001/${path}`, content);
  mkdirSync(join(root, 'harness/evals'), { recursive: true });
  for (const c of opts.cases ?? []) put(root, `harness/evals/${c.id}.json`, c);
  return root;
}
