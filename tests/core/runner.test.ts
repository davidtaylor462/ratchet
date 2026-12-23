import { describe, expect, it } from 'vitest';
import { InfraError } from '../../src/core/agent.js';
import { runTask } from '../../src/core/runner.js';
import { openStore } from '../../src/db/store.js';
import { config, makeHarness, method } from '../helpers/harness.js';
import { fakeCall, result, triage, useTool } from '../helpers/agent.js';

const task = { ticketId: 'T-1', customerId: 'C-1', body: 'Charged twice.' };
const setup = (agent: Parameters<typeof fakeCall>[0], harness = {}) => {
  const root = makeHarness(harness);
  const store = openStore(':memory:');
  const fake = fakeCall(agent);
  return { root, store, ...fake, deps: { root, store, call: fake.call } };
};
const billing = {
  config: config({ methods: [method({ id: 'billing', match: { category: 'billing' }, tier: 1, model: 'claude-sonnet-5-6', skill: 'skills/billing.md' }), method()] }),
  files: { 'skills/billing.md': 'Refunds over $50 are escalated.' },
};

describe('runTask', () => {
  it('routes to the matching method and appends its skill', async () => {
    const { deps, requests, store } = setup(() => result({ output: triage() }), billing);
    const run = await runTask(deps, task, { kind: 'live' });
    expect(run).toMatchObject({ methodId: 'billing', tier: 1, model: 'claude-sonnet-5-6', status: 'success' });
    expect(requests[1]!.systemPrompt).toContain('Refunds over $50 are escalated.');
    expect(JSON.parse(run.outputJson!)).toEqual(triage());
    expect(JSON.parse(run.inputJson).task).toEqual(task);
    expect(store.getVersion('v001')!.status).toBe('active');
  });
  it('traces tool calls without the server prefix and stores the starting world', async () => {
    const { deps, store } = setup(async (req) => { await useTool(req, 'get_customer', { customerId: 'C-1' }); return result({ output: triage() }); });
    const run = await runTask(deps, task, { kind: 'live' });
    const events = store.getRun(run.id)!.events;
    expect(events.map((e) => [e.type, e.toolName])).toEqual([['route', null], ['tool_call', 'get_customer'], ['tool_result', 'get_customer']]);
    expect(JSON.parse(run.inputJson).world.tickets).toHaveLength(1);
    expect(store.listFeedback(run.id)).toEqual([]);
  });
  it('flags a tool error on a live run', async () => {
    const { deps, store } = setup(async (req) => { await useTool(req, 'get_customer', {}, 'No customer'); return result({ output: triage() }); });
    const run = await runTask(deps, task, { kind: 'live' });
    expect(store.listFeedback(run.id)[0]!.kind).toBe('auto_error');
  });
  it('records a run that hit the turn limit with no output', async () => {
    const { deps, store } = setup(() => result({ status: 'error_max_turns' }));
    const run = await runTask(deps, task, { kind: 'live' });
    expect(run.status).toBe('error_max_turns');
    expect(run.outputJson).toBeNull();
    expect(store.listFeedback(run.id)[0]!.kind).toBe('auto_error');
  });
  it('adds router cost to the run', async () => {
    const { deps } = setup(() => result({ output: triage() }));
    expect((await runTask(deps, task, { kind: 'live' })).costUsd).toBeCloseTo(0.011);
  });
  it('saves nothing and rethrows on InfraError', async () => {
    const { deps, store } = setup(() => { throw new InfraError('429'); });
    await expect(runTask(deps, task, { kind: 'live' })).rejects.toThrow(InfraError);
    expect(store.listRuns()).toEqual([]);
  });
});
