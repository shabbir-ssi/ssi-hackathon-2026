# Two-Key Data Auditor

Upload a spreadsheet, CSV, JSON or XML file from finance, sales, HR, projects or anything else. Two-Key audits
it, models it as a data cube, and answers plain-English questions about it. Every finding and every answer is
computed by code along two independent paths and shown with its working.

- **Spec:** [`docs/specs/SPEC-S-0001-two-key-app.md`](docs/specs/SPEC-S-0001-two-key-app.md)
- **Architecture:** [`docs/architecture.md`](docs/architecture.md) · **Security:** [`docs/security.md`](docs/security.md) · **Evals:** [`docs/evals.md`](docs/evals.md) · **Decisions:** [`docs/decisions/`](docs/decisions)

## How it works

1. **The browser** parses and checks the file (signature, size, nesting, zip caps, XXE) and sends only the
   compressed canonical dataset. The original file never leaves the device.
2. **Code** profiles the data, masks personal values and builds a 1–2K-token data card: the only view of the data
   a model ever sees.
3. **Agents** choose the domain, design the cube, plan the audit and propose findings. **Code** builds the cube,
   runs every check, re-runs each proposed finding before showing it, and blocks any number it can't trace.
4. **Ask:** a metric plan on the cube and an independent SQL query in a sandbox answer each question; code
   compares them, and an arbiter runs only when they disagree.

### Audit flow

Agents are rounded (`fast` = Haiku-class, `strong` = Sonnet-class); code steps are square. Generated from
`src/server/workflows/graph.ts`; a unit test fails if this diagram drifts.

```mermaid
flowchart LR
  parse["Parse + safety (browser)"]
  semantic_typer(["Semantic typer · fast"])
  profile["Profiler + data card"]
  domain_classifier(["Domain classifier · fast"])
  cube_architect(["Cube architect · strong"])
  cube_builder["Cube builder + tie-out"]
  orchestrator(["Orchestrator · strong"])
  tools["Catalogue tools"]
  specialist(["Specialists (domain, integrity, formula, statistics) · fast"])
  verifier["Verifier"]
  skeptic(["Skeptic · fast"])
  reporter(["Reporter · strong"])
  grounding["Grounding check"]
  parse --> semantic_typer
  semantic_typer --> profile
  profile --> domain_classifier
  domain_classifier --> cube_architect
  cube_architect --> cube_builder
  cube_builder --> cube_architect
  cube_builder --> orchestrator
  orchestrator --> tools
  tools --> specialist
  specialist --> verifier
  verifier --> skeptic
  skeptic --> reporter
  reporter --> grounding
```

### Ask flow

```mermaid
flowchart LR
  question_guard(["Question guard · fast"])
  linker["Value linker"]
  plan_key(["Key 1: metric plan · fast"])
  sql_key(["Key 2: SQL · fast"])
  comparator["Comparator"]
  arbiter(["Arbiter (only on disagreement) · strong"])
  answer_writer(["Answer writer · fast"])
  question_guard --> linker
  linker --> plan_key
  linker --> sql_key
  plan_key --> comparator
  sql_key --> comparator
  comparator --> arbiter
  comparator --> answer_writer
  arbiter --> answer_writer
```

## Stack

Next.js 16 (App Router, Cache Components) · React 19 · Tailwind CSS 4 · TypeScript (strict) · Vercel AI SDK +
Vercel Workflows · Supabase Postgres (Drizzle) · LiteLLM gateway (Claude Haiku and Sonnet) · Vitest · Playwright.

## Run locally

Requirements: Node 24+, Bun 1.3+, a local Postgres for tests.

```sh
bun install
cp .env.example .env.local        # fill in values; never commit this file
bun run db:migrate                # apply migrations to DATABASE_URL
bun run dev                       # http://localhost:3000
```

## Checks

```sh
bun run check        # typecheck, lint, format, unit tests, duplicate code
bun run evals:ci     # deterministic eval suites (no model calls; also run by `bun run build`)
bun run e2e          # Playwright at 375 px light/dark and desktop (build first)
bun run evals:ai     # live agent evals through the gateway (about $1; on demand)
bun run samples      # rebuild the four pre-run samples with the real models
```

Database tests read `TEST_DATABASE_URL` (a local Postgres), never the real project.

## Deploy (Vercel)

1. Create the Vercel project with **Node.js 24** and connect this repo.
2. Set the environment variables named in `.env.example` (Production and Preview).
3. Run `bun run db:migrate` once against the production `DATABASE_URL` (creates tables, RLS and the budget row).
4. Deploy; check `GET /api/health`, run one audit and one question.

## Data credits

All sample and test data is generated and fictional (`samples/sources/build.py`, `evals/fixtures/`). NIST StRD
reference datasets are public domain.

## Licence

MIT, see [`LICENSE`](LICENSE).
