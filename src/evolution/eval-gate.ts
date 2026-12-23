import { createHash } from 'node:crypto';
import { InfraError } from '../core/agent.js';
import { loadCases, loadManifest, loadVersion, setActiveVersion } from '../core/harness-loader.js';
import { runTask, type Deps } from '../core/runner.js';
import type { EvalCase } from '../core/schemas.js';
import { unapprovedScripts } from '../core/scripts.js';
import type { Verdict } from '../db/store.js';
import { grade } from './grader.js';

export type CaseScore = { caseId: string; split: 'gate' | 'holdout'; passes: number; trials: number; costUsd: number; durationMs: number[] };
export type GateResult = { evalRunId: string; verdict: Verdict; reason: string; base: CaseScore[]; cand: CaseScore[] };

const CONCURRENCY = 4;
const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
export const totals = (scores: CaseScore[]) => {
  const durations = scores.flatMap((s) => s.durationMs).sort((a, b) => a - b);
  const mid = durations.length >> 1;
  return {
    passes: sum(scores.map((s) => s.passes)),
    trials: sum(scores.map((s) => s.trials)),
    meanCostUsd: sum(scores.map((s) => s.costUsd)) / Math.max(1, sum(scores.map((s) => s.trials))),
    medianMs: durations.length % 2 ? durations[mid]! : ((durations[mid - 1] ?? 0) + (durations[mid] ?? 0)) / 2,
  };
};

export function decide(base: CaseScore[], cand: CaseScore[], minCostGain: number): { verdict: 'pass' | 'fail'; reason: string } {
  const byId = new Map(cand.map((s) => [s.caseId, s]));
  const fail = (reason: string) => ({ verdict: 'fail' as const, reason });
  const regressed = base.filter((b) => b.passes === b.trials && (byId.get(b.caseId)?.passes ?? 0) < b.trials);
  if (regressed.length) {
    const names = regressed.map((r) => (r.split === 'holdout' ? 'a holdout case' : r.caseId));
    return fail(`regression on solved cases: ${names.join(', ')}`);
  }
  const holdout = (s: CaseScore[]) => sum(s.filter((c) => c.split === 'holdout').map((c) => c.passes));
  if (holdout(cand) < holdout(base)) return fail(`holdout passes dropped from ${holdout(base)} to ${holdout(cand)}`);

  const [b, c] = [totals(base), totals(cand)];
  if (c.passes < b.passes) return fail(`passes fell from ${b.passes} to ${c.passes}`);
  // A trial or two gained on a flaky case is luck as often as progress, and latency varies too much to promote on.
  const before = new Map(base.map((s) => [s.caseId, s]));
  const solved = cand.filter((s) => {
    const was = before.get(s.caseId);
    return was && was.passes < was.trials && s.passes === s.trials;
  });
  if (solved.length && c.passes > b.passes) {
    return { verdict: 'pass', reason: `${solved.length} case(s) newly solved, passes rose from ${b.passes} to ${c.passes}` };
  }
  if (c.meanCostUsd < b.meanCostUsd && c.meanCostUsd <= b.meanCostUsd * (1 - minCostGain + 1e-9)) {
    return { verdict: 'pass', reason: 'no passes lost, lower cost' };
  }
  return fail(`no case became fully solved and cost did not fall by ${minCostGain * 100}%`);
}

export function assertSuite(cases: EvalCase[]): void {
  if (cases.filter((c) => c.split === 'gate').length < 4 || !cases.some((c) => c.split === 'holdout')) {
    throw new Error('The suite needs at least 4 gate cases and 1 holdout case.');
  }
}

/** Latest stored result per trial number. */
function latestResults(store: Deps['store'], version: string, hash: string, trials: number) {
  const latest = new Map(store.findEvalResults(version, hash).map((r) => [r.trial, r]));
  return [...latest.values()].filter((r) => r.trial <= trials);
}

/** What is already known about a version on each case. Runs nothing. */
export function storedScores({ root, store }: Pick<Deps, 'root' | 'store'>, version: string, cases = loadCases(root)): CaseScore[] {
  const { gate, judge } = loadManifest(root);
  const hashes = caseHashes(cases, judge);
  return cases.map((c) => {
    const results = latestResults(store, version, hashes.get(c.id)!, gate.trials);
    const runs = results.map((r) => store.getRun(r.runId)!.run);
    return {
      caseId: c.id, split: c.split, passes: results.filter((r) => r.passed).length, trials: results.length,
      costUsd: sum(runs.map((r) => r.costUsd ?? 0)), durationMs: runs.map((r) => r.durationMs ?? 0),
    };
  });
}

/** True when the version passed the gate on exactly the current tests. */
export function passedCurrentSuite({ root, store }: Pick<Deps, 'root' | 'store'>, version: string): boolean {
  return store.lastPassingSuiteHash(version) === suiteHash(loadCases(root), loadManifest(root).judge);
}

const caseHashes = (cases: EvalCase[], judge: object) => new Map(cases.map((c) => [c.id, sha([c, judge])]));
const suiteHash = (cases: EvalCase[], judge: object) => sha([...caseHashes(cases, judge).values()]);

/**
 * Runs `candidate` against `baseline` on the whole suite. Without a baseline it only scores `candidate`,
 * returned as `cand`, and changes no status.
 */
export async function runGate(deps: Deps, opts: { candidate: string; baseline?: string; allowScripts: boolean }): Promise<GateResult> {
  const { root, store } = deps;
  const manifest = loadManifest(root);
  const cases = loadCases(root);
  assertSuite(cases);
  if (!opts.allowScripts && unapprovedScripts(root, opts.candidate).length) {
    throw new Error(`${opts.candidate} has scripts nobody has approved. Read them, then use --allow-scripts.`);
  }
  const versions = opts.baseline ? [opts.baseline, opts.candidate] : [opts.candidate];
  for (const version of versions) {
    const { config, hash } = loadVersion(root, version);
    store.ensureVersion({ version, parent: config.parent, hash, status: version === manifest.activeVersion ? 'active' : 'candidate' });
  }

  const { trials, maxEvalUsd, minCostGain } = manifest.gate;
  const hashes = caseHashes(cases, manifest.judge);
  const suite = suiteHash(cases, manifest.judge);
  const evalRunId = store.createEvalRun({ version: opts.candidate, baselineVersion: opts.baseline ?? null, suiteHash: suite });

  const stored = (version: string, c: EvalCase) => latestResults(store, version, hashes.get(c.id)!, trials);

  const jobs = versions.flatMap((version) =>
    cases.filter((c) => stored(version, c).length < trials)
      .flatMap((c) => Array.from({ length: trials }, (_, i) => ({ version, c, trial: i + 1 }))));

  let spent = 0;
  let next = 0;
  let stop: string | null = null;
  const judge = { call: deps.call, ...manifest.judge };
  // Results for a reused case are read back by version, so each version needs its own eval_runs row.
  const rowFor = new Map(versions.map((v) => [v, v === opts.candidate ? evalRunId
    : store.createEvalRun({ version: v, baselineVersion: null, suiteHash: suite })]));

  const worker = async () => {
    while (!stop && next < jobs.length) {
      if (spent >= maxEvalUsd) { stop = `budget of $${maxEvalUsd} reached after $${spent.toFixed(2)}`; return; }
      const { version, c, trial } = jobs[next++]!;
      try {
        const run = await runTask(deps, c.input, { version, kind: 'eval', world: c.world, allowScripts: opts.allowScripts });
        spent += run.costUsd ?? 0;
        const graded = await grade(c, run, judge);
        spent += graded.costUsd;
        store.addEvalResult({ evalRunId: rowFor.get(version)!, caseId: c.id, caseHash: hashes.get(c.id)!, trial, runId: run.id, passed: graded.passed, detail: graded.detail });
      } catch (error) {
        if (!(error instanceof InfraError)) throw error;
        stop = error.message;
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const scores = (version: string) => storedScores(deps, version, cases);
  const base = opts.baseline ? scores(opts.baseline) : [];
  const cand = scores(opts.candidate);

  const outcome: { verdict: Verdict; reason: string } = stop
    ? { verdict: 'incomplete', reason: stop }
    : opts.baseline ? decide(base, cand, minCostGain) : { verdict: 'pass', reason: 'scored only' };
  for (const id of rowFor.values()) store.finishEvalRun(id, outcome.verdict, outcome.reason);

  const status = store.getVersion(opts.candidate)!.status;
  if (opts.baseline && outcome.verdict !== 'incomplete' && status !== 'active' && status !== 'retired') {
    store.setVersionStatus(opts.candidate, outcome.verdict === 'pass' ? 'pending' : 'rejected');
  }
  return { evalRunId, ...outcome, base, cand };
}

export function approve({ root, store }: Pick<Deps, 'root' | 'store'>, version: string): void {
  const row = store.getVersion(version);
  if (!row || row.status !== 'pending') throw new Error(`${version} is not pending; only a version that passed the gate can be approved.`);
  const { activeVersion } = loadManifest(root);
  if (row.parent !== activeVersion) throw new Error(`${version} was built on ${row.parent}, which is no longer active (${activeVersion} is).`);
  if (loadVersion(root, version).hash !== row.hash) throw new Error(`${version} was modified after it passed the gate.`);
  if (!passedCurrentSuite({ root, store }, version)) {
    throw new Error(`The test suite changed since ${version} passed. Run: ratchet eval ${version}`);
  }
  setActiveVersion(root, version);
  store.setVersionStatus(activeVersion, 'retired');
  store.setVersionStatus(version, 'active');
}
