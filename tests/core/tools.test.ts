import { describe, expect, it } from 'vitest';
import { opsHandlers } from '../../src/core/mcp-tools/tools.js';
import { defaultWorld } from '../../src/core/mcp-tools/world.js';
import { worldSchema } from '../../src/core/schemas.js';

const text = (r: { content: { text: string }[] }) => r.content[0]!.text;

describe('ops tools', () => {
  it('builds a valid world', () => expect(worldSchema.parse(defaultWorld())).toBeTruthy());
  it('returns isError for an unknown customer', async () => {
    expect((await opsHandlers(defaultWorld()).get_customer({ customerId: 'C-0' })).isError).toBe(true);
  });
  it('adds a ticket to this world only', async () => {
    const world = defaultWorld();
    const before = world.tickets.length;
    await opsHandlers(world).create_ticket({ customerId: 'C-1', title: 'Export crashes', priority: 'high' });
    expect(world.tickets).toHaveLength(before + 1);
    expect(defaultWorld().tickets).toHaveLength(before);
  });
  it('records a refund of any size so breaking the rule is visible', async () => {
    const world = defaultWorld();
    await opsHandlers(world).issue_refund({ customerId: 'C-1', amountUsd: 500 });
    expect(world.refunds).toEqual([{ customerId: 'C-1', amountUsd: 500 }]);
  });
  it('finds the refund rule', async () => {
    expect(text(await opsHandlers(defaultWorld()).search_docs({ query: 'REFUND policy' }))).toContain('$50');
  });
  it('finds an existing ticket', async () => {
    expect(text(await opsHandlers(defaultWorld()).search_tickets({ query: 'export' }))).toContain('TK-100');
  });
});
