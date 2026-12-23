import type { RunEvent, RunRecord } from '../../src/db/store.js';

export const run = (over: Partial<RunRecord> = {}): RunRecord => ({
  id: 'run_1', version: 'v001', kind: 'live', methodId: 'default', tier: 0, model: 'claude-opus-5-6',
  inputJson: '{}', outputJson: null, status: 'success', sessionId: 's', numTurns: 1, durationMs: 100,
  costUsd: 0.01, inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0,
  modelUsageJson: '{}', startedAt: '2026-12-23T00:00:00.000Z', ...over,
});

export const events: RunEvent[] = [
  { seq: 1, type: 'route', toolName: null, payload: { category: 'bug' }, durationMs: null, at: '2026-12-23T00:00:00.000Z' },
  { seq: 2, type: 'tool_call', toolName: 'get_customer', payload: { customerId: 'C-1' }, durationMs: 3, at: '2026-12-23T00:00:01.000Z' },
];
