import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { createApi } from './api/server.js';
import { callAgent } from './core/agent.js';
import { loadCases, loadManifest, versionDir } from './core/harness-loader.js';
import { runTask } from './core/runner.js';
import { taskSchema } from './core/schemas.js';
import { openStore } from './db/store.js';
import { createDemo } from './demo/build.js';
import { simulatedCall } from './demo/simulated.js';
import { compileCase } from './evolution/eval-compiler.js';
import { approve, assertSuite, runGate } from './evolution/eval-gate.js';
import { propose, unapprovedScripts } from './evolution/optimizer.js';
import { formatGate, printable } from './report.js';

const USAGE = `ratchet run <task.json>
ratchet fail <runId> --expected "what should have happened"
ratchet evolve
ratchet eval [version] [--allow-scripts]
ratchet approve <version>
ratchet serve [--demo] [--port 4310]`;

async function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { 'allow-scripts': { type: 'boolean' }, expected: { type: 'string' }, demo: { type: 'boolean' }, port: { type: 'string', default: '4310' } } });
  const [command, arg] = positionals;
  const root = process.cwd();
  const deps = { root, store: openStore(join(root, 'data/ratchet.db')), call: callAgent };
  const needKey = () => {
    // Without a key the SDK would fall back to the local Claude Code login and spend that plan.
    if (!process.env.ANTHROPIC_API_KEY) throw new Error('Set ANTHROPIC_API_KEY first.');
  };

  if (command === 'serve') {
    let options = { ...deps, modelReady: !!process.env.ANTHROPIC_API_KEY, simulated: false };
    if (values.demo) {
      const demo = join(root, 'data/demo');
      console.log('Preparing the simulated demo...');
      await createDemo(demo, root);
      options = { root: demo, store: openStore(join(demo, 'data/ratchet.db')), call: simulatedCall(root), modelReady: true, simulated: true };
    }
    createApi(options).listen(Number(values.port), '127.0.0.1', () => {
      console.log(`API on http://127.0.0.1:${values.port}${values.demo ? ' (simulated data)' : ''}`);
      console.log('Dashboard: in another terminal, npm run web');
    });
  } else if (command === 'run' && arg) {
    needKey();
    const task = taskSchema.parse(JSON.parse(readFileSync(arg, 'utf8')));
    const run = await runTask(deps, task, { kind: 'live' });
    console.log(`${run.id}  ${run.status}  ${run.methodId}/${run.model}  $${run.costUsd!.toFixed(4)}  ${(run.durationMs! / 1000).toFixed(1)}s`);
    console.log(run.outputJson ? JSON.stringify(JSON.parse(run.outputJson), null, 2) : '(no output)');
  } else if (command === 'fail' && arg && values.expected) {
    needKey();
    const { caseId, split, test } = await compileCase(deps, arg, values.expected);
    console.log(`Added ${caseId} to the ${split} set.`);
    if (test) console.log(`${printable(JSON.stringify(test, null, 2))}\nIf this is not what you meant, edit harness/evals/${caseId}.json.`);
  } else if (command === 'evolve') {
    needKey();
    assertSuite(loadCases(root)); // before paying the optimizer
    const { activeVersion } = loadManifest(root);
    const { version, rationale, hasScripts } = await propose(deps);
    console.log(`${version}: ${printable(rationale)}\n`);
    // git diff --no-index only reads the two folders; it exits 1 when they differ.
    console.log(printable(spawnSync('git', ['diff', '--no-index', '--', versionDir(root, activeVersion), versionDir(root, version)], { encoding: 'utf8' }).stdout));
    if (hasScripts) {
      for (const script of unapprovedScripts(root, version)) {
        console.log(`--- ${script} ---\n${printable(readFileSync(join(versionDir(root, version), script), 'utf8'))}`);
      }
      console.log(`Nothing was run. Read the scripts above, then: ratchet eval ${version} --allow-scripts`);
      return;
    }
    const result = await runGate(deps, { candidate: version, baseline: activeVersion, allowScripts: false });
    console.log(formatGate(result, activeVersion, version));
    if (result.verdict === 'pass') console.log(`To activate it: ratchet approve ${version}`);
    if (result.verdict === 'incomplete') console.log(`To finish: ratchet eval ${version}`);
  } else if (command === 'eval') {
    needKey();
    const { activeVersion } = loadManifest(root);
    const candidate = arg ?? activeVersion;
    const baseline = candidate === activeVersion ? undefined : activeVersion;
    const result = await runGate(deps, { candidate, baseline, allowScripts: values['allow-scripts'] ?? false });
    console.log(formatGate(result, baseline, candidate));
  } else if (command === 'approve' && arg) {
    approve(deps, arg);
    console.log(`${arg} is now active.`);
  } else {
    throw new Error(`Usage:\n${USAGE}`);
  }
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
