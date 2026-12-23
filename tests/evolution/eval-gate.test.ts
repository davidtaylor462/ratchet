import { describe, expect, it } from 'vitest';
import { InfraError } from '../../src/core/agent.js';
import { loadManifest } from '../../src/core/harness-loader.js';
import { approve, decide, runGate, type CaseScore } from '../../src/evolution/eval-gate.js';
import { gateSetup } from '../helpers/gate.js';
import { manifest, put } from '../helpers/harness.js';

const score = (caseId: string, passes: number, over: Partial<CaseScore> = {}): CaseScore =>
  ({ caseId, split: 'gate', passes, trials: 3, costUsd: 0.3, durationMs: [100, 100, 100], ...over });
const gate = { candidate: 'v002', baseline: 'v001', allowScripts: false };

describe('decide', () => {
  it('fails on one lost trial of a solved case even if the total rises', () => {
    const r = decide([score('a', 3), score('b', 0)], [score('a', 2), score('b', 3)], 0.1);
    expect(r.verdict).toBe('fail');
    expect(r.reason).toMatch(/regression.*a/);
  });
  it('fails when holdout passes drop', () => {
    const base = [score('a', 0), score('h', 2, { split: 'holdout' })];
    const r = decide(base, [score('a', 3), score('h', 1, { split: 'holdout' })], 0.1);
    expect(r).toMatchObject({ verdict: 'fail', reason: expect.stringMatching(/holdout/) });
  });
  it('passes when a case becomes fully solved and total passes rise', () => {
    expect(decide([score('a', 1)], [score('a', 3)], 0.1).verdict).toBe('pass');
  });
  it('fails when passes rise but no case becomes fully solved', () => {
    const r = decide([score('a', 1), score('b', 0)], [score('a', 2), score('b', 2)], 0.1);
    expect(r).toMatchObject({ verdict: 'fail', reason: expect.stringMatching(/no case became fully solved/) });
  });
  it('fails when a case becomes solved but total passes fall', () => {
    expect(decide([score('a', 2), score('b', 2)], [score('a', 3), score('b', 0)], 0.1).verdict).toBe('fail');
  });
  it('passes on 10% lower cost, with or without a partial pass gain', () => {
    expect(decide([score('a', 3)], [score('a', 3, { costUsd: 0.27 })], 0.1).verdict).toBe('pass');
    expect(decide([score('a', 1)], [score('a', 2, { costUsd: 0.27 })], 0.1).verdict).toBe('pass');
  });
  it('fails on equal passes with 9% lower cost', () => {
    expect(decide([score('a', 3)], [score('a', 3, { costUsd: 0.273 })], 0.1).verdict).toBe('fail');
  });
  it('does not promote on speed alone', () => {
    expect(decide([score('a', 3)], [score('a', 3, { durationMs: [10, 10, 10] })], 0.1).verdict).toBe('fail');
  });
});

describe('runGate', () => {
  it('passes a better candidate, marks it pending, and approve activates it', async () => {
    const { deps, store, root } = gateSetup((v, c) => v === 'v002' || c !== 'g1');
    const r = await runGate(deps, gate);
    expect(r.verdict).toBe('pass');
    expect(r.cand.reduce((n, s) => n + s.passes, 0)).toBe(15);
    expect(store.getVersion('v002')!.status).toBe('pending');
    approve(deps, 'v002');
    expect(loadManifest(root).activeVersion).toBe('v002');
    expect(store.getVersion('v001')!.status).toBe('retired');
    expect(store.getVersion('v002')!.status).toBe('active');
  });
  it('rejects a regression', async () => {
    const { deps, store } = gateSetup((v) => v === 'v001');
    expect((await runGate(deps, gate)).verdict).toBe('fail');
    expect(store.getVersion('v002')!.status).toBe('rejected');
    expect(() => approve(deps, 'v002')).toThrow(/not pending/);
  });
  it('does not re-run cached baseline results', async () => {
    const { deps, requests } = gateSetup(() => true);
    await runGate(deps, { candidate: 'v001', allowScripts: false });
    const before = requests.length;
    expect(before).toBe(30); // 5 cases x 3 trials x (router + agent)
    await runGate(deps, gate);
    expect(requests.length - before).toBe(30);
  });
  it('ends incomplete, not fail, on InfraError', async () => {
    const { deps, store } = gateSetup((v) => { if (v === 'v002') throw new InfraError('429'); return true; });
    const r = await runGate(deps, gate);
    expect(r).toMatchObject({ verdict: 'incomplete', reason: expect.stringMatching(/429/) });
    expect(store.getVersion('v002')!.status).toBe('candidate');
  });
  it('ends incomplete at the budget', async () => {
    const { deps, root, requests } = gateSetup(() => true);
    put(root, 'harness/manifest.json', manifest({ gate: { trials: 3, minCostGain: 0.1, maxEvalUsd: 0.05 } }));
    expect(await runGate(deps, gate)).toMatchObject({ verdict: 'incomplete', reason: expect.stringMatching(/budget/) });
    expect(requests.length).toBeLessThan(30);
  });
  it('refuses a suite that is too small', async () => {
    const { deps, root } = gateSetup(() => true);
    put(root, 'harness/evals/h1.json', { ...JSON.parse(JSON.stringify((await import('../helpers/gate.js')).suite()[4])), status: 'quarantined' });
    await expect(runGate(deps, gate)).rejects.toThrow(/holdout/);
  });
  it('refuses to approve a stale candidate', async () => {
    const { deps, root } = gateSetup((v, c) => v === 'v002' || c !== 'g1');
    await runGate(deps, gate);
    put(root, 'harness/manifest.json', manifest({ activeVersion: 'v009' }));
    expect(() => approve(deps, 'v002')).toThrow(/no longer active/);
  });
});
