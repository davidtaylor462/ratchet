import { describe, expect, it } from 'vitest';
import { makeCallAgent } from '../src/core/agent.js';
import { runTask } from '../src/core/runner.js';
import { unapprovedScripts } from '../src/core/scripts.js';
import { openStore } from '../src/db/store.js';
import { compileCase } from '../src/evolution/eval-compiler.js';
import { approve, runGate } from '../src/evolution/eval-gate.js';
import { printable } from '../src/report.js';
import { fakeCall, result, triage, useTool } from './helpers/agent.js';
import { addVersion, gateSetup } from './helpers/gate.js';
import { config, evalCase, makeHarness, method, put } from './helpers/harness.js';

const task = { ticketId: 'T', customerId: 'C-1', body: 'b' };

describe('review fixes', () => {
  it('needs consent when a helper imported by an approved script changes', () => {
    const scripted = config({ methods: [method({ preScripts: ['scripts/a.ts'] })] });
    const a = "import { b } from './b.ts';\nexport default () => b;\n";
    const root = makeHarness({ config: scripted, files: { 'scripts/a.ts': a, 'scripts/b.ts': 'export const b = null;\n' } });
    addVersion(root, 'v002', 'v001', { 'scripts/a.ts': a, 'scripts/b.ts': 'export const b = 1;\n' });
    put(root, 'harness/versions/v002/harness.json', { ...scripted, version: 'v002', parent: 'v001' });
    expect(unapprovedScripts(root, 'v002')).toEqual(['scripts/b.ts']);
  });

  it('reports a model refusal as a result, not an infrastructure error', async () => {
    const call = makeCallAgent((() => (async function* () {
      yield { type: 'result', subtype: 'success', is_error: true, stop_reason: 'refusal', result: 'refused', total_cost_usd: 0.01, duration_ms: 1, num_turns: 1, session_id: 's', modelUsage: {} };
    })()) as never);
    const r = await call({ model: 'claude-haiku-5-5', effort: 'low', systemPrompt: '', prompt: '', schema: {}, maxTurns: 3, maxBudgetUsd: 0.1 });
    expect(r).toMatchObject({ status: 'refused', output: undefined });
  });

  it('flags a successful run that produced no output', async () => {
    const root = makeHarness();
    const store = openStore(':memory:');
    const { call } = fakeCall(() => result({ output: undefined }));
    const run = await runTask({ root, store, call }, task, { kind: 'live' });
    expect(run.status).toBe('no_output');
    expect(store.listFeedback(run.id)[0]!.kind).toBe('auto_error');
  });

  it('returns a compiled gate test for review but not a holdout one', async () => {
    const root = makeHarness();
    const store = openStore(':memory:');
    const draft = { assertions: [{ type: 'tool_not_called', tool: 'issue_refund' }], rubric: [] };
    const { call } = fakeCall(async (req) => {
      if (!req.mcp) return result({ output: draft });
      await useTool(req, 'issue_refund', {});
      return result({ output: triage() });
    });
    const deps = { root, store, call };
    const compiled = [];
    for (let i = 0; i < 4; i++) compiled.push(await compileCase(deps, (await runTask(deps, task, { kind: 'live' })).id, 'x'));
    expect(compiled[0]!.test).toEqual(draft);
    expect(compiled[3]).toMatchObject({ split: 'holdout' });
    expect(compiled[3]!.test).toBeUndefined();
  });

  it('works on a fresh database when the active version has a parent', async () => {
    const root = makeHarness();
    addVersion(root, 'v002', 'v001');
    const store = openStore(':memory:');
    const { call } = fakeCall(() => result({ output: triage() }));
    await expect(runTask({ root, store, call }, task, { kind: 'live', version: 'v002' })).resolves.toMatchObject({ status: 'success' });
  });

  it('refuses to approve a version that was not tested on the current suite', async () => {
    const { deps, root } = gateSetup((v, c) => v === 'v002' || c !== 'g1');
    await runGate(deps, { candidate: 'v002', baseline: 'v001', allowScripts: false });
    put(root, 'harness/evals/g5.json', evalCase('g5', { input: { ticketId: 'T', customerId: 'C-1', body: 'g5' } }));
    expect(() => approve(deps, 'v002')).toThrow(/suite changed/);
    await runGate(deps, { candidate: 'v002', baseline: 'v001', allowScripts: false });
    expect(() => approve(deps, 'v002')).not.toThrow();
  });

  it('removes terminal control and text-direction characters from what a person reviews', () => {
    expect(printable('a\x1b[2Kb\rc\u202Ed\n\te')).toBe('a[2Kbcd\n\te');
  });
});
