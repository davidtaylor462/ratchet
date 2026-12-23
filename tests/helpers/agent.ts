import type { AgentRequest, AgentResult, CallAgent } from '../../src/core/agent.js';

export const result = (over: Partial<AgentResult> = {}): AgentResult => ({
  status: 'success', output: undefined, costUsd: 0.01, durationMs: 100, numTurns: 2, sessionId: 's',
  usage: { input: 100, output: 20, cacheRead: 0, cacheWrite: 0 }, modelUsage: {}, ...over,
});

export const triage = (over: Record<string, unknown> = {}) =>
  ({ category: 'billing', priority: 'medium', action: 'escalate', reply: 'Passed to a manager.', ...over });

export const isRouter = (req: AgentRequest) => !!(req.schema as { properties?: Record<string, unknown> }).properties?.['category'] && !req.mcp;

/** Simulates the SDK firing tool hooks. */
export async function useTool(req: AgentRequest, name: string, input: unknown, error?: string) {
  const fire = async (event: 'PreToolUse' | 'PostToolUse' | 'PostToolUseFailure', extra: object) => {
    for (const m of req.hooks?.[event] ?? []) for (const h of m.hooks) {
      await h({ hook_event_name: event, tool_name: `mcp__ops__${name}`, tool_input: input, tool_use_id: 't1', ...extra } as never, 't1', { signal: new AbortController().signal });
    }
  };
  await fire('PreToolUse', {});
  await (error ? fire('PostToolUseFailure', { error }) : fire('PostToolUse', { tool_response: {}, duration_ms: 4 }));
}

export function fakeCall(agent: (req: AgentRequest) => Promise<AgentResult> | AgentResult, category = 'billing') {
  const requests: AgentRequest[] = [];
  const call: CallAgent = async (req) => {
    requests.push(req);
    return isRouter(req) ? result({ output: { category }, costUsd: 0.001 }) : agent(req);
  };
  return { call, requests };
}
