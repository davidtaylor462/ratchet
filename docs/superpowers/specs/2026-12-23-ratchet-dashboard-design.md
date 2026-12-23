# Ratchet control plane: design (2026-12-23)

The user asked for this to be built without a design-approval stop. These are the builder's choices.

## What it is

A local web app over the existing loop: see whether the harness is improving, inspect runs, flag a wrong answer, read the tests, and approve a version that passed the gate.

- `src/api/`: a small `node:http` JSON API that calls the same functions as the CLI.
- `web/`: Next.js and Tailwind, its own `package.json`, proxying `/api` to the API.
- `src/demo/`: a simulated model, so everything can be tried with no API key.

`evolve` stays in the CLI: it is slow, spends money and prints scripts for review.

## Honesty rules

- The improvement curve compares the active version and its ancestors **only on tests that every one of them has been scored on**, and says how many that is.
- Demo data lives in `data/demo/`, never in the real harness or database, and every page says it is simulated.

## Safety

The API can spend money and change the active harness, so it listens on 127.0.0.1 only, rejects unknown `Host` and `Origin` headers, accepts writes only as `application/json`, and sends no CORS headers. Trace text is untrusted and is only ever rendered as text.
