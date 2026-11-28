# Two-Key Data Auditor

**Find what's wrong with a business CSV file, and ask it questions you can trust.**

Upload a ledger, invoice list, sales export, HR list or timesheet as a CSV file (only CSV is accepted: save a
sheet as CSV first). Two-Key audits it
for errors and risks, models it as a data cube, and answers plain-English questions about it. AI agents plan
the work, but **every number is computed by code**, and every answer is worked out **two independent ways**
and compared before you see it. Each finding comes with its method, the exact lines and the proof alongside.
Personal data is masked, files are parsed in your browser, and everything is deleted after 72 hours.

| | |
|---|---|
| **Live** | [https://twokey-auditor.vercel.app/](https://twokey-auditor.vercel.app/): no sign-in; open a sample or upload a file |
| **Spec** | [`docs/specs/SPEC-S-0001-two-key-app.md`](docs/specs/SPEC-S-0001-two-key-app.md) (also served by the app at `/spec`) |
| **More docs** | [Architecture](docs/architecture.md) · [Security](docs/security.md) · [Evals](docs/evals.md) · [Decisions](docs/decisions) |
| **Stack** | Next.js 16 · React 19 · Tailwind 4 · TypeScript · Vercel AI SDK + Workflows · Supabase Postgres · LiteLLM (Claude Haiku and Sonnet) |

---

## Contents

1. [Why two keys?](#why-two-keys)
2. [Agent orchestration](#agent-orchestration)
3. [Main features](#main-features)
4. [How it works](#how-it-works)
5. [Architecture](#architecture)
6. [Flow charts](#flow-charts)
7. [The agents](#the-agents)
8. [Domain packs](#domain-packs)
9. [Safety, privacy and cost](#safety-privacy-and-cost)
10. [Run it locally](#run-it-locally)
11. [Checks and tests](#checks-and-tests)
12. [Deploy](#deploy-vercel)
13. [Project layout](#project-layout)

---

## Why two keys?

A general AI assistant asked "what's our total spend with the top vendor?" may compute the number, or may guess
it. You can't tell which. Two-Key never lets a model produce a number:

- **Key 1** — an agent picks a metric, groups and filters from a fixed catalogue; **code** computes it from the cube.
- **Key 2** — a separate agent writes one SQL query without seeing key 1; a **sandbox** runs it on a copy of the data.
- **Code compares them.** If they agree, the answer is marked *verified by two keys*. If not, an arbiter picks the
  verified result or asks you — it never invents a third number.

The same idea runs through the audit: agents **propose** findings by naming a check, and code **re-runs** that
exact check before anything is shown. Rejected proposals stay visible, struck through, with the reason.

## Agent orchestration

Twelve agents with distinct roles hand work to each other inside one durable **Vercel Workflow**. The workflow
(our code) runs every handoff, and between any two agents **code checks the work** before it moves on. Agents
also check each other: the skeptic challenges the findings, and the arbiter settles the two keys.

```mermaid
flowchart LR
  subgraph WF["Vercel Workflow: runs every handoff (durable, code)"]
    direction LR
    T(["Semantic typer"]) -->|"column meanings"| M["Mask kept on<br/>personal columns"]
    C(["Domain classifier"]) -->|"first pick"| M
    M --> A(["Cube architect"])
    A -->|"cube design"| B["Build + tie-out"]
    B -.->|"rejected, with reasons<br/>(2 attempts)"| A
    M --> K["Code runs every<br/>catalogue check"]
    M --> N(["AI analyst"])
    N -->|"domain, roles,<br/>findings, notes"| V["Verifier runs each<br/>check: tick or reason"]
    K -->|"flagged checks"| V
    B --> V
    V --> S(["Specialists ×3<br/>interpret"])
    V --> X(["Skeptic"])
    S -->|"meaning + fix"| P(["Reporter"])
    X -->|"lower or reject only"| P
    P -->|"text with placeholders"| G["Grounding fills<br/>every number"]
    G -.->|"untraced number:<br/>1 retry, then withheld"| P
  end
```

Rounded boxes are agents (Vercel AI SDK calls); square boxes are code. Code plans and runs every check, so no
model decides whether a check runs. The **AI analyst** leads with its reading of the file (the domain, the
column roles, what looks wrong) and everything it says is shown: code runs the check it names and adds a tick
when the check confirms it. The code checks, the AI analyst and the cube design start together. Ask follows the same pattern: question guard → two keys in parallel →
comparator → arbiter only when they disagree → answer writer → grounding. Every handoff is visible in the app:
the animated flow on each result and the Agents tab list each step's model, time, tokens, cost and retries.

## Main features

| Feature | What you get |
|---|---|
| **Automatic audit** | Data quality, export forensics (error cells such as `#REF!`, IDs turned into dates, totals that don't tie out, exports cut off at a spreadsheet's row limit), statistics and your domain's standard checks — each re-run by code before it's shown |
| **A real data cube** | Kimball grain, facts and dimensions with correct additivity (headcount is never summed across months), ratios rebuilt from their parts, every total tied out to the raw data; exports as an Apache Ossie semantic model |
| **Ask in plain English** | Numbers, rankings, trends (Mann-Kendall, Theil–Sen, Pettitt) and comparisons, answered by two independent keys; honest "not answerable from this file" or "did you mean…?" when that's the truth |
| **Eight domain packs** | General ledger, payables, receivables, sales orders, sales pipeline, HR, projects & timesheets, and generic |
| **Live audit view** | While an audit runs: the stage now running (agent, model, time), the 13-stage pipeline, live calls, tokens, cost and findings, and a plain-language activity feed; a failure stays on screen with the reason and what was spent |
| **Shows all its working** | An animated flow of how each audit ran, every agent and model call with tokens, cost and time, formulas and thresholds, guardrails that fired, eval results and a plain list of limits |
| **Private by design** | Parsed in the browser, personal values masked before any model sees them, special-category data never sent, small groups hidden in HR results, everything deleted after 72 hours |
| **Cheap and capped** | About $0.03–0.07 per audit and well under a cent per question, with real costs read from the AI gateway; pre-run samples and repeat questions cost nothing |
| **Try without uploading** | Four pre-run samples (staff list, general ledger, supplier invoices, consulting timesheets) open instantly |
| **Light and dark** | A System / Light / Dark switch, remembered per browser |

The app's own pages explain more: **Features** (`/features`), **Scoring** (`/scoring`), **Why trust this**
(`/trust`, every eval case and result) and **Spec File** (`/spec`).

## How it works

```mermaid
flowchart LR
  U(["You"]) -->|"drop a CSV file"| B["Browser<br/>CSV check · parse · compress"]
  B -->|"canonical dataset only"| P["Profile + mask<br/>data card"]
  P --> D["Domain + cube<br/>design and tie-out"]
  D --> A["Audit<br/>checks · specialists · verifier · skeptic"]
  A --> R["Report<br/>every number traced"]
  R --> S["Result screen<br/>findings · cube · flow · usage"]
  S -->|"ask a question"| Q["Two keys<br/>plan ∥ SQL → compare"]
  Q --> S
```

1. **The browser** checks that the file is a CSV (anything else is refused with a friendly message), parses it,
   checks size, rows and columns, and sends only a compressed canonical dataset. The original file never leaves
   your device.
2. **Code** profiles the data, masks personal values and builds a small data card (1–2K tokens): the only view of
   the data a model ever sees — never raw rows.
3. **Agents** pick the domain, design the cube, plan the audit and propose findings. **Code** builds the cube, runs
   every check, re-runs each proposed finding, and blocks any number in the report it can't trace.
4. **Ask:** two independent keys answer each question; code compares them; an arbiter runs only on disagreement.

## Architecture

One Next.js app on Vercel. A framework-free TypeScript engine does every calculation; durable Vercel Workflows
run the audit; agents talk to Claude through a LiteLLM gateway; Supabase Postgres stores everything.

```mermaid
flowchart LR
  B["Browser<br/>parse + compress CSV"] -->|"canonical dataset (gzip)"| API["Route Handlers"]
  API --> WF["Vercel Workflows"]
  WF --> ENG["Engine<br/>profile · cube · detectors · verify · grounding"]
  WF --> AG["Agents (AI SDK)"]
  AG -->|"OpenAI-compatible"| GW["LiteLLM gateway<br/>Claude Haiku · Sonnet"]
  WF --> SQL["SQLite sandbox<br/>(child process, 2 s kill)"]
  WF <--> DB[("Supabase Postgres")]
  CRON["Vercel Cron (daily)"] --> DB
```

| Layer | Path | Rule |
|---|---|---|
| Pages and API | `src/app` | Thin: validate input, call a server module, shape the response |
| UI | `src/components` | Primitives in `ui/`; feature components compose them |
| Engine | `src/engine` | Pure TypeScript, deterministic; no React, Next or Node-only APIs |
| Domain packs | `src/packs` | Data: roles, checks, fixed-formula metrics, suggested questions |
| Server | `src/server` | Agents, workflows, SQL sandbox, budget, guards, cache, database |
| Shared | `src/lib` | Env, errors, formatting, ids, logging |

Dependencies point one way: `app` → `server` → `engine`/`packs` → `lib`.

Five product rules hold everywhere: **the model never computes a number** · **no raw rows to a model** ·
**file content and questions are untrusted data** · **server-only data access** · **the model picks, code defines**
(metrics, detectors and methods come only from a fixed catalogue).

## Flow charts

Agents are rounded (`fast` = Claude Haiku, `strong` = Claude Sonnet); code steps are square. Both charts are
generated from `src/server/workflows/graph.ts` — the same source as the in-app flow and Agents tab — and a unit
test fails if they drift.

### Audit flow

```mermaid
flowchart LR
  parse["Parse + safety (browser)"]
  semantic_typer(["Semantic typer · fast"])
  profile["Profiler + data card"]
  domain_classifier(["Domain classifier (first pick) · fast"])
  cube_architect(["Cube architect · strong"])
  cube_builder["Cube builder + tie-out"]
  tools["Every catalogue check + analysis"]
  ai_analyst(["AI analyst (domain, roles, findings, notes) · strong"])
  verifier["Verifier (ticks what code confirms)"]
  specialist(["Specialists (interpret: domain, integrity, statistics) · fast"])
  skeptic(["Skeptic · fast"])
  reporter(["Reporter · strong"])
  grounding["Grounding check"]
  parse --> semantic_typer
  parse --> domain_classifier
  semantic_typer --> profile
  domain_classifier --> profile
  profile --> cube_architect
  profile --> tools
  profile --> ai_analyst
  cube_architect --> cube_builder
  cube_builder --> cube_architect
  tools --> verifier
  ai_analyst --> verifier
  cube_builder --> verifier
  verifier --> specialist
  verifier --> skeptic
  specialist --> reporter
  skeptic --> reporter
  reporter --> grounding
```

### Ask flow

```mermaid
flowchart LR
  screen["Code screen"]
  linker["Value linker"]
  question_guard(["Question guard · fast"])
  plan_key(["Key 1: metric plan · fast"])
  sql_key(["Key 2: SQL · fast"])
  comparator["Comparator"]
  arbiter(["Arbiter (only on disagreement) · strong"])
  answer_writer(["Answer writer · fast"])
  screen --> linker
  linker --> question_guard
  question_guard --> plan_key
  question_guard --> sql_key
  plan_key --> comparator
  sql_key --> comparator
  comparator --> arbiter
  comparator --> answer_writer
  arbiter --> answer_writer
```

The **code screen** refuses injection attempts and requests for the raw file, and the **value linker** refuses a question naming one person — both before any model is called.

## The agents

Twelve agents, each with one job, a Zod output schema and a fixed prompt (`src/server/agents/`). Each hands its
work to code that checks it before the next step.

| # | Agent | Flow | Model | What it does | Checked by code |
|---|---|---|---|---|---|
| 1 | Semantic typer | Audit | fast | Labels what each column measures: money, percent, hours, ids, dates | Personal and special-category columns keep their mask |
| 2 | Domain classifier | Audit | fast | Makes a fast first pick of the business domain, with a confidence and reasons, so work can start | The AI analyst gives the domain; when the first pick is below 0.6 or Generic the audit pauses before any paid stage and you choose |
| 3 | Cube architect | Audit | strong | Designs grain, facts, dimensions, additivity and grouping sets | Unique grain, additivity rules and tie-out; 2 attempts with feedback |
| 4 | AI analyst | Audit | strong | Gives the domain, the column roles, what looks wrong (with the check that would test it) and notes | Code runs each check it names: a tick when confirmed, shown unticked with the reason when not; an untraced number is withheld |
| 5 | Specialists | Audit | fast | Domain, integrity and statistics interpreters say what each verified finding means and suggest a fix | Claims are written by code; a meaning with an untraced number is withheld; fixes come from a fixed list |
| 6 | Skeptic | Audit | fast | Challenges the findings code found, with their measures, like a senior auditor | May only lower a severity or reject, always with a reason |
| 7 | Reporter | Audit | strong | Writes the summary with `{{placeholders}}` for every number | Grounding check: an untraced number blocks the report |
| 8 | Question guard | Ask | fast | Answerable, ambiguous (ask back with choices) or refused | The code screen and value linker run first |
| 9 | Key 1: metric plan | Ask | fast | A metric plan over the cube and pack metrics | Executed by code; compared with key 2 |
| 10 | Key 2: SQL | Ask | fast | One SQLite `SELECT`, without seeing key 1 | SQL parser and sandbox (no personal columns, 2 s kill) |
| 11 | Arbiter | Ask | strong | Runs only when the keys disagree | Must pick a verified result or ask you |
| 12 | Answer writer | Ask | fast | Puts the verified result into a sentence | Grounding check |

**Reliability:** every call may read and write up to **20,000 tokens**, with a timeout and temperature per role
(`src/server/ai/models.ts`); a larger input is refused before any call with a plain message. A malformed or
cut-off reply is retried once, then sent to the strong model. If one key fails, the other answers alone; if both
fail, you get a plain message, never a crash. Column meanings are hints: if the semantic typer gives no usable
reply, the audit continues on the column types.

## Domain packs

A pack is data, not code paths: the columns it understands, the checks it runs and its metrics with fixed
formulas (`src/packs/`). The classifier picks a pack; it can never add a check or change a formula.

| Pack | Example checks |
|---|---|
| General ledger | Debits equal credits per entry, trial balance nets to zero, period-end and post-closing entries, unusual users, round amounts, first-digit (Benford) screen |
| Accounts payable | Duplicate payments, duplicate vendors (one supplier spelt several ways), first-digit (Benford) screen; three-way-match coverage and days to pay |
| Accounts receivable | Invoices dated before the customer existed, negative or zero invoices, credit-note spikes; ageing buckets, DSO and overdue |
| Sales orders | Negative quantities, price outliers, discount outliers, orders outside trading days |
| Sales pipeline | Stage dates out of order, deals closed without a close date, win rate and cycle time |
| HR | Duplicate employee IDs, leavers before joining, reporting loops, impact ratio (four-fifths rule), UK gender pay gap — groups under 5 hidden |
| Projects & timesheets | More than 24 hours per person per day, hours on closed projects, weekend entries, unapproved entries; utilization, realization |
| Generic | Completeness, duplicates, error values, totals that don't tie out, data cut off at a format limit, instruction-like text in cells |

## Safety, privacy and cost

| Area | Control |
|---|---|
| Files | CSV only: Excel, JSON, XML and anything else refused, even when renamed to `.csv` (contents checked); size, row and column caps; parsed in the browser, never stored; the server refuses any non-CSV dataset |
| Prompt injection | File content only ever in labelled `<data>` blocks; instruction-like cells reported as Security findings; code screen + question guard on every question |
| SQL from the AI | One `SELECT` only, parsed and checked, run on an in-memory copy without personal columns, killed after 2 seconds |
| Personal data | Masked before any model sees it; special-category columns never sent; questions about one person refused; HR groups under 5 hidden |
| Secrets | Read only through `env()` on the server; nothing secret uses `NEXT_PUBLIC_`; CI fails on committed keys |
| Spend | No sign-in; hard caps of **$1.00 per audit** and **$0.60 per question** (ceilings: real costs are cents), a global stop line, 5 audits and 30 questions a day per visitor |
| Retention | Uploads, cubes and answers are deleted after **72 hours** by a daily cron |

**Typical cost** (real figures from the gateway): an audit is about 10 model calls, 3 on the strong model, for
**$0.03–0.07**; a question is 4 fast calls for **under $0.01**; samples and repeated questions are **free**. The
remaining AI budget is shown on the home page.

## Run it locally

**You need:** Node 24+, Bun 1.3+, a Supabase (or any Postgres) database, and a LiteLLM gateway key with a fast
and a strong Claude model. A local Postgres is only needed for the database tests.

```sh
bun install
cp .env.example .env.local      # fill in the values below; never commit this file
bun run db:migrate              # create tables, row-level security and the budget row
bun run dev                     # http://localhost:3000
```

| Variable | What it is |
|---|---|
| `LITELLM_BASE_URL` | Your LiteLLM gateway, OpenAI-compatible, ending in `/v1` |
| `LITELLM_API_KEY` | Gateway key (its remaining budget is shown in the app) |
| `MODEL_FAST` / `MODEL_STRONG` | Model names on the gateway, e.g. a Claude Haiku and a Claude Sonnet |
| `DATABASE_URL` | Postgres connection string (Supabase transaction pooler works) |
| `SESSION_SECRET` | 32+ random characters; keys the per-visitor quota hash (no IP is stored) |
| `CRON_SECRET` | 16+ random characters protecting the daily clean-up route |
| `TEST_DATABASE_URL` | Tests only: a local Postgres, never the real database |

There is no sign-in: anyone can upload and ask, within the quotas and spend caps. The four samples open without
any model call, so you can look around before configuring the AI.

## Checks and tests

```sh
bun run check        # typecheck · lint (complexity ≤ 10, ≤ 60 lines per function, ≤ 400 per file) · format · unit tests · duplicate code (0 allowed)
bun run evals:ci     # deterministic eval suites, no model calls (also run by `bun run build`)
bun run e2e          # Playwright: phone light/dark and desktop (build first)
bun run evals:ai     # live agent evals through the gateway (about $1; on demand)
bun run samples      # rebuild the four samples with the real models (add --only <id> for one)
```

The eval suites that gate every build:

| Suite | What it proves |
|---|---|
| Math | The statistics engine matches NIST's certified reference results |
| Detectors | Every detector finds its planted defect in 40 seeded files and stays quiet on the clean twins |
| Domains | Each pack's checks fire on their planted defects; each metric matches an independently computed answer |
| Golden Q&A | Both keys agree with answers computed independently |
| Determinism | The same file audited five times gives identical results |

Results are listed case by case on the app's **Why trust this** page.

## Deploy (Vercel)

1. Create a Vercel project on **Node.js 24** and connect this repo.
2. Add the environment variables above (Production and Preview).
3. Run `bun run db:migrate` once against the production `DATABASE_URL`.
4. Deploy, then check `GET /api/health`, open a sample, run one audit and ask one question.

Production runs at [https://twokey-auditor.vercel.app/](https://twokey-auditor.vercel.app/). Vercel Speed Insights is on (`<SpeedInsights />` in the root layout).

The daily clean-up cron is configured in `vercel.json`.

## Project layout

```
src/
  app/            pages (/, /features, /scoring, /trust, /spec, /runs/[id]) and API routes
  components/     ui primitives, upload, result (flow, cards, panels), ask, marketing, scoring, shell
  engine/         parse (CSV), profile, statistics, cube, detectors, verify, grounding, export — pure TypeScript
  packs/          the eight domain packs
  server/         ai (provider, models, prices), agents, workflows, sql sandbox, budget, guards, cache, db
  lib/            env, errors, format, ids, log, product copy
evals/            eval suites, fixtures, recorded-model harness, sample builder
samples/          four pre-run samples and the script that generates their fictional data
tests/e2e/        Playwright
docs/             spec, architecture, security, evals, decisions (ADRs)
drizzle/          database migrations
```

## Data credits

All sample and test data is generated and fictional (`samples/sources/build.py`, `evals/fixtures/`). NIST StRD
reference datasets are public domain.

## Licence

MIT — see [`LICENSE`](LICENSE).
