# Architecture

One Next.js app on Vercel. The browser parses an uploaded CSV file (the only format accepted, spec §9 #36) into
a compact canonical dataset; durable
Vercel Workflows run the audit and the questions; a framework-free TypeScript engine does every calculation;
agents (Vercel AI SDK through the LiteLLM gateway) plan and explain; Supabase Postgres stores everything.

```mermaid
flowchart LR
  B["Browser<br/>parse + compress CSV"] -->|"canonical dataset (gzip)"| API["Route Handlers"]
  API --> WF["Vercel Workflows"]
  WF --> ENG["Engine<br/>profile · cube · detectors · verify · grounding"]
  WF --> AG["Agents (AI SDK)"]
  AG -->|"OpenAI-compatible"| GW["LiteLLM gateway"]
  WF --> SQL["SQLite sandbox<br/>(child process)"]
  WF <--> DB[("Supabase Postgres")]
  CRON["Vercel Cron (daily)"] --> DB
```

## Layers

| Layer         | Path             | Rule                                                                                     |
| ------------- | ---------------- | ---------------------------------------------------------------------------------------- |
| Pages and API | `src/app`        | Thin: validate input, call a server module, shape the response                           |
| UI components | `src/components` | Primitives in `ui/`; feature components compose them                                     |
| Engine        | `src/engine`     | Pure TypeScript; no React, Next or Node-only APIs; deterministic                         |
| Domain packs  | `src/packs`      | Data only (signals, metrics, checks, cube template, questions) plus small pure functions |
| Server        | `src/server`     | Database, agents, workflows, SQL sandbox, budget, guards, cache, session                 |
| Shared        | `src/lib`        | Env, errors, formatting, ids, logging                                                    |

Dependencies point one way: `app` → `server` → `engine`/`packs` → `lib`. The engine never imports from `server`.

## Flows

The audit and Ask flows, agents and events are defined in spec §5.2–§5.4. The workflow graph in
`src/server/workflows/graph.ts` is the single source for the in-app Agents panel and the diagram below.

The generated audit and Ask diagrams are in the [README](../README.md#flow-charts); a unit test keeps them in
line with `graph.ts`. While an audit runs, the live view (`src/components/result/LiveProgress.tsx`) maps the
streamed step events onto the same 13 stages; the stream (`/api/runs/[id]/stream`) closes after 50 s and the
client reconnects, and the page re-renders every 9 s as a fallback.

## Cube (src/engine/cube)

- `grain` lists the columns that identify one row, comma-separated (`"month, dept"`); it must be unique in the data.
- Additivity is enforced, not trusted: levels (balance, headcount, stock) summed across time are rejected,
  rates and averages declared additive are rejected, and semi-additive measures roll up across time by
  period-end or average. Ratios are recomputed from their parts in every cell.
- Every summable measure is tied out against the raw column total, independently of the cube.
- Dimensions over 50 values become top 49 + "Other"; cubes with `privacy` hide groups under the minimum
  size and the smallest sibling of a lone hidden cell (secondary suppression).
- The architect gets 2 attempts; each rejection's reasons are its feedback.

## Ossie export (src/engine/export/ossie.ts)

Targets Apache Ossie core spec **0.1.1** (the released version; `main` is a 0.3 draft) with the `ANSI_SQL`
dialect. Dimensions are fields, measures and ratio metrics are dataset metrics in portable SQL, and grain,
fact type, additivity, grouping sets and privacy travel in a `two_key` `nonportable_extensions` entry, so the
file round-trips exactly. Source: github.com/apache/ossie `core-spec/spec.yaml`.

## Agents and workflows (src/server)

- `ai/` — the LiteLLM provider (OpenAI-compatible), role → model tier and limits, the price table, and the
  throttle (≤ 4 concurrent calls per run, Retry-After-aware retries on 429).
- `agents/` — one file per agent: a Zod output schema and a fixed prompt. File content only ever appears inside
  `<data>` blocks, after the shared safety rules.
- `workflows/` — the audit pipeline (`audit-prepare.ts` → `audit-review.ts`, wrapped by `audit.ts` as a durable,
  non-retrying step; ADR 0002), the Ask pipeline (`ask.ts`, with `ask-context.ts` for cache, admission and
  settlement), domain decisions and the agent graph used by the README and the Agents panel.
- `budget/`, `guards/`, `session/`, `cache/`, `sql/` — spend stop and per-run caps, quotas and the question
  screen, the visitor hash quotas count against (no sign-in), answer and sample reuse, and the SQL sandbox
  (ADR 0003).

Every model call goes through `createCaller`: structured output, a budget hold before the call, one retry on a
schema failure, then one on the strong model for fast roles; each attempt is saved as a `steps` row.
