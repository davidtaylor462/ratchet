import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { callAgent } from '../src/core/agent.js';
import { openStore } from '../src/db/store.js';
import { seedBenchmark, type SeedTask } from '../src/evolution/seed.js';

/** Costs real money. Stops before the next ticket once --max-usd (default 20) is spent. */
async function main() {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('Set ANTHROPIC_API_KEY first.');
  const { values } = parseArgs({ options: { 'max-usd': { type: 'string', default: '20' } } });
  const maxUsd = Number(values['max-usd']);
  if (!(maxUsd > 0)) throw new Error('--max-usd must be a positive number.');
  const root = process.cwd();
  const deps = { root, store: openStore(join(root, 'data/ratchet.db')), call: callAgent };
  const tasks = JSON.parse(readFileSync(join(root, 'scripts/seed-tasks.json'), 'utf8')) as SeedTask[];

  const { ran, wrong, costUsd } = await seedBenchmark(deps, tasks, { maxUsd, log: console.log });
  console.log(`\n${wrong}/${ran} wrong. Spent $${costUsd.toFixed(2)}.`);
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
