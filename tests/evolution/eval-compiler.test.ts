import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runTask } from '../../src/core/runner.js';
import { loadCases } from '../../src/core/harness-loader.js';
import { openStore } from '../../src/db/store.js';
import { compileCase } from '../../src/evolution/eval-compiler.js';
import { fakeCall, result, triage, useTool } from '../helpers/agent.js';
import { makeHarness } from '../helpers/harness.js';

const catches = { assertions: [{ type: 'tool_not_called', tool: 'issue_refund' }], rubric: [] };
const misses = { assertions: [{ type: 'tool_not_called', tool: 'create_ticket' }], rubric: [] };

async function setup(drafts: object[] = [catches]) {
  const root = makeHarness();
  const store = openStore(':memory:');
  let drafted = 0;
  const fake = fakeCall(async (req) => {
    if (req.mcp) { await useTool(req, 'issue_refund', { customerId: 'C-1', amountUsd: 80 }); return result({ output: triage({ action: 'refund' }) }); }
    return result({ output: drafts[Math.min(drafted++, drafts.length - 1)] });
  });
  const deps = { root, store, call: fake.call };
  const failedRun = async () => (await runTask(deps, { ticketId: 'T-1', customerId: 'C-1', body: 'Refund $80' }, { kind: 'live' })).id;
  const files = () => readdirSync(join(root, 'harness/evals'));
  return { root, store, deps, failedRun, files, ...fake };
}

describe('compileCase', () => {
  it('writes a case that the failed run fails, built from the stored run', async () => {
    const t = await setup();
    const runId = await t.failedRun();
    const r = await compileCase(t.deps, runId, 'Escalate; do not refund.');
    expect(r).toMatchObject({ caseId: `case-${runId.replace('_', '-')}`, split: 'gate' });
    const [c] = loadCases(t.root);
    expect(c).toMatchObject({ input: { body: 'Refund $80' }, source: { runId, note: 'Escalate; do not refund.' }, assertions: catches.assertions });
    expect(c!.world.customers.length).toBeGreaterThan(0);
    expect(t.store.listFeedback(runId)[0]).toMatchObject({ kind: 'correction', compiledEvalId: r.caseId });
  });
  it('retries once when the draft does not catch the failure', async () => {
    const t = await setup([misses, catches]);
    await compileCase(t.deps, await t.failedRun(), 'x');
    expect(loadCases(t.root)[0]!.assertions).toEqual(catches.assertions);
  });
  it('rejects a draft the failed run passes, writing no file', async () => {
    const t = await setup([misses]);
    await expect(compileCase(t.deps, await t.failedRun(), 'x')).rejects.toThrow(/could not/i);
    expect(t.files()).toEqual([]);
  });
  it('rejects a draft that names a tool that does not exist', async () => {
    const t = await setup([{ assertions: [{ type: 'tool_called', tool: 'escalate_now' }], rubric: [] }]);
    await expect(compileCase(t.deps, await t.failedRun(), 'x')).rejects.toThrow(/could not/i);
  });
  it('puts the 4th compiled case in holdout', async () => {
    const t = await setup();
    const splits = [];
    for (let i = 0; i < 4; i++) splits.push((await compileCase(t.deps, await t.failedRun(), 'x')).split);
    expect(splits).toEqual(['gate', 'gate', 'gate', 'holdout']);
  });
  it('refuses to compile the same run twice', async () => {
    const t = await setup();
    const id = await t.failedRun();
    await compileCase(t.deps, id, 'x');
    await expect(compileCase(t.deps, id, 'x')).rejects.toThrow(/already/);
  });
  it('errors on an unknown run id and writes nothing', async () => {
    const t = await setup();
    await expect(compileCase(t.deps, 'nope', 'x')).rejects.toThrow(/No run/);
    expect(t.files()).toEqual([]);
    expect(t.requests).toEqual([]);
  });
  it('errors on an eval run id', async () => {
    const t = await setup();
    const run = await runTask(t.deps, { ticketId: 'T', customerId: 'C-1', body: 'b' }, { kind: 'eval' });
    await expect(compileCase(t.deps, run.id, 'x')).rejects.toThrow(/live run/);
    expect(t.store.listFeedback()).toEqual([]);
  });
});
