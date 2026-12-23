import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { versionDiff } from '../core/diff.js';
import { loadAllCases, loadCases, loadManifest, loadVersion, versionDir } from '../core/harness-loader.js';
import type { Deps } from '../core/runner.js';
import { VERSION_RE } from '../core/schemas.js';
import { unapprovedScripts } from '../core/scripts.js';
import { passedCurrentSuite, storedScores, totals, type CaseScore } from '../evolution/eval-gate.js';

type Read = Pick<Deps, 'root' | 'store'>;

/** Scores of several versions over the tests that every one of them has been fully scored on. */
function comparable(deps: Read, versions: string[]) {
  const { trials } = loadManifest(deps.root).gate;
  const cases = loadCases(deps.root);
  const scores = versions.map((v) => storedScores(deps, v, cases));
  const shared = new Set(cases.map((c) => c.id).filter((id) => scores.every((s) => s.find((x) => x.caseId === id)!.trials === trials)));
  const only = (s: CaseScore[]) => totals(s.filter((x) => shared.has(x.caseId)));
  return { totals: scores.map(only), comparedCases: shared.size, totalCases: cases.length };
}

/** The active version and its ancestors, oldest first. */
function lineage(root: string): string[] {
  const chain: string[] = [];
  let version: string | null = loadManifest(root).activeVersion;
  while (version && !chain.includes(version)) {
    chain.unshift(version);
    version = loadVersion(root, version).config.parent;
  }
  return chain;
}

export function overview(deps: Read, simulated: boolean) {
  const { root, store } = deps;
  const line = lineage(root);
  const scored = comparable(deps, line);
  const runs = store.listRuns({ kind: 'live' });
  const flagged = new Set(store.listFeedback().filter((f) => f.kind !== 'thumbs_up').map((f) => f.runId));
  const cases = loadCases(root);
  return {
    simulated,
    activeVersion: loadManifest(root).activeVersion,
    counts: {
      runs: runs.length,
      flagged: runs.filter((r) => flagged.has(r.id)).length,
      gateCases: cases.filter((c) => c.split === 'gate').length,
      holdoutCases: cases.filter((c) => c.split === 'holdout').length,
      // A version built on one that is no longer active cannot be approved, so it is not waiting for anyone.
      pending: versionNames(root).map((v) => store.getVersion(v)).filter((r) => r?.status === 'pending' && r.parent === loadManifest(root).activeVersion).length,
    },
    comparedCases: scored.comparedCases,
    totalCases: scored.totalCases,
    curve: scored.comparedCases ? line.map((version, i) => ({ version, ...scored.totals[i]! })) : [],
  };
}

export function listLiveRuns({ store }: Read) {
  const feedback = store.listFeedback();
  return store.listRuns({ kind: 'live' }).slice(-200).reverse().map((r) => ({
    ...r,
    ticket: JSON.parse(r.inputJson).task.body as string,
    feedback: feedback.filter((f) => f.runId === r.id).map((f) => f.kind),
  }));
}

export function runDetail({ store }: Read, id: string) {
  const found = store.getRun(id);
  if (!found) return undefined;
  return {
    run: found.run,
    task: JSON.parse(found.run.inputJson).task,
    output: found.run.outputJson ? JSON.parse(found.run.outputJson) : null,
    events: found.events,
    feedback: store.listFeedback(id),
  };
}

export const listCases = ({ root }: Read) => loadAllCases(root).map(({ world: _world, ...c }) => c);

const versionNames = (root: string) => readdirSync(join(root, 'harness/versions')).filter((v) => VERSION_RE.test(v)).sort();

function diff(root: string, from: string, to: string): { diff: string; diffProblem: string | null } {
  try {
    return { diff: versionDiff(root, from, to), diffProblem: null };
  } catch (error) {
    return { diff: '', diffProblem: (error as Error).message };
  }
}

export function listVersions(deps: Read) {
  const { root, store } = deps;
  const { activeVersion } = loadManifest(root);
  return versionNames(root).map((version) => {
    const row = store.getVersion(version);
    let parent: string | null;
    try {
      parent = loadVersion(root, version).config.parent;
    } catch (error) {
      return { version, status: 'invalid', parent: null, rationale: (error as Error).message };
    }
    const comparison = store.lastComparison(version);
    const scored = parent ? comparable(deps, [parent, version]) : null;
    return {
      version,
      parent,
      status: row?.status ?? (version === activeVersion ? 'active' : 'unused'),
      rationale: row?.rationale ?? null,
      verdict: comparison?.verdict ?? null,
      reason: comparison?.reason ?? null,
      comparedWith: comparison?.baselineVersion ?? null,
      evalRunId: comparison?.id ?? null,
      superseded: row?.status === 'pending' && parent !== activeVersion,
      baseline: scored?.comparedCases ? scored.totals[0] : null,
      candidate: scored?.comparedCases ? scored.totals[1] : null,
      comparedCases: scored?.comparedCases ?? 0,
      totalCases: scored?.totalCases ?? 0,
      needsRetest: row?.status === 'pending' && !passedCurrentSuite(deps, version),
      ...(parent ? diff(root, parent, version) : { diff: '', diffProblem: null }),
      // "New" means new next to the active version, which says nothing about versions already behind it.
      scripts: (row?.status === 'retired' ? [] : unapprovedScripts(root, version)).map((path) => ({ path, source: readFileSync(join(versionDir(root, version), path), 'utf8') })),
    };
  });
}
