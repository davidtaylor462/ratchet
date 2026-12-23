# ratchet

An agent harness that triages support tickets and improves how it does so. Wrong answers become tests, and a change to the harness is adopted only if it passes them.

## Setup

Needs Node 24 or later.

```bash
npm install
export ANTHROPIC_API_KEY=...
npm test          # no key or network needed
```

## Dashboard

```bash
npm run web:setup                      # once
npm run ratchet -- serve --demo        # terminal 1: API with a simulated model, no key needed
npm run web                            # terminal 2: http://localhost:3000
```

`--demo` builds `data/demo/`, a throwaway copy with one promoted, one pending and one rejected version. Every page says the data is simulated. Delete that folder to start the demo over.

Without `--demo` the dashboard shows your real harness and database. Running a ticket or flagging one then needs `ANTHROPIC_API_KEY` and costs money. `evolve` stays in the terminal.

The API listens on this machine only and has no login, so do not expose it.

## Commands

```bash
npm run ratchet -- run examples/task.json              # handle one ticket
npm run ratchet -- fail <runId> --expected "..."       # turn a wrong answer into a test
npm run ratchet -- evolve                              # propose a new version and test it
npm run ratchet -- eval [version] [--allow-scripts]    # score a version against the active one
npm run ratchet -- approve <version>                   # activate a version that passed
npm run ratchet -- serve [--demo] [--port 4310]        # API for the dashboard
npx tsx scripts/seed-demo.ts [--max-usd 20]            # run the 16-ticket benchmark
```

`run`, `fail`, `evolve`, `eval` and the benchmark call the API and cost money.

## The loop

1. `seed-demo` (or `run`, then `fail`) collects wrong answers as tests in `harness/evals/`.
2. `evolve` writes `harness/versions/vNNN/`, shows the diff, and runs both versions on every test 3 times.
3. A version passes if no solved test regresses, hidden tests and total passes do not get worse, and it either fully solves a test that was not solved before or is at least 10% cheaper. Speed is shown but does not count on its own.
4. `approve` activates it. Nothing is activated automatically.

## Scripts written by the optimizer

A version may answer some tickets with a script instead of a model. `evolve` prints any new script and runs nothing. **Read it** before passing `--allow-scripts`: scripts run with no environment variables and cannot write files, but network access is not blocked.

## Where things are

- `harness/versions/` immutable versions; `harness/manifest.json` names the active one and sets the gate
- `harness/evals/` tests; `"split": "holdout"` tests are never shown to the optimizer
- `data/ratchet.db` runs, traces, feedback and eval results

Eval results are reused for an unchanged version and test, so re-running `eval` does not re-roll them.
