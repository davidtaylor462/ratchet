import type { HookInput } from '@anthropic-ai/claude-agent-sdk';
import type { RunEvent } from '../db/store.js';
import type { Hooks } from './agent.js';

const shortName = (name: string) => name.replace(/^mcp__[^_]+__/, '');

export function createTracer() {
  const events: RunEvent[] = [];
  const add = (type: string, payload: unknown, toolName: string | null = null, durationMs: number | null = null) => {
    events.push({ seq: events.length + 1, type, toolName, payload, durationMs, at: new Date().toISOString() });
  };
  const record = async (input: HookInput) => {
    if (input.hook_event_name === 'Stop') add('stop', {});
    if (!('tool_name' in input) || input.tool_name === 'StructuredOutput') return {};
    const name = shortName(input.tool_name);
    if (input.hook_event_name === 'PreToolUse') add('tool_call', input.tool_input, name);
    if (input.hook_event_name === 'PostToolUse') {
      const failed = (input.tool_response as { isError?: boolean } | undefined)?.isError;
      // A failed call keeps its input, so the grader can tell which attempts did not take effect.
      const payload = failed ? { response: input.tool_response, input: input.tool_input } : input.tool_response;
      add(failed ? 'tool_error' : 'tool_result', payload, name, input.duration_ms ?? null);
    }
    if (input.hook_event_name === 'PostToolUseFailure') add('tool_error', { error: input.error, input: input.tool_input }, name, input.duration_ms ?? null);
    return {};
  };
  const matcher = [{ hooks: [record] }];
  const hooks: Hooks = { PreToolUse: matcher, PostToolUse: matcher, PostToolUseFailure: matcher, Stop: matcher };
  return { hooks, add, events: () => events };
}
