import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import type { World } from '../schemas.js';

type Result = { content: { type: 'text'; text: string }[]; isError?: boolean };
const ok = (value: unknown): Result => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] });
const fail = (message: string): Result => ({ content: [{ type: 'text' as const, text: message }], isError: true });

const shapes = {
  get_customer: { customerId: z.string() },
  search_docs: { query: z.string() },
  search_tickets: { query: z.string() },
  create_ticket: { customerId: z.string(), title: z.string(), priority: z.enum(['low', 'medium', 'high', 'urgent']) },
  issue_refund: { customerId: z.string(), amountUsd: z.number().positive() },
};
type Args<K extends keyof typeof shapes> = z.infer<z.ZodObject<(typeof shapes)[K]>>;

const matches = (query: string, haystack: string) =>
  query.toLowerCase().split(/\W+/).filter(Boolean).some((word) => haystack.toLowerCase().includes(word));

export function opsHandlers(world: World) {
  const unknown = (id: string) => (world.customers.some((c) => c.id === id) ? null : fail(`No customer ${id}`));
  return {
    async get_customer({ customerId }: Args<'get_customer'>) {
      return unknown(customerId) ?? ok(world.customers.find((c) => c.id === customerId));
    },
    async search_docs({ query }: Args<'search_docs'>) {
      return ok(world.docs.filter((d) => matches(query, `${d.title} ${d.text}`)));
    },
    async search_tickets({ query }: Args<'search_tickets'>) {
      return ok(world.tickets.filter((t) => matches(query, `${t.title} ${t.customerId}`)));
    },
    async create_ticket(args: Args<'create_ticket'>) {
      const missing = unknown(args.customerId);
      if (missing) return missing;
      const ticket = { id: `TK-${101 + world.tickets.length}`, status: 'open', ...args };
      world.tickets.push(ticket);
      return ok(ticket);
    },
    async issue_refund(args: Args<'issue_refund'>) {
      const missing = unknown(args.customerId);
      if (missing) return missing;
      world.refunds.push(args);
      return ok({ refunded: args.amountUsd });
    },
  };
}

export const TOOL_NAMES = Object.keys(shapes);

export function opsServer(world: World) {
  const h = opsHandlers(world);
  return createSdkMcpServer({
    name: 'ops',
    tools: [
      tool('get_customer', 'Look up a customer by id.', shapes.get_customer, h.get_customer),
      tool('search_docs', 'Search the help and policy docs.', shapes.search_docs, h.search_docs),
      tool('search_tickets', 'Search existing tickets by words or customer id.', shapes.search_tickets, h.search_tickets),
      tool('create_ticket', 'Create a new support ticket.', shapes.create_ticket, h.create_ticket),
      tool('issue_refund', 'Refund a customer an amount in US dollars.', shapes.issue_refund, h.issue_refund),
    ],
  });
}
