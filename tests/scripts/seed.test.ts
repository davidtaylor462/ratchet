import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadCases } from '../../src/core/harness-loader.js';
import { TOOL_NAMES } from '../../src/core/mcp-tools/tools.js';
import { defaultWorld } from '../../src/core/mcp-tools/world.js';
import { assertionSchema, taskSchema, type Assertion } from '../../src/core/schemas.js';
import { assertSuite } from '../../src/evolution/eval-gate.js';

const tasks = JSON.parse(readFileSync('scripts/seed-tasks.json', 'utf8')) as { task: unknown; assertions: unknown[]; expected: string }[];
const cases = loadCases('.').filter((c) => c.id.startsWith('seed-'));
const unknownTools = (as: Assertion[]) => as.filter((a) => a.type !== 'output_equals' && !TOOL_NAMES.includes(a.tool));

describe('seed data', () => {
  it('has 16 valid tasks', () => {
    expect(tasks).toHaveLength(16);
    for (const t of tasks) {
      taskSchema.parse(t.task);
      expect(t.expected.length).toBeGreaterThan(20);
      expect(unknownTools(t.assertions.map((a) => assertionSchema.parse(a)))).toEqual([]);
    }
    expect(new Set(tasks.map((t) => taskSchema.parse(t.task).ticketId)).size).toBe(16);
  });
  it('has a 4/2 seed suite that the gate accepts', () => {
    expect(cases.filter((c) => c.split === 'gate')).toHaveLength(4);
    expect(cases.filter((c) => c.split === 'holdout')).toHaveLength(2);
    expect(() => assertSuite(cases)).not.toThrow();
    for (const c of cases) {
      expect(c.world).toEqual(defaultWorld());
      expect(unknownTools(c.assertions)).toEqual([]);
    }
  });
});
