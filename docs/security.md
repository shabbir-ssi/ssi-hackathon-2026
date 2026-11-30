# Security and threat model

Two-Key accepts untrusted CSV files and questions from the public internet, sends derived context to two
outside model processors, and spends a fixed AI budget. Ask has one rule on what can be asked: the answer must be
in the uploaded file. Everything else here is safety, not a limit on questions. Controls are listed by threat; each has a test (spec §3).

## Outside processors

| Processor                     | Reached by                                                             | Receives                                                                                                                                                                                                                                                                                                                                                                                | Never receives                                                         |
| ----------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Claude (Haiku and Sonnet)     | The LiteLLM gateway, from the server only (`LITELLM_API_KEY`)          | The data card, the column profile, at most 5 masked samples per column, the fact book (aggregate values code computed, from no masked, special-category or withheld column, and under HR no group under 5), cube slices of at most 50 rows with small groups hidden; in Ask, the question, every column's name and type with at most 5 masked samples, and the SQL error on the one fix | Rows, the original file, special-category values, secrets              |
| TypeSafe's Jev (`jev-1.14.0`) | A direct server-side `fetch` to `api.typesafe.ai` (`TYPESAFE_API_KEY`) | Column headers and types; filled share and distinct count in words; at most 5 masked samples per unmasked column; at most 20 lines of code-computed facts                                                                                                                                                                                                                               | Rows, cube slices, samples of masked columns, special-category columns |

Both are disclosed beside the upload box and on the Trust panel. The vendor states it does not train on
customer requests and publishes a data processing agreement; zero data retention is offered to enterprise
customers only (spec §9 #33). `SYSTEM1_MODE=off` removes Jev from the live path without a code deploy; a
missing `TYPESAFE_API_KEY` behaves the same way, and every typed question is then answered by Claude.

## Threats and controls

| Threat                                                       | Control                                                                                                                                                                                                                                                                                  | Test             |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| Non-CSV, disguised or oversized file                         | CSV only: any other file refused in the browser; workbooks, XML and JSON renamed to `.csv` refused by content; the server refuses any non-CSV dataset; size, row and column caps in the browser and again on the server                                                                  | T-2, T-3, T-5    |
| Prototype pollution in request bodies or the dataset payload | `secure-json-parse` defaults; prototype-free maps; depth ≤ 10                                                                                                                                                                                                                            | T-4              |
| Prompt injection in cells                                    | Data only inside `<data>` blocks; code's `injection_scan` on every cell; System 1's `instruction_like` question withholds a column's samples from 0.30 and raises an "AI judgement" Security item from 0.70                                                                              | T-32             |
| Prompt injection in questions                                | The question reaches the Ask key only inside a labelled `<data>` block, so it is answered from the data or marked outside the file and never followed; the Ask key can only produce one `SELECT`, which runs in the read-only sandbox; an empty or over-long question is refused by code | T-44             |
| Personal data sent to a model                                | Masking of people's names, emails, phones, cards (Luhn), IBANs (business names such as customers, accounts and products stay readable); special-category values withheld from every model input; groups under 5 hidden in cubes and analysis                                             | T-18, T-36       |
| Questions that need outside information                      | The Ask key returns `outside: true` with a reason and no query runs; the answer reads "That isn't in this file"                                                                                                                                                                          | T-43             |
| Model-invented numbers                                       | Grounding blocks any number code did not compute; the analyst's analysis, insights and trends carry fact-key placeholders that code fills from its fact book; a restated text that still has one is withheld                                                                             | T-21, T-22, T-65 |
| Harmful SQL from the model                                   | One SELECT only; no `WITH RECURSIVE`; blocked functions; read-only in-memory SQLite copy of the user's own file in a child process whose environment holds only `NODE_ENV`, killed after 10 s; a failing query gets one fix, then `not_answered`                                         | T-41, T-46       |
| CSV formula injection in exports                             | Cells starting with `=`, `+`, `-`, `@`, tab or CR prefixed with `'`                                                                                                                                                                                                                      | T-61             |
| Forged dataset hash                                          | The server computes sha256 itself; client hashes are ignored                                                                                                                                                                                                                             | T-6              |
| Budget drain                                                 | No sign-in: per-visitor daily quotas (5 audits, 30 questions); per-run caps ($1.00 audit, $0.60 question); reserve then settle; a global stop at $24 and a separate System 1 stop at $2.00 in the `budget` row                                                                           | T-37, T-49, T-50 |
| Gateway or Jev overload                                      | ≤ 4 Claude calls at once per run, `Retry-After` retries on 429; ≤ 8 Jev requests per run, a 1.5 s timeout, one wait on 429, then the typed judge                                                                                                                                         | T-34, T-52       |
| Secret leakage                                               | Env only via `src/lib/env.ts`; never `NEXT_PUBLIC_`; logs never include rows or secrets; error text shown to the browser is scrubbed of URLs and credential-like strings                                                                                                                 | review + CI grep |
| Database exposure                                            | Server-only connection; RLS on every table with no public policies; no Supabase client or Data API in the browser                                                                                                                                                                        | migration test   |

## Visitor identity

There is no passcode, sign-in or session cookie. Quotas key on HMAC-SHA256(`SESSION_SECRET`, first
`x-forwarded-for` address + UTC day), so no IP address is stored (`src/server/session/session.ts`).

## Data retention

Uploads, cubes, runs, steps, findings, questions and answers are deleted after 72 hours by the daily cron; the
budget totals are kept. The original file never leaves the browser; only the compressed canonical dataset is
stored. Recent audits (file name, domain, time, cost, status) are listed on the home page for those 72 hours,
which the disclosure line states.
