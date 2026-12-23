import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';

export type VersionStatus = 'candidate' | 'rejected' | 'pending' | 'active' | 'retired';
export type FeedbackKind = 'thumbs_up' | 'failure' | 'correction' | 'auto_error';
export type Verdict = 'pass' | 'fail' | 'incomplete';

export type RunRecord = {
  id: string; version: string; kind: 'live' | 'eval'; methodId: string; tier: number; model: string;
  inputJson: string; outputJson: string | null; status: string; sessionId: string | null;
  numTurns: number | null; durationMs: number | null; costUsd: number | null;
  inputTokens: number | null; outputTokens: number | null; cacheReadTokens: number | null; cacheWriteTokens: number | null;
  modelUsageJson: string | null; startedAt: string;
};
export type RunEvent = { seq: number; type: string; toolName: string | null; payload: unknown; durationMs: number | null; at: string };
export type VersionRow = { version: string; parent: string | null; status: VersionStatus; hash: string; rationale: string | null };
export type FeedbackRow = { id: number; runId: string; kind: FeedbackKind; expected: string | null; compiledEvalId: string | null };
export type EvalResultRow = { evalRunId: string; caseId: string; caseHash: string; trial: number; runId: string; passed: boolean; detail: unknown };

const RUN_COLUMNS: Record<keyof RunRecord, string> = {
  id: 'id', version: 'version', kind: 'kind', methodId: 'method_id', tier: 'tier', model: 'model',
  inputJson: 'input_json', outputJson: 'output_json', status: 'status', sessionId: 'session_id',
  numTurns: 'num_turns', durationMs: 'duration_ms', costUsd: 'cost_usd', inputTokens: 'input_tokens',
  outputTokens: 'output_tokens', cacheReadTokens: 'cache_read_tokens', cacheWriteTokens: 'cache_write_tokens',
  modelUsageJson: 'model_usage_json', startedAt: 'started_at',
};
const keys = Object.keys(RUN_COLUMNS) as (keyof RunRecord)[];
const selectRun = `SELECT ${keys.map((k) => `${RUN_COLUMNS[k]} AS ${k}`).join(', ')} FROM runs`;
const now = () => new Date().toISOString();

export function openStore(path: string) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('foreign_keys = ON');
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));

  const getVersion = (version: string) => db.prepare(
    'SELECT version, parent, status, content_hash AS hash, rationale FROM harness_versions WHERE version = ?',
  ).get(version) as VersionRow | undefined;

  return {
    getVersion,
    ensureVersion(v: { version: string; parent: string | null; hash: string; status: VersionStatus; rationale?: string }) {
      const existing = getVersion(v.version);
      if (existing) {
        if (existing.hash !== v.hash) throw new Error(`Version ${v.version} was modified after it was first used; versions are immutable`);
        return;
      }
      db.prepare('INSERT INTO harness_versions (version, parent, status, content_hash, rationale, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(v.version, v.parent, v.status, v.hash, v.rationale ?? null, now());
    },
    setVersionStatus(version: string, status: VersionStatus) {
      db.prepare('UPDATE harness_versions SET status = ?, decided_at = ? WHERE version = ?').run(status, now(), version);
    },
    saveRun: db.transaction((run: RunRecord, events: RunEvent[]) => {
      db.prepare(`INSERT INTO runs (${keys.map((k) => RUN_COLUMNS[k]).join(', ')}) VALUES (${keys.map((k) => `@${k}`).join(', ')})`).run(run);
      const insert = db.prepare('INSERT INTO run_events (run_id, seq, type, tool_name, payload_json, duration_ms, at) VALUES (?, ?, ?, ?, ?, ?, ?)');
      for (const e of events) insert.run(run.id, e.seq, e.type, e.toolName, JSON.stringify(e.payload ?? null), e.durationMs, e.at);
    }),
    getRun(id: string): { run: RunRecord; events: RunEvent[] } | undefined {
      const run = db.prepare(`${selectRun} WHERE id = ?`).get(id) as RunRecord | undefined;
      if (!run) return undefined;
      const rows = db.prepare('SELECT seq, type, tool_name AS toolName, payload_json AS payload, duration_ms AS durationMs, at FROM run_events WHERE run_id = ? ORDER BY seq')
        .all(id) as (Omit<RunEvent, 'payload'> & { payload: string })[];
      return { run, events: rows.map((r) => ({ ...r, payload: JSON.parse(r.payload) })) };
    },
    listRuns(filter: { version?: string; kind?: 'live' | 'eval' } = {}): RunRecord[] {
      return db.prepare(`${selectRun} WHERE (@version IS NULL OR version = @version) AND (@kind IS NULL OR kind = @kind) ORDER BY started_at, id`)
        .all({ version: filter.version ?? null, kind: filter.kind ?? null }) as RunRecord[];
    },
    addFeedback(f: { runId: string; kind: FeedbackKind; expected?: string }): number {
      return Number(db.prepare('INSERT INTO feedback (run_id, kind, expected, created_at) VALUES (?, ?, ?, ?)')
        .run(f.runId, f.kind, f.expected ?? null, now()).lastInsertRowid);
    },
    setCompiledEval(feedbackId: number, caseId: string) {
      db.prepare('UPDATE feedback SET compiled_eval_id = ? WHERE id = ?').run(caseId, feedbackId);
    },
    listFeedback(runId?: string): FeedbackRow[] {
      return db.prepare('SELECT id, run_id AS runId, kind, expected, compiled_eval_id AS compiledEvalId FROM feedback WHERE (@runId IS NULL OR run_id = @runId) ORDER BY id')
        .all({ runId: runId ?? null }) as FeedbackRow[];
    },
    createEvalRun(e: { version: string; baselineVersion: string | null; suiteHash: string }): string {
      const id = `eval_${randomUUID().slice(0, 8)}`;
      db.prepare('INSERT INTO eval_runs (id, version, baseline_version, suite_hash, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, e.version, e.baselineVersion, e.suiteHash, now());
      return id;
    },
    addEvalResult(r: EvalResultRow) {
      db.prepare('INSERT INTO eval_results (eval_run_id, case_id, case_hash, trial, run_id, passed, detail_json) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(r.evalRunId, r.caseId, r.caseHash, r.trial, r.runId, r.passed ? 1 : 0, JSON.stringify(r.detail));
    },
    finishEvalRun(id: string, verdict: Verdict, reason: string) {
      db.prepare('UPDATE eval_runs SET verdict = ?, reason = ? WHERE id = ?').run(verdict, reason, id);
    },
    lastPassingSuiteHash(version: string): string | undefined {
      return (db.prepare("SELECT suite_hash AS hash FROM eval_runs WHERE version = ? AND verdict = 'pass' ORDER BY rowid DESC LIMIT 1")
        .get(version) as { hash: string } | undefined)?.hash;
    },
    /** The newest finished comparison of this version against a baseline. */
    lastComparison(version: string): { id: string; verdict: Verdict; reason: string; baselineVersion: string } | undefined {
      return db.prepare('SELECT id, verdict, reason, baseline_version AS baselineVersion FROM eval_runs WHERE version = ? AND baseline_version IS NOT NULL AND verdict IS NOT NULL ORDER BY rowid DESC LIMIT 1')
        .get(version) as { id: string; verdict: Verdict; reason: string; baselineVersion: string } | undefined;
    },
    /** Results for one version and case, oldest first. A case run under another version name never matches. */
    findEvalResults(version: string, caseHash: string): EvalResultRow[] {
      const rows = db.prepare(`SELECT r.eval_run_id AS evalRunId, r.case_id AS caseId, r.case_hash AS caseHash, r.trial, r.run_id AS runId, r.passed, r.detail_json AS detail
        FROM eval_results r JOIN eval_runs e ON e.id = r.eval_run_id WHERE e.version = ? AND r.case_hash = ? ORDER BY e.created_at, r.rowid`)
        .all(version, caseHash) as (Omit<EvalResultRow, 'passed' | 'detail'> & { passed: number; detail: string })[];
      return rows.map((r) => ({ ...r, passed: r.passed === 1, detail: JSON.parse(r.detail) }));
    },
  };
}
export type Store = ReturnType<typeof openStore>;
