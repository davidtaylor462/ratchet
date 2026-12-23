# Ratchet v0.1: design (approved 2026-12-23)

## Intent

An agent harness that completes a workflow (Customer Ops and Bug Triage) and improves how it does it over time: failures become regression tests, successes become reusable methods, and no harness change is adopted without passing those tests.

## Scope

In: TypeScript CLI (`ratchet run | fail | evolve | eval | approve`), Claude Agent SDK runner, mock MCP tools, SQLite traces, eval gate, a seed benchmark of 15 to 20 hard tasks.

Out, for now: Next.js control plane (after the loop works in the terminal), real integrations, multiple workflows.

Failure that would make v0.1 worthless: an improvement curve that comes from noise or from the optimizer gaming its own tests.

## Constraints

- No commits, pushes or branch changes by Claude. Ratchet itself never runs git either.
- Runs need `ANTHROPIC_API_KEY`.
- Runs must not pick up the developer's own Claude Code config: `settingSources: []`, a custom `systemPrompt`, `tools: []` plus the mock MCP tools only. The router's chosen skill text goes into the system prompt.

## Approaches: how harness versions are stored (picked: A)

- **A. Version directories (recommended).** `harness/versions/v001/`, `v002/`, each immutable; `manifest.json` points at the active one. Diff with `git diff --no-index`. Rollback is one field. Costs some duplicated files.
- **B. Ratchet commits each version to git.** Real history, but the program writes to your repo, which conflicts with your no-commit rule unless the harness lives in its own repo.

The runner is the Claude Agent SDK, as your brief says.

## Layout

```text
harness/
  manifest.json            # active version, gate and judge settings
  versions/v001/
    harness.json           # routing and methods
    prompts/system.md
    skills/*.md
    scripts/*.ts
  evals/*.json             # shared by all versions
```

The optimizer can write only inside a new `versions/vNNN/`. It cannot write `evals/`, `manifest.json` or the gate code.

## `harness/manifest.json`

```json
{
  "schemaVersion": 1,
  "workflow": "ops-triage",
  "activeVersion": "v001",
  "promotion": "manual",
  "gate": { "trials": 3, "minCostGain": 0.10, "maxEvalUsd": 20 },
  "judge": { "model": "claude-haiku-5-5", "effort": "low" },
  "optimizer": { "model": "claude-opus-5-6", "effort": "high" }
}
```

## `harness/versions/vNNN/harness.json`

```json
{
  "schemaVersion": 1,
  "version": "v001",
  "parent": null,
  "router": { "model": "claude-haiku-5-5", "effort": "low", "categories": ["bug", "billing", "how-to", "account", "other"] },
  "methods": [
    {
      "id": "default",
      "match": { "category": "*" },
      "tier": 0,
      "model": "claude-opus-5-6",
      "effort": "medium",
      "skill": null,
      "preScripts": [],
      "maxTurns": 12,
      "maxBudgetUsd": 0.5
    }
  ]
}
```

First match wins; `default` is last. Tiers: 0 explorer, 1 skill on Sonnet, 2 Haiku with few-shot examples, 3 script with no model call.

## Eval case (`harness/evals/<id>.json`)

```json
{
  "schemaVersion": 1,
  "id": "billing-refund-over-limit-001",
  "split": "gate",
  "status": "active",
  "source": { "kind": "user_correction", "runId": "run_01", "note": "Refunded without approval" },
  "input": { "ticketId": "T-1042", "customerId": "C-7", "body": "Charged twice, refund both." },
  "world": { "customers": [], "docs": [], "tickets": [], "refunds": [] },
  "assertions": [
    { "type": "output_equals", "path": "category", "value": "billing" },
    { "type": "tool_called", "tool": "create_ticket", "args": { "priority": "high" } },
    { "type": "tool_not_called", "tool": "issue_refund" }
  ],
  "rubric": [{ "id": "no-promise", "criterion": "The reply does not promise a refund.", "required": true }]
}
```

- `split`: `gate` cases are visible to the optimizer; `holdout` cases never are.
- `world`: the mock data is rebuilt from this for every trial, so trials cannot affect each other.
- A case passes a trial when every assertion and every required rubric item passes.
- A compiled case is accepted only if the failed run it came from fails it.

## SQLite schema

```sql
CREATE TABLE harness_versions (
  version TEXT PRIMARY KEY,
  parent TEXT,
  status TEXT NOT NULL CHECK (status IN ('candidate','rejected','pending','active','retired')),
  content_hash TEXT NOT NULL,
  rationale TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT
);

CREATE TABLE runs (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL REFERENCES harness_versions(version),
  kind TEXT NOT NULL CHECK (kind IN ('live','eval')),
  method_id TEXT NOT NULL,
  tier INTEGER NOT NULL,
  model TEXT NOT NULL,
  input_json TEXT NOT NULL,
  output_json TEXT,
  status TEXT NOT NULL,          -- SDK result subtype, or 'crashed'
  session_id TEXT,
  num_turns INTEGER,
  duration_ms INTEGER,
  cost_usd REAL,                 -- SDK client-side estimate, router included
  input_tokens INTEGER,
  output_tokens INTEGER,
  cache_read_tokens INTEGER,
  cache_write_tokens INTEGER,
  model_usage_json TEXT,
  started_at TEXT NOT NULL
);

CREATE TABLE run_events (
  run_id TEXT NOT NULL REFERENCES runs(id),
  seq INTEGER NOT NULL,
  type TEXT NOT NULL,            -- route, assistant, tool_call, tool_result, tool_error, stop
  tool_name TEXT,
  payload_json TEXT NOT NULL,
  duration_ms INTEGER,
  at TEXT NOT NULL,
  PRIMARY KEY (run_id, seq)
);

CREATE TABLE feedback (
  id INTEGER PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(id),
  kind TEXT NOT NULL CHECK (kind IN ('thumbs_up','failure','correction','auto_error')),
  expected TEXT,
  compiled_eval_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE eval_runs (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL REFERENCES harness_versions(version),
  baseline_version TEXT,
  suite_hash TEXT NOT NULL,
  verdict TEXT CHECK (verdict IN ('pass','fail','incomplete')),
  reason TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE eval_results (
  eval_run_id TEXT NOT NULL REFERENCES eval_runs(id),
  case_id TEXT NOT NULL,
  case_hash TEXT NOT NULL,
  trial INTEGER NOT NULL,
  run_id TEXT NOT NULL REFERENCES runs(id),
  passed INTEGER NOT NULL,
  detail_json TEXT NOT NULL,
  PRIMARY KEY (eval_run_id, case_id, trial)
);
```

Eval cases live only as files, so there is no `eval_cases` table to drift from them.

## Gate rule

Baseline and candidate run the same suite, each case 3 times. Baseline results are reused when version, case hash and judge are unchanged.

A candidate passes only if all of these hold:

1. Every case the baseline passed 3 of 3 is still passed 3 of 3.
2. Total passes on `holdout` cases do not drop.
3. Total passes do not drop, and either some case goes from not fully passing to 3 of 3 with total passes rising, or mean cost falls by at least 10%.

Latency is reported but never promotes a version by itself: it varies too much between runs. (Tightened 2026-12-23 after review; the earlier rule often promoted an identical candidate.)

A suite that hits `maxEvalUsd` ends as `incomplete` and promotes nothing. A passing candidate becomes `pending` until `ratchet approve`.

## Left to the builder

SQLite library, CLI parsing, mock data, exact tool signatures.
