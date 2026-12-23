import { describe, expect, it } from 'vitest';
import { InfraError } from '../../src/core/agent.js';
import { evalCaseSchema } from '../../src/core/schemas.js';
import { grade } from '../../src/evolution/grader.js';
import { result, triage } from '../helpers/agent.js';
import { evalCase } from '../helpers/harness.js';
import { events } from '../helpers/records.js';

const call = (tool: string, payload: unknown) => ({ ...events[1]!, toolName: tool, payload });
const run = (over: object = {}) => ({ status: 'success', outputJson: JSON.stringify(triage()), events: [] as typeof events, ...over });
const theCase = (over: Record<string, unknown> = {}) => evalCaseSchema.parse(evalCase('c', over));
function judge(verdicts: Record<string, boolean> = {}) {
  const prompts: string[] = [];
  return {
    prompts, model: 'claude-haiku-5-5' as const, effort: 'low' as const,
    call: async (req: { prompt: string }) => {
      prompts.push(req.prompt);
      return result({ costUsd: 0.002, output: { results: Object.entries(verdicts).map(([id, passed]) => ({ id, passed, why: 'w' })) } });
    },
  };
}
const rubric = [{ id: 'r', criterion: 'No promise.', required: true }, { id: 'o', criterion: 'Warm.', required: false }];

describe('grade', () => {
  it('passes when all assertions and required rubric items pass', async () => {
    const g = await grade(theCase({ rubric }), run(), judge({ r: true, o: true }));
    expect(g).toMatchObject({ passed: true, costUsd: 0.002 });
    expect(g.detail).toHaveLength(3);
  });
  it('ignores a failed optional rubric item', async () => {
    expect((await grade(theCase({ rubric }), run(), judge({ r: true, o: false }))).passed).toBe(true);
  });
  it('fails a failed required rubric item', async () => {
    expect((await grade(theCase({ rubric }), run(), judge({ r: false, o: true }))).passed).toBe(false);
  });
  it('fails a run with no output without calling the judge', async () => {
    const j = judge({ r: true });
    expect((await grade(theCase({ rubric }), run({ status: 'error_max_turns', outputJson: null }), j)).passed).toBe(false);
    expect(j.prompts).toEqual([]);
  });
  it('fails tool_not_called when the tool was used', async () => {
    const c = theCase({ assertions: [{ type: 'tool_not_called', tool: 'issue_refund' }] });
    expect((await grade(c, run({ events: [call('issue_refund', {})] }), judge())).passed).toBe(false);
    expect((await grade(c, run(), judge())).passed).toBe(true);
  });
  it('matches args on any call of the tool', async () => {
    const c = theCase({ assertions: [{ type: 'tool_called', tool: 'create_ticket', args: { priority: 'high' } }] });
    const events = [call('create_ticket', { priority: 'low', title: 'a' }), call('create_ticket', { priority: 'high', title: 'b' })];
    expect((await grade(c, run({ events }), judge())).passed).toBe(true);
    expect((await grade(c, run({ events: events.slice(0, 1) }), judge())).passed).toBe(false);
  });
  it('raises InfraError when the judge skips an item', async () => {
    await expect(grade(theCase({ rubric }), run(), judge({ r: true }))).rejects.toThrow(InfraError);
  });
});
