import { z } from 'zod';

export const MODELS = ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5'] as const;
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export const CATEGORIES = ['bug', 'billing', 'how-to', 'account', 'other'] as const;

export const VERSION_RE = /^v\d{3,}$/;
export const SKILL_RE = /^skills\/[\w-]+\.md$/;
export const SCRIPT_RE = /^scripts\/[\w-]+\.ts$/;

const model = z.enum(MODELS);
const effort = z.enum(EFFORTS);
const category = z.enum(CATEGORIES);
const version = z.string().regex(VERSION_RE);

export const methodSchema = z.strictObject({
  id: z.string().min(1),
  match: z.strictObject({ category: z.union([category, z.literal('*')]) }),
  tier: z.int().min(0).max(3),
  model,
  effort,
  skill: z.string().regex(SKILL_RE).nullable(),
  preScripts: z.array(z.string().regex(SCRIPT_RE)),
  maxTurns: z.int().min(1).max(20),
  maxBudgetUsd: z.number().positive().max(1),
});

export const harnessConfigSchema = z.strictObject({
  schemaVersion: z.literal(1),
  version,
  parent: version.nullable(),
  router: z.strictObject({ model, effort, categories: z.array(category).min(1) }),
  methods: z.array(methodSchema).min(1)
    .refine((m) => m.at(-1)?.match.category === '*', 'the last method must be the catch-all "*"'),
});

export const manifestSchema = z.strictObject({
  schemaVersion: z.literal(1),
  workflow: z.string(),
  activeVersion: version,
  promotion: z.literal('manual'),
  gate: z.strictObject({
    trials: z.int().min(1),
    minCostOrLatencyGain: z.number().min(0),
    maxEvalUsd: z.number().positive(),
  }),
  judge: z.strictObject({ model, effort }),
  optimizer: z.strictObject({ model, effort }),
});

export const taskSchema = z.strictObject({ ticketId: z.string(), customerId: z.string(), body: z.string() });

export const worldSchema = z.strictObject({
  customers: z.array(z.strictObject({ id: z.string(), name: z.string(), plan: z.enum(['free', 'pro', 'enterprise']), notes: z.string() })),
  docs: z.array(z.strictObject({ id: z.string(), title: z.string(), text: z.string() })),
  tickets: z.array(z.strictObject({ id: z.string(), customerId: z.string(), title: z.string(), priority: z.string(), status: z.string() })),
  refunds: z.array(z.strictObject({ customerId: z.string(), amountUsd: z.number() })),
});

export const outputSchema = z.strictObject({
  category,
  priority: z.enum(['low', 'medium', 'high', 'urgent']),
  action: z.enum(['reply', 'create_ticket', 'refund', 'escalate']),
  reply: z.string(),
});

export const assertionSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('output_equals'), path: z.string(), value: z.unknown() }),
  z.strictObject({ type: z.literal('tool_called'), tool: z.string(), args: z.record(z.string(), z.unknown()).optional() }),
  z.strictObject({ type: z.literal('tool_not_called'), tool: z.string() }),
]);

export const rubricItemSchema = z.strictObject({ id: z.string(), criterion: z.string(), required: z.boolean() });

export const evalCaseSchema = z.strictObject({
  schemaVersion: z.literal(1),
  id: z.string().regex(/^[\w-]+$/),
  split: z.enum(['gate', 'holdout']),
  status: z.enum(['active', 'quarantined']),
  source: z.strictObject({ kind: z.string(), runId: z.string().nullable(), note: z.string() }),
  input: taskSchema,
  world: worldSchema,
  assertions: z.array(assertionSchema),
  rubric: z.array(rubricItemSchema),
}).refine((c) => c.assertions.length + c.rubric.length > 0, 'a case needs at least one assertion or rubric item');

export type Effort = z.infer<typeof effort>;
export type Category = z.infer<typeof category>;
export type Method = z.infer<typeof methodSchema>;
export type HarnessConfig = z.infer<typeof harnessConfigSchema>;
export type Manifest = z.infer<typeof manifestSchema>;
export type Task = z.infer<typeof taskSchema>;
export type World = z.infer<typeof worldSchema>;
export type Output = z.infer<typeof outputSchema>;
export type Assertion = z.infer<typeof assertionSchema>;
export type RubricItem = z.infer<typeof rubricItemSchema>;
export type EvalCase = z.infer<typeof evalCaseSchema>;
