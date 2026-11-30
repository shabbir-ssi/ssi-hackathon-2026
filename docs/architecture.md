# Architecture

One Next.js app on Vercel. The browser checks that an upload is a CSV file, parses it and sends a compact
canonical dataset. A durable Vercel Workflow runs the audit; Ask runs inside its own request. A framework-free
TypeScript engine does every calculation. Ten Claude agents (Vercel AI SDK through the LiteLLM gateway)
read, explain, challenge and answer questions; System 1 asks five kinds of typed question during the audit, answered first by TypeSafe's Jev and by
Claude's typed judge when Jev is unsure or unavailable. Supabase Postgres stores everything. The binding detail
is in the spec: architecture §5.1, agents §5.2, flows §5.3, System 1 §5.10.

```mermaid
flowchart TD
  B["Browser · Next.js UI<br/>CSV check · parse + compress file"] -->|"canonical dataset (gzip)"| API["Route Handlers"]
  API -->|"start run"| WF["Vercel Workflow<br/>durable audit"]
  API -->|"Ask runs inside the request"| ASK["Ask flow"]
  WF --> ENG["Engine (TypeScript)<br/>profile · every check · verify · cube · analysis · grounding"]
  ASK --> ENG
  WF --> AI["AI layer (server only)<br/>budget hold · limits · step records · typed-question judge"]
  ASK --> AI
  AI -->|"OpenAI-compatible · ≤ 4 calls per run at once"| GW["LiteLLM gateway<br/>Claude Haiku · Claude Sonnet"]
  AI -->|"direct HTTPS fetch · ≤ 8 per run at once"| JEV["TypeSafe Jev API<br/>jev-1.14.0"]
  ASK --> SQL["SQLite sandbox<br/>node:sqlite in a child process"]
  WF <--> DB[("Supabase Postgres")]
  API <--> DB
  CRON["Vercel Cron (daily)"] --> DB
```

The engine and the SQL sandbox are the only parts that read rows. Models receive the data card, the column profile, cube slices of
at most 50 rows and at most 5 masked samples per column; Jev receives less (headers, types, filled share and
distinct count in words, masked samples of unmasked columns, at most 20 lines of code's facts; never a
question). In Ask, the SQL a model writes runs on every row inside the sandbox; the model never sees the rows,
only masked samples, and code fills the answer's numbers from the result.

## Layers

| Layer         | Path             | Rule                                                                                           |
| ------------- | ---------------- | ---------------------------------------------------------------------------------------------- |
| Pages and API | `src/app`        | Thin: validate input, call a server module, shape the response                                 |
| UI components | `src/components` | Primitives in `ui/`; feature components compose them; charts are hand-made SVG                 |
| Engine        | `src/engine`     | Pure TypeScript; no React, Next or Node-only APIs; deterministic                               |
| Domain packs  | `src/packs`      | `ledger`, `sales-orders`, `hr`, `generic`: roles, checks, fixed-formula metrics                |
| Server        | `src/server`     | AI layer, System 1, agents, workflows, SQL sandbox, budget, guards, cache, session, stream, db |
| Shared        | `src/lib`        | Env, errors, formatting, ids, logging, product copy                                            |

Dependencies point one way: `app` → `server` → `engine`/`packs` → `lib`. The engine never imports from `server`.

## The audit, stage by stage

Work that does not depend on other work starts at the same time (spec §5.3).

| Stage | What runs                                                                                                                                                                                                                                                            |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Code parses and profiles the file, masks personal values and builds the data card and column briefs                                                                                                                                                                  |
| 2     | System 1: the domain first pick, then one request per column (what it measures, its roles, instruction-like text); the typed judge answers what Jev leaves unsure, in up to 4 calls at once                                                                          |
| 3     | Every code check on every eligible column ∥ the fact book (code), then the AI analyst (Sonnet) ∥ the cube architect (Haiku), then code's checks and build of each cube, one Sonnet redo of the rejected cubes, the `by_time` cube and HR's `headcount_by_month` cube |
| 4     | Code verifies the AI's findings and roles; the verdict's pack runs on the columns the analyst named for its roles, each check and metric that has its columns; the outcome checks run; coverage is closed                                                            |
| 5     | Three interpreters ∥ System 1 applicability labels, then the Skeptic (confirm votes and a Sonnet tie-break when needed) ∥ the analysis block                                                                                                                         |
| 6     | Reporter (Haiku) → grounding → System 1 claim check on each sentence of the grounded draft; one Sonnet rewrite, then a summary written by code                                                                                                                       |

The audit never pauses and never asks for the domain: the AI analyst's verdict decides. There are no column
requirements: the AI reads whatever columns exist, and each pack check and metric runs when the columns it reads
are mapped (from the analyst's pack roles, System 1's readings or the header rules) and is otherwise listed as not
run with the reason. The analyst's one call also returns an analysis, insights and data trends, each item citing
the fact book code built before the call, and the three questions Ask offers. Only the spending cap,
an invalid file or a database failure stops a run; every AI failure costs a result, not the run.

Every step row (events, model calls, System 1 requests) is written without the audit waiting for it, and all of
them are awaited before the run is marked done or failed (spec §9 #73). The live stream
(`/api/runs/[id]/stream`) sends events in sequence order only, closes after 50 s and the browser reconnects
with `Last-Event-ID`.

## Ask

The Ask panel offers the AI analyst's three questions; a question that gets no answer stays in the list as a card
with its reason. One AI key answers, and its only rule is the file itself: a question that needs information
from outside the file is declined politely, and everything else (totals, rankings, row listings, a named person)
is answered from the rows.

1. **Cache.** An `answered` reply to the same normalised question on the same upload is served from the answer
   cache, keyed by the deployed commit (`VERCEL_GIT_COMMIT_SHA`), with no model call.
2. **Screen.** Code checks that the question is not empty and fits in 500 characters.
3. **Ask key** (`sql_key`, Claude Haiku, medium effort). It receives the question in a labelled data block, every
   column (name, header, SQLite type, up to 5 masked sample values), the data card, the column roles the audit
   stored (`packMap`) and the pack's audit rules in words (`askPackContext`), and returns one SQLite `SELECT` or
   `{ outside: true, reason }`.
4. **Sandbox.** Code runs the `SELECT` on every row of an in-memory copy, in its own process, read-only, killed
   after 10 s. A query that errors goes back to the Ask key once with the error, and its fixed query runs again.
5. **Answer.** The answer writer words the result in one or two sentences with placeholders that code fills from
   the rows; grounding withholds an untraced number, and then the table is shown with a fixed line. Up to 500
   rows are shown, with "showing N of M" past that.

The verdict is `answered` (with the SQL and rows), `outside_file` ("That isn't in this file: …") or
`not_answered` (the query still failed after its one fix). Ask writes no `steps` rows; its calls are counted in
the answer's usage. The cube set serves the audit and Data Analysis.

## Agent graph

`src/server/workflows/graph.ts` is the single source for the README diagrams, the in-app Agents panel and the
animated audit flow; a unit test keeps the README in line with it. Nodes have a kind: `system1` (hexagon,
amber), `agent` (rounded, ink blue; `fast` = Haiku, `strong` = Sonnet) or `code` (square, green).

## Cube set (`src/engine/cube`)

- A file gets a set of 1 to 8 cubes, each with a `name` and a `subject`, designed in one cube architect call.
  Code checks and builds each cube on its own; the set is stored by `replaceCubes` in one transaction, and the
  result keeps `cubes { built, dropped }`.
- `grain` lists the columns that identify one row; it must be unique in the data.
- Additivity is enforced, not trusted: levels (balance, headcount) summed across time are rejected, rates and
  averages declared additive are rejected, and semi-additive measures roll up across time by period-end or
  average. Ratios are recomputed from their parts in every cell.
- Every summable measure is tied out against the raw column total, independently of the cube.
- Dimensions over 50 values become top 49 + "Other"; cubes with `privacy` hide groups under 5 people, and every
  HR cube has that floor.
- A date dimension's `timeGrain` (day, week, month, quarter, year) gets every coarser level with its own grouping.
  `rollup.by` builds a cube one level up (orders from order lines, with `line_count`). `count_distinct` measures
  are non-additive and recomputed in every cell.
- The cube architect designs on Haiku; only the cubes code rejects go back, once, to Sonnet with code's reasons, and
  a cube still failing is dropped with its reason while the rest stand. Code adds a `by_time` cube when no cube
  groups by the file's date column, and HR's `headcount_by_month` cube.
- `CubeDefinition` gains fields only as optional fields, so cube definitions stored earlier still load.

## AI layer and agents (`src/server`)

- `ai/`: the LiteLLM provider (OpenAI-compatible), `ROLE_CONFIG` (model tier, effort, token limit and timeout
  per role), the price table, the key budget read from the gateway, and the limiter (≤ 4 calls at once per run,
  `Retry-After`-aware retries on 429).
- `system1/`: the request builder with the §5.10 question specs, the Jev client (built-in `fetch`, 1.5 s
  timeout, ≤ 8 at once per run), the band function, and the judge (Jev first, then the typed judge on the same
  request, the same schema and the same bands). `SYSTEM1_MODE=off` or a missing `TYPESAFE_API_KEY` sends every
  typed question to the typed judge.
- `agents/`: one file per agent, a Zod output schema and a fixed prompt. File content and questions only ever
  appear inside `<data>` blocks, after the shared safety rules.
- `workflows/`: the audit pipeline (`audit-prepare.ts` → `audit-review.ts`, wrapped by `audit.ts` as one durable,
  non-retrying step; ADR 0002; step rows by `audit-recorder.ts`), the Ask pipeline (`ask.ts`, with
  `ask-context.ts` for cache, admission and settlement, and `ask-rules.ts` for the audit rules in words), domain decisions and the agent graph.
- `budget/`, `guards/`, `session/`, `cache/`, `sql/`: the global stop and the System 1 stop, per-run caps,
  quotas and the question screen (empty and length), the visitor hash quotas count against (no sign-in), answer and sample reuse,
  and the SQL sandbox (ADR 0003).

Every Claude call goes through `createCaller`: a budget hold before the call, structured output validated
against the agent's schema, a 20,000-token limit in and out, retries only after an invalid or cut-off reply (a
Haiku role gets Haiku, Haiku, then Sonnet), and a `steps` row per attempt with model, tokens, cost and time.
