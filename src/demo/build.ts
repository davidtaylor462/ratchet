import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadManifest } from '../core/harness-loader.js';
import { runTask } from '../core/runner.js';
import { openStore } from '../db/store.js';
import { approve, runGate } from '../evolution/eval-gate.js';
import { propose } from '../evolution/optimizer.js';
import { seedBenchmark, type SeedTask } from '../evolution/seed.js';
import { simulatedCall } from './simulated.js';

export const DEMO_MARKER = 'SIMULATED';

/**
 * Builds a throwaway copy of the starting harness in `root` and runs the real loop on it with a
 * simulated model, leaving one promoted, one pending and one rejected version to look at.
 */
export async function createDemo(root: string, repo: string): Promise<void> {
  if (existsSync(join(root, DEMO_MARKER))) return;
  if (existsSync(join(root, 'harness'))) throw new Error(`${root} holds a half-built demo. Delete that folder and try again.`);

  mkdirSync(join(root, 'harness/evals'), { recursive: true });
  const manifest = { ...loadManifest(repo), activeVersion: 'v001' };
  writeFileSync(join(root, 'harness/manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  cpSync(join(repo, 'harness/versions/v001'), join(root, 'harness/versions/v001'), { recursive: true });
  for (const file of readdirSync(join(repo, 'harness/evals')).filter((f) => f.startsWith('seed-'))) {
    cpSync(join(repo, 'harness/evals', file), join(root, 'harness/evals', file));
  }

  const deps = { root, store: openStore(join(root, 'data/ratchet.db')), call: simulatedCall(repo) };
  const tasks = JSON.parse(readFileSync(join(repo, 'scripts/seed-tasks.json'), 'utf8')) as SeedTask[];
  const gate = async () => {
    const { version } = await propose(deps);
    await runGate(deps, { candidate: version, baseline: loadManifest(root).activeVersion, allowScripts: false });
    return version;
  };

  await seedBenchmark(deps, tasks, { maxUsd: Infinity, log: () => {} });
  approve(deps, await gate());
  for (const { task } of tasks.slice(0, 5)) await runTask(deps, task, { kind: 'live' });
  await gate(); // passes, and waits for approval
  await gate(); // a regression, so it is rejected
  writeFileSync(join(root, DEMO_MARKER), 'Everything in this folder was produced by a simulated model.\n');
}
