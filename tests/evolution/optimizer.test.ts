import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runTask } from '../../src/core/runner.js';
import { openStore } from '../../src/db/store.js';
import { runGate } from '../../src/evolution/eval-gate.js';
import { gatherEvidence, propose, unapprovedScripts } from '../../src/evolution/optimizer.js';
import { fakeCall, result, triage } from '../helpers/agent.js';
import { suite } from '../helpers/gate.js';
import { config, evalCase, makeHarness, method } from '../helpers/harness.js';

const HOLDOUT = 'SECRET-HOLDOUT';
const SCRIPT = `export default () => ({ category: 'billing', priority: 'low', action: 'reply', reply: 'scripted' });\n`;
const scripted = JSON.stringify(config({ methods: [method({ id: 'canned', tier: 3, preScripts: ['scripts/canned.ts'] })] }));

async function setup(files: { path: string; content: string }[] = [{ path: 'prompts/system.md', content: 'better' }]) {
  const root = makeHarness({ cases: suite() });
  const store = openStore(':memory:');
  const fake = fakeCall((req) => req.mcp
    ? result({ output: triage({ reply: req.prompt.includes(HOLDOUT) ? HOLDOUT : 'ok' }) })
    : result({ output: { rationale: 'why', files } }));
  return { root, store, ...fake, deps: { root, store, call: fake.call } };
}
const versions = (root: string) => readdirSync(join(root, 'harness/versions'));

describe('gatherEvidence', () => {
  it('never shows holdout cases or their source runs', async () => {
    const t = await setup();
    const hidden = await runTask(t.deps, { ticketId: 'T', customerId: 'C-1', body: HOLDOUT }, { kind: 'live' });
    await runTask(t.deps, { ticketId: 'T', customerId: 'C-1', body: 'visible' }, { kind: 'live' });
    const { put } = await import('../helpers/harness.js');
    put(t.root, 'harness/evals/h2.json', evalCase('h2', { split: 'holdout', source: { kind: 'user_correction', runId: hidden.id, note: HOLDOUT } }));
    const evidence = JSON.stringify(gatherEvidence(t.deps));
    expect(evidence).toContain('visible');
    expect(evidence).not.toContain(HOLDOUT);
    expect(evidence).not.toContain('"h1"');
  });
});

describe('propose', () => {
  const run = async (t: Awaited<ReturnType<typeof setup>>) => runTask(t.deps, { ticketId: 'T', customerId: 'C-1', body: 'hi' }, { kind: 'live' });

  it('writes a new version on top of the active one', async () => {
    const t = await setup();
    await run(t);
    expect(await propose(t.deps)).toEqual({ version: 'v002', rationale: 'why', hasScripts: false });
    expect(t.store.getVersion('v002')).toMatchObject({ parent: 'v001', status: 'candidate', rationale: 'why' });
  });
  it.each(['../../evals/x.json', '/tmp/x.md', 'skills/../../x.md', 'evals/x.json'])('refuses the path %s and leaves no folder', async (path) => {
    const t = await setup([{ path, content: 'x' }]);
    await run(t);
    await expect(propose(t.deps)).rejects.toThrow(/not allowed/);
    expect(versions(t.root)).toEqual(['v001']);
    expect(existsSync(join(t.root, 'harness/evals/x.json'))).toBe(false);
  });
  it('removes the folder when the resulting config is invalid', async () => {
    const t = await setup([{ path: 'harness.json', content: '{}' }]);
    await run(t);
    await expect(propose(t.deps)).rejects.toThrow();
    expect(versions(t.root)).toEqual(['v001']);
  });
  it('does not run a candidate script without consent', async () => {
    const t = await setup([{ path: 'scripts/canned.ts', content: SCRIPT }, { path: 'harness.json', content: scripted }]);
    await run(t);
    expect((await propose(t.deps)).hasScripts).toBe(true);
    expect(unapprovedScripts(t.root, 'v002')).toEqual(['scripts/canned.ts']);
    await expect(runGate(t.deps, { candidate: 'v002', baseline: 'v001', allowScripts: false })).rejects.toThrow(/--allow-scripts/);
    await expect(runTask(t.deps, { ticketId: 'T', customerId: 'C-1', body: 'hi' }, { kind: 'eval', version: 'v002' })).rejects.toThrow(/--allow-scripts/);
  });
  it('answers from a consented script without the agent model, and falls through on null', async () => {
    const t = await setup([{ path: 'scripts/canned.ts', content: SCRIPT }, { path: 'harness.json', content: scripted }]);
    await run(t);
    await propose(t.deps);
    const task = { ticketId: 'T', customerId: 'C-1', body: 'hi' };
    const before = t.requests.length;
    const hit = await runTask(t.deps, task, { kind: 'eval', version: 'v002', allowScripts: true });
    expect(hit).toMatchObject({ model: 'none', tier: 3, status: 'success', costUsd: 0.001 });
    expect(JSON.parse(hit.outputJson!).reply).toBe('scripted');
    expect(t.requests.length - before).toBe(1);

    const other = await setup([{ path: 'scripts/canned.ts', content: 'export default () => null;\n' }, { path: 'harness.json', content: scripted }]);
    await run(other);
    await propose(other.deps);
    const miss = await runTask(other.deps, task, { kind: 'eval', version: 'v002', allowScripts: true });
    expect(miss.model).toBe('claude-opus-5-6');
  });
});
