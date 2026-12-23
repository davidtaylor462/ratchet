import type { CallAgent } from '../core/agent.js';
import { loadManifest } from '../core/harness-loader.js';
import { runTask, type Deps } from '../core/runner.js';
import { evalCaseSchema, type Assertion, type Task } from '../core/schemas.js';
import { compileCase } from './eval-compiler.js';
import { grade } from './grader.js';

export type SeedTask = { task: Task; assertions: Assertion[]; expected: string };

/** Runs the benchmark as live tickets and turns every wrong answer into a test. */
export async function seedBenchmark(deps: Deps, tasks: SeedTask[], opts: { maxUsd: number; log: (line: string) => void }) {
  let costUsd = 0;
  const call: CallAgent = async (req) => {
    const answer = await deps.call(req);
    costUsd += answer.costUsd;
    return answer;
  };
  const metered = { ...deps, call };
  const { judge } = loadManifest(deps.root);
  let ran = 0;
  let wrong = 0;

  for (const { task, assertions, expected } of tasks) {
    if (costUsd >= opts.maxUsd) {
      opts.log(`Stopped: spending cap of $${opts.maxUsd} reached.`);
      return { ran, wrong, costUsd, stopped: true };
    }
    const run = await runTask(metered, task, { kind: 'live' });
    ran++;
    // Only the assertions are used here, so no judge call is made.
    const check = evalCaseSchema.parse({
      schemaVersion: 1, id: 'seed-check', split: 'gate', status: 'active', source: { kind: 'seed', runId: run.id, note: expected },
      input: task, world: JSON.parse(run.inputJson).world, assertions, rubric: [],
    });
    const { passed, detail } = await grade(check, run, { call, ...judge });
    opts.log(`${passed ? 'ok  ' : 'FAIL'} ${task.ticketId} ${run.id} $${run.costUsd!.toFixed(4)} ${passed ? '' : detail.filter((d) => !d.ok).map((d) => d.check).join('; ')}`);
    if (passed) continue;
    wrong++;
    try {
      const { caseId, split } = await compileCase(metered, run.id, expected);
      opts.log(`     added ${caseId} (${split})`);
    } catch (error) {
      opts.log(`     no test written: ${(error as Error).message}`);
    }
  }
  return { ran, wrong, costUsd, stopped: false };
}
