import { openStore } from '../../src/db/store.js';
import type { AgentRequest } from '../../src/core/agent.js';
import { fakeCall, result, triage } from './agent.js';
import { config, evalCase, makeHarness, put } from './harness.js';

export const suite = () => [
  ...['g1', 'g2', 'g3', 'g4'].map((id) => evalCase(id, { input: { ticketId: 'T', customerId: 'C-1', body: id } })),
  evalCase('h1', { split: 'holdout', input: { ticketId: 'T', customerId: 'C-1', body: 'h1' } }),
];

export function addVersion(root: string, version: string, parent: string, files: Record<string, string> = {}) {
  put(root, `harness/versions/${version}/harness.json`, config({ version, parent }));
  put(root, `harness/versions/${version}/prompts/system.md`, `prompt of ${version}`);
  for (const [path, content] of Object.entries(files)) put(root, `harness/versions/${version}/${path}`, content);
}

/** `passes(version, caseId)` decides the outcome; `costs` sets per-version agent cost. */
export function gateSetup(passes: (version: string, caseId: string) => boolean, costs: Record<string, number> = {}) {
  const root = makeHarness({ cases: suite() });
  addVersion(root, 'v002', 'v001');
  const store = openStore(':memory:');
  const fake = fakeCall((req: AgentRequest) => {
    const version = /prompt of (v\d+)/.exec(req.systemPrompt)?.[1] ?? 'v001';
    const caseId = /<ticket_body>\n(\w+)/.exec(req.prompt)![1]!;
    return result({ costUsd: costs[version] ?? 0.01, output: triage({ category: passes(version, caseId) ? 'billing' : 'bug' }) });
  });
  return { root, store, ...fake, deps: { root, store, call: fake.call } };
}
