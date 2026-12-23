import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { callAgent } from '../src/core/agent.js';
import { runTask } from '../src/core/runner.js';
import { evalCaseSchema, type Assertion, type Task } from '../src/core/schemas.js';
import { openStore } from '../src/db/store.js';
import { compileCase } from '../src/evolution/eval-compiler.js';
import { grade } from '../src/evolution/grader.js';
import { loadManifest } from '../src/core/harness-loader.js';

/** Runs the benchmark as live tickets and turns every wrong answer into a test. Costs real money. */
async function main() {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('Set ANTHROPIC_API_KEY first.');
  const root = process.cwd();
  const deps = { root, store: openStore(join(root, 'data/ratchet.db')), call: callAgent };
  const { judge } = loadManifest(root);
  const tasks = JSON.parse(readFileSync(join(root, 'scripts/seed-tasks.json'), 'utf8')) as { task: Task; assertions: Assertion[]; expected: string }[];

  let wrong = 0;
  let cost = 0;
  for (const { task, assertions, expected } of tasks) {
    const run = await runTask(deps, task, { kind: 'live' });
    cost += run.costUsd ?? 0;
    // Only the assertions are used here, so no judge call is made.
    const check = evalCaseSchema.parse({
      schemaVersion: 1, id: 'seed-check', split: 'gate', status: 'active', source: { kind: 'seed', runId: run.id, note: expected },
      input: task, world: JSON.parse(run.inputJson).world, assertions, rubric: [],
    });
    const { passed, detail } = await grade(check, run, { call: callAgent, ...judge });
    console.log(`${passed ? 'ok  ' : 'FAIL'} ${task.ticketId} ${run.id} $${run.costUsd!.toFixed(4)} ${passed ? '' : detail.filter((d) => !d.ok).map((d) => d.check).join('; ')}`);
    if (passed) continue;
    wrong++;
    try {
      const { caseId, split } = await compileCase(deps, run.id, expected);
      console.log(`     added ${caseId} (${split})`);
    } catch (error) {
      console.log(`     no test written: ${(error as Error).message}`);
    }
  }
  console.log(`\n${wrong}/${tasks.length} wrong. Run cost $${cost.toFixed(2)} (excludes writing the tests).`);
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
