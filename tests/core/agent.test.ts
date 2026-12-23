import { describe, expect, it } from 'vitest';
import { InfraError, makeCallAgent } from '../../src/core/agent.js';

const req = { model: 'claude-haiku-5-5' as const, effort: 'low' as const, systemPrompt: 'sys', prompt: 'p', schema: {}, maxTurns: 3, maxBudgetUsd: 0.1 };
const msg = (over: object) => ({
  type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.02, duration_ms: 50, num_turns: 1, session_id: 's',
  structured_output: { a: 1 },
  modelUsage: { m: { inputTokens: 10, outputTokens: 2, cacheReadInputTokens: 3, cacheCreationInputTokens: 4 }, n: { inputTokens: 1, outputTokens: 1, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 } },
  ...over,
});
function fakeQuery(messages: object[], throws?: Error) {
  const seen: any[] = [];
  const query = (params: unknown) => (async function* () {
    seen.push(params);
    yield* messages;
    if (throws) throw throws;
  })();
  return { call: makeCallAgent(query as never), seen };
}

describe('callAgent', () => {
  it('isolates the run and returns output and summed usage', async () => {
    const { call, seen } = fakeQuery([msg({})]);
    const r = await call(req);
    expect(seen[0].options).toMatchObject({ settingSources: [], tools: [], permissionMode: 'dontAsk', persistSession: false, strictMcpConfig: true, systemPrompt: 'sys' });
    expect(r).toMatchObject({ status: 'success', output: { a: 1 }, costUsd: 0.02, usage: { input: 11, output: 3, cacheRead: 3, cacheWrite: 4 } });
  });
  it('keeps a limit result even though query() then throws', async () => {
    const { call } = fakeQuery([msg({ subtype: 'error_max_turns', is_error: true, structured_output: undefined })], new Error('max turns'));
    expect((await call(req)).status).toBe('error_max_turns');
  });
  it.each([
    ['a throw with no result', [], new Error('ECONNRESET')],
    ['an API error status', [msg({ is_error: true, api_error_status: 429 })], undefined],
    ['an error flagged on a success result', [msg({ is_error: true })], undefined],
    ['an execution error', [msg({ subtype: 'error_during_execution', is_error: true, errors: ['overloaded'] })], undefined],
    ['no result at all', [], undefined],
  ])('raises InfraError on %s', async (_name, messages, throws) => {
    await expect(fakeQuery(messages as object[], throws as Error | undefined).call(req)).rejects.toThrow(InfraError);
  });
});
