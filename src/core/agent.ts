import { query, type HookCallbackMatcher, type HookEvent, type McpSdkServerConfigWithInstance, type SDKResultMessage } from '@anthropic-ai/claude-agent-sdk';
import type { Effort } from './schemas.js';

export type Hooks = Partial<Record<HookEvent, HookCallbackMatcher[]>>;
export type AgentRequest = {
  model: string; effort: Effort; systemPrompt: string; prompt: string; schema: object;
  mcp?: McpSdkServerConfigWithInstance; hooks?: Hooks; maxTurns: number; maxBudgetUsd: number;
};
export type AgentResult = {
  status: 'success' | 'error_max_turns' | 'error_max_budget_usd' | 'error_during_execution' | 'error_max_structured_output_retries' | 'refused';
  output?: unknown; costUsd: number; durationMs: number; numTurns: number; sessionId: string;
  usage: { input: number; output: number; cacheRead: number; cacheWrite: number }; modelUsage: object;
};
export type CallAgent = (req: AgentRequest) => Promise<AgentResult>;

/** The API or the SDK failed. This says nothing about how good the harness is. */
export class InfraError extends Error {}

export function makeCallAgent(run: typeof query): CallAgent {
  return async (req) => {
    let message: SDKResultMessage | undefined;
    try {
      const stream = run({
        prompt: req.prompt,
        options: {
          model: req.model, effort: req.effort, systemPrompt: req.systemPrompt,
          maxTurns: req.maxTurns, maxBudgetUsd: req.maxBudgetUsd,
          outputFormat: { type: 'json_schema', schema: req.schema as Record<string, unknown> },
          // Nothing from the developer's own Claude Code setup may reach a run.
          settingSources: [], tools: [], permissionMode: 'dontAsk', persistSession: false, strictMcpConfig: true,
          env: { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' },
          ...(req.mcp ? { mcpServers: { [req.mcp.name]: req.mcp }, allowedTools: [`mcp__${req.mcp.name}__*`] } : {}),
          ...(req.hooks ? { hooks: req.hooks } : {}),
        },
      });
      for await (const m of stream) if (m.type === 'result') message = m;
    } catch (error) {
      // query() throws after yielding an error result; only a throw with no result is fatal here.
      if (!message) throw new InfraError(`Agent call failed: ${(error as Error).message}`, { cause: error });
    }
    if (!message) throw new InfraError('Agent call ended without a result');
    const apiError = 'api_error_status' in message ? message.api_error_status : undefined;
    // A refusal is the model's answer to this harness, so it is graded, not retried.
    const refused = !apiError && message.subtype === 'success' && message.stop_reason === 'refusal';
    if (!refused && (apiError || message.subtype === 'error_during_execution' || (message.subtype === 'success' && message.is_error))) {
      const detail = message.subtype === 'success' ? message.result : message.errors.join('; ');
      throw new InfraError(`API error${apiError ? ` ${apiError}` : ''}: ${detail ?? 'unknown'}`);
    }
    const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    for (const m of Object.values(message.modelUsage)) {
      usage.input += m.inputTokens;
      usage.output += m.outputTokens;
      usage.cacheRead += m.cacheReadInputTokens;
      usage.cacheWrite += m.cacheCreationInputTokens;
    }
    return {
      status: refused ? 'refused' : message.subtype,
      output: !refused && message.subtype === 'success' ? message.structured_output : undefined,
      costUsd: message.total_cost_usd, durationMs: message.duration_ms, numTurns: message.num_turns,
      sessionId: message.session_id, usage, modelUsage: message.modelUsage,
    };
  };
}

export const callAgent: CallAgent = makeCallAgent(query);
