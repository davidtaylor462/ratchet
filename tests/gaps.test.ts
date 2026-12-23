import { describe, expect, it } from 'vitest';
import { runTask } from '../src/core/runner.js';
import { evalCaseSchema } from '../src/core/schemas.js';
import { openStore } from '../src/db/store.js';
import { grade } from '../src/evolution/grader.js';
import { gatherEvidence } from '../src/evolution/optimizer.js';
import { seedBenchmark, type SeedTask } from '../src/evolution/seed.js';
import { fakeCall, result, triage, useTool } from './helpers/agent.js';
import { evalCase, makeHarness, put } from './helpers/harness.js';

const task = { ticketId: 'T', customerId: 'C-1', body: 'b' };

describe('tool_called', () => {
  const graded = async (calls: [object, string?][], type: 'tool_called' | 'tool_not_called') => {
    const root = makeHarness();
    const store = openStore(':memory:');
    const { call } = fakeCall(async (req) => {
      for (const [input, error] of calls) await useTool(req, 'create_ticket', input, error);
      return result({ output: triage() });
    });
    const run = await runTask({ root, store, call }, task, { kind: 'live' });
    const c = evalCaseSchema.parse(evalCase('c', { assertions: [{ type, tool: 'create_ticket' }] }));
    return (await grade(c, run, { call, model: 'claude-haiku-5-5', effort: 'low' })).passed;
  };
  it('does not count a call that failed', async () => expect(await graded([[{ title: 'a' }, 'boom']], 'tool_called')).toBe(false));
  it('counts a retry that succeeded', async () => expect(await graded([[{ title: 'a' }, 'boom'], [{ title: 'a' }]], 'tool_called')).toBe(true));
  it('still treats a failed attempt as breaking tool_not_called', async () =>
    expect(await graded([[{ title: 'a' }, 'boom']], 'tool_not_called')).toBe(false));
});

describe('router', () => {
  it('flags a live run the router could not classify', async () => {
    const root = makeHarness();
    const store = openStore(':memory:');
    const call = async (req: { mcp?: unknown }) => result({ output: req.mcp ? triage() : undefined });
    const run = await runTask({ root, store, call }, task, { kind: 'live' });
    expect(run.events[0]).toMatchObject({ type: 'route', payload: { category: 'other', fallback: true } });
    expect(store.listFeedback(run.id)[0]!.kind).toBe('auto_error');
  });
});

describe('holdout tickets', () => {
  it('hides every run of a holdout ticket, even from a quarantined case', async () => {
    const root = makeHarness();
    const store = openStore(':memory:');
    const { call } = fakeCall(() => result({ output: triage() }));
    const deps = { root, store, call };
    await runTask(deps, { ...task, body: 'HIDDEN twice' }, { kind: 'live' });
    await runTask(deps, { ...task, body: 'visible' }, { kind: 'live' });
    put(root, 'harness/evals/h.json', evalCase('h', { split: 'holdout', status: 'quarantined', input: { ...task, body: 'HIDDEN twice' } }));
    const evidence = JSON.stringify(gatherEvidence(deps));
    expect(evidence).toContain('visible');
    expect(evidence).not.toContain('HIDDEN');
  });
});

describe('seedBenchmark', () => {
  const tasks: SeedTask[] = ['a', 'b', 'c'].map((body) => ({
    task: { ...task, ticketId: body, body }, assertions: [{ type: 'output_equals', path: 'action', value: 'reply' }], expected: 'Just reply to it.',
  }));
  const setup = () => {
    const root = makeHarness();
    const fake = fakeCall((req) => req.mcp
      ? result({ costUsd: 1, output: triage() })
      : result({ costUsd: 2, output: { assertions: [{ type: 'output_equals', path: 'action', value: 'reply' }], rubric: [] } }));
    return { root, store: openStore(':memory:'), call: fake.call };
  };
  it('counts the cost of writing tests and stops at the cap', async () => {
    const r = await seedBenchmark(setup(), tasks, { maxUsd: 3, log: () => {} });
    expect(r).toMatchObject({ ran: 1, wrong: 1, stopped: true });
    expect(r.costUsd).toBeCloseTo(3.001);
  });
  it('runs everything under the cap', async () => {
    expect(await seedBenchmark(setup(), tasks, { maxUsd: 100, log: () => {} })).toMatchObject({ ran: 3, wrong: 3, stopped: false });
  });
});
