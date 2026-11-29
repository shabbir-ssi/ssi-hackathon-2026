# Two-Key Data Auditor

**Find what's wrong with a business CSV file, and ask it questions you can trust.**

Upload a general ledger journal, a sales order export or an employee list saved as CSV. Two-Key says what is
wrong with it, with the proof beside each finding, and answers plain-English questions about it with numbers
computed two independent ways. **AI agents read the file and explain it; tested code computes and checks every
number.** Every AI result is shown with the mark code gave it. Personal data is masked, files are parsed in your
browser, and everything is deleted after 72 hours.

| | |
|---|---|
| **Live** | [https://twokey-auditor.vercel.app/](https://twokey-auditor.vercel.app/): no sign-in; open a sample or upload a file |
| **Repo** | [github.com/shabbir-ssi/ssi-hackathon-2026](https://github.com/shabbir-ssi/ssi-hackathon-2026) (public) |
| **Spec** | [`docs/specs/SPEC-S-0001-two-key-app.md`](docs/specs/SPEC-S-0001-two-key-app.md) (also served by the app at `/spec`) |
| **More docs** | [Architecture](docs/architecture.md) · [Security](docs/security.md) · [Evals](docs/evals.md) · [Decisions](docs/decisions) · Design and Technical documents in [`docs/artifacts/`](docs/artifacts) (also served by the app at `/artifacts/design.html` and `/artifacts/technical.html`) |
| **Stack** | Next.js 16 · React 19 · Tailwind 4 · TypeScript · Vercel AI SDK + Workflows · Supabase Postgres · LiteLLM (Claude Haiku and Sonnet) · TypeSafe Jev |

---

## Contents

1. [Why two keys?](#why-two-keys)
2. [What it does](#what-it-does)
3. [How an audit runs](#how-an-audit-runs)
4. [How a result is marked](#how-a-result-is-marked)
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

A general AI assistant asked "what is revenue by customer?" may compute the number, or may guess it. You can't
tell which. Two-Key never lets a model produce a number:

- **Key 1:** an agent picks a metric, groups and filters from a fixed catalogue and names the cube that fits; **code** computes it from that cube.
- **Key 2:** a separate agent writes one SQL query without seeing key 1; a **sandbox** runs it on a copy of the data.
- **Code compares them.** If they agree, the answer is *verified by two keys*. If not, an arbiter picks one
  verified result with a reason, or asks you. It never invents a third number.

The same idea runs through the audit: the **AI analyst** says what the file is and what looks wrong, naming the
catalogue check that would test each claim, and **code runs that check** and marks the result. Nothing the AI
says is hidden, and nothing it says is shown without its mark.

## What it does

| Feature | What you get |
|---|---|
| **AI-first reading** | An AI analyst reads whatever columns the file has and gives the domain with its reasons, the columns that play the domain's roles, what looks wrong and notes. Each claim is shown with code's mark |
| **AI analysis, insights and trends** | The same analyst writes an analysis, insights and data trends (5 to 8 of each) from a fact book code computed: every number in them is a fact code filled in, shown beside the sentence |
| **Every check on every column** | Quality, export forensics (`#REF!` cells, IDs turned into dates, totals that don't tie out, files cut off at a row limit), structure, relationships, outliers, outcome rates and the domain's standard checks, run by code on every eligible column. A "checks run" card counts passed, flagged and not run, with the reasons |
| **Three domains in depth** | General ledger, sales orders and HR, each with fixed checks and metric formulas. The AI decides the domain; any other file runs as "Other data: basic checks". No column is mandatory: each check and metric runs when the columns it reads are there, and is listed as not run, with the reason, when they are not |
| **A set of real data cubes** | Several Kimball cubes per file, each on its own subject: grain, facts and dimensions with correct additivity (headcount is never summed across months), distinct counts, time levels from day to year, roll-ups such as orders from order lines, ratios rebuilt from their parts, every total tied out to the raw data. Each cube is a card on Data Analysis |
| **Analysis** | Overview, column table, strongest relationships and outcome breakdowns with intervals, built by code |
| **Ask in plain English** | Three questions the AI wrote for your file, or your own. Numbers, rankings, trends (Mann-Kendall, Theil–Sen, Pettitt) and comparisons answered by two independent keys; an honest "not answerable from this file" or "did you mean…?" when that is the truth; a question that fails keeps its card with the reason |
| **Live audit view** | The stage now running, each step with a badge (System 1, Haiku, Sonnet or code), running cost, tokens and time; any step opens to the agent's validated response |
| **Five result panels** | Audit, Data Analysis, Ask, Agents and Trust |
| **Private by design** | Parsed in the browser, people's personal values masked before any model sees them (business names stay readable), special-category data never sent, small groups hidden in HR results, everything deleted after 72 hours |
| **Cheap and capped** | About $0.09–0.11 per audit (measured on the three samples, 2026-11-29) and well under a cent per question (estimate), with real costs read from the AI gateway; pre-run samples and repeat questions within a deploy cost nothing |
| **Try without uploading** | Three pre-run samples (general ledger journal, sales order lines, staff list) open instantly |

The app's own pages explain more: **Scoring** (`/scoring`), **Why trust this** (`/trust`, every eval case and
result) and **Spec File** (`/spec`).

## How an audit runs

```mermaid
flowchart LR
  U(["You"]) -->|"drop a CSV file"| B["Browser<br/>CSV check · parse · compress"]
  B -->|"canonical dataset only"| P["1 · Profile + mask<br/>data card"]
  P --> S1["2 · System 1: first pick of the domain<br/>and column readings (Jev, then Claude)"]
  S1 --> T["3 · Every code check ∥ AI analyst ∥ cube set design"]
  T --> V["4 · Code marks the AI's results<br/>the verdict's pack runs"]
  V --> I["5 · Interpreters ∥ Skeptic ∥ analysis"]
  I --> R["6 · Report<br/>every number traced"]
  R --> RS["Result screen"]
  RS -->|"ask a question"| Q["Two keys<br/>plan ∥ SQL → compare"]
  Q --> RS
```

1. **The browser** checks that the file is a CSV (anything else is refused with a plain message), parses it,
   checks size, rows and columns, and sends only a compressed canonical dataset. The original file never leaves
   your device.
2. **Code** profiles the data, masks personal values and builds a small data card: the only view of the data a
   model ever sees, never raw rows.
3. **A fast first pick** of the domain starts the work. **System 1** answers typed questions about the domain and
   each column (TypeSafe's Jev first, Claude when Jev is unsure or unavailable).
4. **Code runs every check** while the **AI analyst** reads the file and the **cube architect** designs a set of
   cubes. Code builds a fact book first, and the analyst writes its analysis, insights, trends and three questions
   from it. Code checks each cube; a rejected cube gets one Sonnet redo and is dropped, with its reason, if it
   still fails. The analyst's verdict is the domain: its pack runs on the columns the analyst named, and the audit
   never stops to ask.
5. **Code verifies** each AI claim it can, then the interpreters explain the verified findings, System 1 labels
   whether each flagged check's precondition applies, the Skeptic challenges what code found on its own, and
   code builds the analysis.
6. **The reporter** writes the summary with `{{placeholders}}`; code fills every number and withholds any it
   cannot trace, then System 1 checks that each sentence follows from code's facts. A failure gets one Sonnet
   rewrite; after that, code writes the summary from fixed sentences.

## How a result is marked

| Mark | Meaning |
|---|---|
| Green tick, "verified by code" | Code found it, or the AI said it and code confirmed it ("from AI") |
| "AI", with the reason | The AI said it and no catalogue check can test it (the domain, a note, an unknown column) |
| "AI", with "Code ran … no rows" | The AI said it, code ran the check and it found nothing; the call code ran is shown |
| Rejected | Code found it and the Skeptic rejected it, struck through with the reason |
| Withheld | AI text stated a number code did not compute, twice; a fixed sentence is shown |

Only ticked results carry a severity.

## Architecture

One Next.js app on Vercel. A framework-free TypeScript engine does every calculation; a durable Vercel Workflow
runs the audit; agents talk to Claude through a LiteLLM gateway; System 1 calls Jev directly from the server;
Supabase Postgres stores everything.

```mermaid
flowchart LR
  B["Browser<br/>parse + compress CSV"] -->|"canonical dataset (gzip)"| API["Route Handlers"]
  API --> WF["Vercel Workflow"]
  WF --> ENG["Engine<br/>profile · every check · verify · cube · analysis · grounding"]
  WF --> AG["AI layer<br/>budget hold · limits · step records"]
  AG -->|"OpenAI-compatible"| GW["LiteLLM gateway<br/>Claude Haiku · Sonnet"]
  AG -->|"server-side fetch"| JEV["TypeSafe Jev"]
  API --> SQL["SQLite sandbox<br/>(child process, 2 s kill)"]
  WF <--> DB[("Supabase Postgres")]
  CRON["Vercel Cron (daily)"] --> DB
```

| Layer | Path | Rule |
|---|---|---|
| Pages and API | `src/app` | Thin: validate input, call a server module, shape the response |
| UI | `src/components` | Primitives in `ui/`; feature components compose them |
| Engine | `src/engine` | Pure TypeScript, deterministic; no React, Next or Node-only APIs |
| Domain packs | `src/packs` | Data: roles, checks, fixed-formula metrics; each check and metric names the roles it reads |
| Server | `src/server` | Agents, workflows, SQL sandbox, budget, guards, cache, database |
| Shared | `src/lib` | Env, errors, formatting, ids, logging |

Dependencies point one way: `app` → `server` → `engine`/`packs` → `lib`.

The product rules hold everywhere: **the model never computes a number** · **no raw rows to a model** · **file
content and questions are untrusted data** · **server-only data access** · **the model picks, code defines**
(metrics, checks and methods come only from a fixed catalogue) · **the AI leads, code verifies** · **code runs
every check it can**.

## Flow charts

Agents are rounded (`fast` = Claude Haiku, `strong` = Claude Sonnet); System 1 is a hexagon; code steps are
square. Both charts are
generated from `src/server/workflows/graph.ts`, the same source as the in-app Agents panel, and a unit test
fails if they drift.

### Audit flow

```mermaid
flowchart LR
  parse["Parse + safety (browser)"]
  system1{{"System 1 (first pick, column readings, injection screen; applicability labels; claim check)"}}
  typed_judge(["Typed judge (Claude answers what Jev left unsure) · fast"])
  profile["Profiler + data card"]
  cube_architect(["Cube architect (a cube set; Sonnet redo per rejected cube) · fast"])
  cube_builder["Cube builder + tie-out (each cube)"]
  tools["Every catalogue check + analysis"]
  ai_analyst(["AI analyst (domain, roles, findings, notes, insights, questions) · strong"])
  verifier["Verifier (ticks what code confirms)"]
  specialist(["Interpreters (business rules, integrity, statistics) · fast"])
  skeptic(["Skeptic (votes, Sonnet tie-break) · fast"])
  reporter(["Reporter (Sonnet redo) · fast"])
  grounding["Grounding check"]
  parse --> system1
  system1 --> typed_judge
  system1 --> profile
  typed_judge --> profile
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
  system1 --> skeptic
  reporter --> system1
  reporter --> grounding
```

### Ask flow

```mermaid
flowchart LR
  screen["Code screen"]
  linker["Value linker"]
  router{{"System 1 router (go: straight to the keys)"}}
  question_guard(["Question guard (on no go or unsure) · fast"])
  plan_key(["Key 1: metric plan · fast"])
  sql_key(["Key 2: SQL · fast"])
  comparator["Comparator"]
  arbiter(["Arbiter (only on disagreement) · strong"])
  answer_writer(["Answer writer · fast"])
  screen --> linker
  linker --> router
  router --> plan_key
  router --> sql_key
  router --> question_guard
  question_guard --> plan_key
  question_guard --> sql_key
  plan_key --> comparator
  sql_key --> comparator
  comparator --> arbiter
  comparator --> answer_writer
  arbiter --> answer_writer
```

The **code screen** refuses injection attempts and requests for the raw file, and the **value linker** refuses a
question naming one person, both before any model is called. **System 1's router** then asks four typed questions: a clear "go" goes straight to the two keys; a "no go" or an unsure answer goes to the **question guard**, which answers ok, asks back or refuses. System 1 never refuses on its own.

## The agents

Thirteen Claude agents (the three interpreters share one template) and System 1's typed questions. Each agent
has one job, a Zod output schema and a fixed prompt (`src/server/agents/`), and hands its work to code that
checks it before the next step.

| Agent | Flow | Model | What it does | Checked by code |
|---|---|---|---|---|
| System 1 (typed questions) | Audit and Ask | Jev, then the typed judge | First pick of the domain, each column's readings (what it measures, its roles, instruction-like text), applicability labels, the claim check on each report sentence, and the Ask router | Bands decide who looks next; roles are fit-tested; the AI analyst gives the domain verdict |
| AI analyst | Audit | strong | In one call: the domain with reasons, the columns that play the pack's roles, the general column roles, what looks wrong (with the check that would test it), notes, an analysis, insights and data trends citing code's fact book, and three questions for Ask | Code runs each check it names and marks it; roles are fit-tested; a pack role is used only on a column of the right type; every number is filled from the fact book, and an untraced one is withheld |
| Cube architect | Audit | fast, one Sonnet redo | Designs a set of 1 to 8 cubes, each with a name and subject: grain, facts, dimensions with time levels, additivity, distinct counts, roll-ups and grouping sets | Each cube on its own: unique grain, additivity rules, privacy and tie-out; only rejected cubes get the one Sonnet redo, with code's reasons; a cube still failing is dropped with its reason. Code adds a time cube when none groups by date, and HR's monthly headcount cube |
| Interpreters ×3 | Audit | fast | Business rules, integrity and statistics: what each verified finding means and a fix from a fixed list | Claims are written by code; a meaning with an untraced number is withheld |
| Skeptic | Audit | fast; Sonnet tie-break | Challenges the findings code found on its own, like a senior auditor; rejecting or lowering a High or Critical finding needs two more votes in other orders, else Sonnet decides | May only lower a severity or reject, always with a reason; never sees or hides an AI result |
| Reporter | Audit | fast, one Sonnet redo | Writes the headline, summary, clean-bill sentence and analysis narrative with `{{placeholders}}` for every number | Grounding: an untraced number blocks the text; a code-written summary is the fallback |
| Typed judge | Audit and Ask | fast | Answers System 1's typed questions when Jev is unsure or unavailable | The same schema and band function as Jev |
| Question guard | Ask | fast | Answerable, ambiguous (ask back with choices) or refused | The code screen and value linker run first |
| Key 1: metric plan | Ask | fast | A metric plan over one cube of the set, which it names, and the pack metrics, or a rule plan naming a pack check whose flagged records code lists | Executed by code on that cube; compared with key 2 |
| Key 2: SQL | Ask | fast | One SQLite `SELECT`, without seeing key 1 | SQL parser and sandbox (no personal columns, 2 s kill) |
| Arbiter | Ask | strong | Runs only when the keys disagree | Must pick a verified result or ask you |
| Answer writer | Ask | fast | Puts the verified result into a sentence | Grounding check |

**Reliability:** every call may read and write up to **20,000 tokens**, with a timeout per role
(`src/server/ai/models.ts`); a larger input is refused before any call with a plain message. A malformed or
cut-off reply is retried, then sent to the strong model. Every AI failure costs a result, not the run: when the
AI analyst fails, the audit finishes on the first pick with code's checks and a fixed note. If one Ask key fails,
the other answers alone.

## Domain packs

A pack is data, not code paths: the columns it understands, the checks it runs and its metrics with fixed
formulas (`src/packs/`). The AI picks a pack and names the columns that play its roles; it can never add a check
or change a formula. No column is mandatory: each check and metric runs when the columns it reads are there,
and is otherwise listed as not run, with the reason. Ask runs the same pack on the same columns as the audit.

| Pack | Checks | Metrics |
|---|---|---|
| General ledger | Debits equal credits per entry, trial balance nets to zero, period-end and post-closing entries, unusual accounts and users, round amounts, first-digit (Benford) screen | Total debits and credits, net balance, journal entries, accounts used |
| Sales orders | Negative quantities, price outliers, discount outliers, orders outside trading days; duplicate lines from the every-file checks | Revenue, units, orders, average order value, month-on-month and year-on-year growth, top-10 customer share |
| HR | Duplicate employee IDs, leavers before joining, reporting loops, impact ratio (four-fifths rule), UK gender pay gap; groups under 5 hidden | Headcount (semi-additive), average headcount, separations, turnover (voluntary and involuntary), average tenure |
| Other data: basic checks | Every-file checks only | Counts, sums and averages |

## Safety, privacy and cost

| Area | Control |
|---|---|
| Files | CSV only: workbooks, JSON, XML and anything else refused, even when renamed to `.csv` (contents checked); size, row and column caps; parsed in the browser, never stored; the server refuses any non-CSV dataset |
| Prompt injection | File content only ever in labelled `<data>` blocks; instruction-like cells reported as Security findings, and System 1 withholds a suspect column's samples; code screen on every question, then System 1's router and the question guard |
| SQL from the AI | One `SELECT` only, parsed and checked, run on an in-memory copy without personal columns, killed after 2 seconds |
| Personal data | People's names, emails, phones, card numbers and IBANs masked before any model sees them (customer, account and product names stay readable); special-category columns never sent; questions about one person refused; HR groups under 5 hidden |
| Outside processors | Column names and a few masked sample values go to Claude (through the gateway) and to TypeSafe's Jev; rows stay on the server |
| Secrets | Read only through `env()` on the server; nothing secret uses `NEXT_PUBLIC_`; CI fails on committed keys |
| Spend | No sign-in; caps of **$1.00 per audit** and **$0.60 per question** (ceilings: real costs are cents), a global stop, a separate System 1 stop, 5 audits and 30 questions a day per visitor |
| Retention | Uploads, cubes and answers are deleted after **72 hours** by a daily cron; recent audits are listed on the home page for that time |

**Typical cost and time** (measured on the gateway with Jev on, 2026-11-29): an audit of a 5,000-row file
takes **78–95 s** for **$0.10–0.11** (ledger 78 s, sales orders 78 s, HR 95 s); the three samples take 60–81 s
for $0.09–0.11 with 12 to 14 Claude calls each, and Jev answers 98 of their 107 typed questions for $0.005 in all. A
question is a few fast calls for **under $0.01**; samples and repeated questions are **free**. The remaining AI budget is shown on the home page.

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
| `MODEL_FAST` / `MODEL_STRONG` | Model names on the gateway: a Claude Haiku and a Claude Sonnet |
| `DATABASE_URL` | Postgres connection string (the Supabase transaction pooler works) |
| `SESSION_SECRET` | 32+ random characters; keys the per-visitor quota hash (no IP is stored) |
| `CRON_SECRET` | 16+ random characters protecting the daily clean-up route |
| `TYPESAFE_API_KEY` | TypeSafe key for System 1; without it every typed question goes to Claude |
| `SYSTEM1_MODE` | `on` (default) or `off`, the kill switch that sends every typed question to Claude |
| `JEV_MODEL` | The pinned Jev model, `jev-1.14.0` |
| `TEST_DATABASE_URL` | Tests only: a local Postgres, never the real database |
| `VERCEL_GIT_COMMIT_SHA` | Set by Vercel, not by you (`local` when unset); scopes the answer cache to the deployed commit |

There is no sign-in: anyone can upload and ask, within the quotas and spend caps. The three samples open without
any model call, so you can look around before configuring the AI.

## Checks and tests

```sh
bun run check        # typecheck · lint (complexity ≤ 10, ≤ 60 lines per function, ≤ 400 per file) · format · unit tests · duplicate code (0 allowed)
bun run evals:ci     # deterministic eval suites, no model calls (also run by `bun run build`)
bun run e2e          # Playwright: phone light/dark and desktop (build first)
bun run evals:ai     # live agent evals through the gateway (on demand, about $0.60)
bun run samples      # rebuild the three samples with the real models (add --only <id> for one)
bun run jev:dev      # System 1's real requests straight to Jev (needs TYPESAFE_API_KEY; never the gateway)
```

The eval suites that gate every build:

| Suite | What it proves |
|---|---|
| Math | The statistics engine matches NIST's certified reference results |
| Detectors | Every check finds its planted defect in 40 seeded files and stays quiet on the clean twins |
| Domains | Each pack's checks fire on their planted defects; each metric matches an independently computed answer; the HR snapshot gives its nine planted results |
| Golden Q&A | Both keys agree with answers computed independently |
| Determinism | The same file audited five times gives identical results |

The live suite (`bun run evals:ai`) scores the AI analyst's domain on ten labelled files (≥ 90%), runs a whole
audit of the HR snapshot (outcome column named, an AI finding confirmed by code, no untraced number), twelve
Ask questions (≥ 90%, refusals and injection 100%), the audit question "which journal entries were posted by
an unusual user?" through System 1's router, and the three sample reports against a rubric (≥ 4/5).

Results are listed case by case on the app's **Why trust this** page.

## Deploy (Vercel)

1. Create a Vercel project on **Node.js 24** and connect this repo.
2. Add the environment variables above (Production and Preview).
3. Run `bun run db:migrate` once against the production `DATABASE_URL`.
4. Deploy, then check `GET /api/health`, open a sample, run one audit and ask one question.

Production runs at [https://twokey-auditor.vercel.app/](https://twokey-auditor.vercel.app/). Vercel Speed
Insights is on (`<SpeedInsights />` in the root layout). The daily clean-up cron is configured in `vercel.json`.

## Project layout

```
src/
  app/            pages (/, /scoring, /trust, /spec, /runs/[id]) and API routes
  components/     ui primitives, upload, result (live view, panels), ask, charts, marketing, scoring, shell
  engine/         parse (CSV), profile, statistics, cube, detectors, tools, verify, grounding, export — pure TypeScript
  packs/          ledger, sales-orders, hr and generic
  server/         ai (provider, models, prices), agents, workflows, sql sandbox, budget, guards, cache, db
  lib/            env, errors, format, ids, log, product copy
evals/            eval suites, fixtures, generators, recorded-model harness, sample builder
samples/          three pre-run samples and the script that generates their fictional data
tests/e2e/        Playwright
docs/             spec, architecture, security, evals, decisions (ADRs), artifacts (Design and Technical documents)
drizzle/          database migrations
public/artifacts/ the Design and Technical documents as served by the app (identical to docs/artifacts/)
```

## Data credits

All sample and test data is generated and fictional (`samples/sources/build.py`, `evals/fixtures/`,
`evals/generators/`). NIST StRD reference datasets are public domain.

## Licence

MIT — see [`LICENSE`](LICENSE).
