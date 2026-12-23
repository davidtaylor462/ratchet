import { describe, expect, it } from 'vitest';
import { openStore } from '../../src/db/store.js';
import { run, events } from '../helpers/records.js';

const v1 = { version: 'v001', parent: null, hash: 'aaa', status: 'active' as const };

describe('store', () => {
  it('round-trips a run with its events in seq order', () => {
    const store = openStore(':memory:');
    store.ensureVersion(v1);
    store.saveRun(run(), [events[1]!, events[0]!]);
    const got = store.getRun('run_1')!;
    expect(got.run).toEqual(run());
    expect(got.events).toEqual(events);
    expect(store.listRuns({ kind: 'eval' })).toEqual([]);
    expect(store.listRuns({ version: 'v001', kind: 'live' })).toHaveLength(1);
  });
  it('refuses a version whose files changed', () => {
    const store = openStore(':memory:');
    store.ensureVersion(v1);
    expect(() => store.ensureVersion({ ...v1, hash: 'other' })).toThrow(/modified/);
  });
  it('leaves an existing status alone', () => {
    const store = openStore(':memory:');
    store.ensureVersion(v1);
    store.ensureVersion({ ...v1, status: 'candidate' });
    expect(store.getVersion('v001')!.status).toBe('active');
    store.setVersionStatus('v001', 'retired');
    expect(store.getVersion('v001')!.status).toBe('retired');
  });
  it('records feedback and links the compiled case', () => {
    const store = openStore(':memory:');
    store.ensureVersion(v1);
    store.saveRun(run(), []);
    const id = store.addFeedback({ runId: 'run_1', kind: 'correction', expected: 'escalate' });
    store.setCompiledEval(id, 'case-1');
    expect(store.listFeedback('run_1')[0]).toMatchObject({ kind: 'correction', expected: 'escalate', compiledEvalId: 'case-1' });
  });
  it('rejects feedback for an unknown run', () => {
    expect(() => openStore(':memory:').addFeedback({ runId: 'nope', kind: 'failure' })).toThrow();
  });
  it('finds eval results by version and case hash', () => {
    const store = openStore(':memory:');
    store.ensureVersion(v1);
    store.saveRun(run({ kind: 'eval' }), []);
    const evalRunId = store.createEvalRun({ version: 'v001', baselineVersion: null, suiteHash: 's' });
    store.addEvalResult({ evalRunId, caseId: 'c', caseHash: 'h', trial: 1, runId: 'run_1', passed: true, detail: [] });
    store.finishEvalRun(evalRunId, 'pass', 'ok');
    expect(store.findEvalResults('v001', 'h')).toMatchObject([{ trial: 1, passed: true, runId: 'run_1' }]);
    expect(store.findEvalResults('v001', 'other')).toEqual([]);
  });
});
