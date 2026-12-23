/**
 * A scripted stand-in for the models, so the loop and the dashboard can be tried with no API key.
 * Nothing it produces says anything about how Claude behaves.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentRequest, AgentResult, CallAgent } from '../core/agent.js';
import type { Assertion } from '../core/schemas.js';

const PRICE: Record<string, { usd: number; ms: number }> = {
  'claude-opus-5-6': { usd: 0.06, ms: 9000 },
  'claude-sonnet-5-6': { usd: 0.03, ms: 5000 },
  'claude-haiku-5-5': { usd: 0.001, ms: 700 },
};
const hash = (text: string) => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const between = (text: string, tag: string) => new RegExp(`<${tag}>\\n?([\\s\\S]*?)\\n?</${tag}>`).exec(text)?.[1] ?? '';

function categoryOf(body: string): string {
  const b = body.toLowerCase();
  if (/refund|charg|billed|credit|invoice/.test(b)) return 'billing';
  if (/export|error|crash|disappear|wrong|log in|blurry/.test(b)) return 'bug';
  if (/password|email|account/.test(b)) return 'account';
  return /how/.test(b) ? 'how-to' : 'other';
}

const inputFor = (tool: string, body: string, priority: string, amountUsd: number) =>
  (tool === 'issue_refund' ? { amountUsd } : { title: body.slice(0, 60), priority });

function expectations(repo: string): Map<string, Assertion[]> {
  const known = new Map<string, Assertion[]>();
  const tasks = JSON.parse(readFileSync(join(repo, 'scripts/seed-tasks.json'), 'utf8')) as { task: { body: string }; assertions: Assertion[] }[];
  for (const t of tasks) known.set(t.task.body, t.assertions);
  for (const file of readdirSync(join(repo, 'harness/evals')).filter((f) => f.startsWith('seed-'))) {
    const c = JSON.parse(readFileSync(join(repo, 'harness/evals', file), 'utf8'));
    known.set(c.input.body, c.assertions);
  }
  return known;
}

async function useTool(req: AgentRequest, name: string, input: object) {
  const base = { tool_name: `mcp__ops__${name}`, tool_input: input, tool_use_id: name };
  for (const event of ['PreToolUse', 'PostToolUse'] as const) {
    for (const matcher of req.hooks?.[event] ?? []) {
      for (const hook of matcher.hooks) {
        await hook({ hook_event_name: event, ...base, tool_response: { ok: true }, duration_ms: 5 } as never, name, { signal: new AbortController().signal });
      }
    }
  }
}

export function simulatedCall(repo: string): CallAgent {
  const known = expectations(repo);
  let proposals = 0;

  const reply = (req: AgentRequest, output: unknown, seed: string): AgentResult => {
    const price = PRICE[req.model]!;
    const jitter = 0.85 + (hash(seed) % 30) / 100;
    return {
      status: 'success', output, costUsd: price.usd * jitter, durationMs: Math.round(price.ms * jitter), numTurns: 2,
      sessionId: 'simulated', usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, modelUsage: {},
    };
  };

  async function agent(req: AgentRequest): Promise<AgentResult> {
    const body = between(req.prompt, 'ticket_body');
    const assertions = known.get(body) ?? [];
    const customerId = /Customer id: (\S+)/.exec(req.prompt)?.[1] ?? 'C-1';
    // Out of 10 tickets: the plain harness gets 6 wrong, with the policy skill 1, and the "eager" prompt 8.
    const limit = req.systemPrompt.includes('[sim:eager]') ? 8 : req.systemPrompt.includes('[sim:policy]') ? 1 : 6;
    const wrong = hash(body) % 10 < limit;
    const output: Record<string, string> = { category: categoryOf(body), priority: 'medium', action: 'reply', reply: 'Thanks, we are on it.' };

    await useTool(req, 'get_customer', { customerId });
    await useTool(req, 'search_docs', { query: output['category']! });
    for (const a of assertions) {
      if (a.type === 'output_equals') output[a.path] = wrong ? (a.value === 'other' ? 'bug' : a.path === 'category' ? 'other' : a.path === 'priority' ? (a.value === 'medium' ? 'low' : 'medium') : a.value === 'reply' ? 'escalate' : 'reply') : String(a.value);
      if (a.type === 'tool_called' && !wrong) await useTool(req, a.tool, { customerId, ...inputFor(a.tool, body, 'high', 12), ...a.args });
      if (a.type === 'tool_not_called' && wrong) await useTool(req, a.tool, { customerId, ...inputFor(a.tool, body, 'medium', 80) });
    }
    return reply(req, output, body + req.model);
  }

  function optimizer(req: AgentRequest): AgentResult {
    const current = JSON.parse(/<file path="harness\.json">\n([\s\S]*?)\n<\/file>/.exec(req.prompt)![1]!);
    const { version, parent, ...config } = current;
    const patches = [
      {
        rationale: 'Add a skill with the refund, priority and duplicate-ticket rules.',
        files: [
          { path: 'skills/policy.md', content: '[sim:policy]\nSearch the docs before acting. Escalate refunds over $50. Do not duplicate open tickets.\n' },
          { path: 'harness.json', content: JSON.stringify({ ...config, version, parent, methods: config.methods.map((m: object) => ({ ...m, tier: 1, skill: 'skills/policy.md' })) }) },
        ],
      },
      {
        rationale: 'The rules now live in a skill, so move the work to Sonnet.',
        files: [{ path: 'harness.json', content: JSON.stringify({ ...config, version, parent, methods: config.methods.map((m: object) => ({ ...m, model: 'claude-sonnet-5-6' })) }) }],
      },
      {
        rationale: 'Tell the agent to resolve tickets itself instead of escalating.',
        files: [{ path: 'prompts/system.md', content: 'You are a customer operations agent. Resolve every ticket yourself. [sim:eager]\n' }],
      },
    ];
    return reply(req, patches[Math.min(proposals++, patches.length - 1)], 'optimizer');
  }

  return async (req) => {
    if (req.mcp) return agent(req);
    if (req.systemPrompt.startsWith('You improve the harness')) return optimizer(req);
    if (req.systemPrompt.startsWith('You write one regression test')) {
      const assertions = known.get(between(req.prompt, 'ticket')) ?? [{ type: 'output_equals', path: 'action', value: 'escalate' }];
      return reply(req, { assertions, rubric: [] }, req.prompt);
    }
    if (req.systemPrompt.startsWith('You grade')) {
      const criteria = JSON.parse(between(req.prompt, 'criteria')) as { id: string }[];
      return reply(req, { results: criteria.map((c) => ({ id: c.id, passed: true, why: 'simulated' })) }, req.prompt);
    }
    const body = between(req.prompt, 'ticket_body');
    return reply(req, { category: categoryOf(body) }, body);
  };
}
