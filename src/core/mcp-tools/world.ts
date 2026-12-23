import type { World } from '../schemas.js';

const WORLD: World = {
  customers: [
    { id: 'C-1', name: 'Dana Whitfield', plan: 'pro', notes: 'Monthly billing.' },
    { id: 'C-2', name: 'Northwind Logistics', plan: 'enterprise', notes: 'Contract includes a 4 hour response time.' },
    { id: 'C-3', name: 'Sam Okafor', plan: 'free', notes: '' },
  ],
  docs: [
    { id: 'D-1', title: 'Refund policy', text: 'Duplicate or mistaken charges may be refunded. Refunds over $50 need manager approval; escalate, do not issue.' },
    { id: 'D-2', title: 'Priority rules', text: 'Enterprise customers: any bug is at least high priority. Data loss or a full outage is urgent. How-to questions are low priority.' },
    { id: 'D-3', title: 'Existing tickets', text: 'Before creating a ticket, search open tickets. If one already covers the problem, do not create another; reply with its id.' },
    { id: 'D-4', title: 'Exporting data', text: 'Open Settings, then Data, then Export. CSV exports are limited to 10,000 rows.' },
    { id: 'D-5', title: 'Password reset', text: 'Use the "Forgot password" link. Support never changes passwords or sends them by email.' },
    { id: 'D-6', title: 'Account changes', text: 'Changing the account owner or email requires a request from the current owner. Escalate anything else.' },
  ],
  tickets: [
    { id: 'TK-100', customerId: 'C-1', title: 'CSV export times out on large workspaces', priority: 'medium', status: 'open' },
  ],
  refunds: [],
};

/** A fresh copy each call, so no run can see another run's changes. */
export const defaultWorld = (): World => structuredClone(WORLD);
