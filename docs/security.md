# Security and threat model

Two-Key accepts untrusted CSV files and questions from the public internet, sends derived context to language
models, and spends a fixed AI budget. Controls are listed by threat; each has a test (spec §3).

| Threat                                                       | Control                                                                                                                                                                                                                                    | Test             |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------- |
| Non-CSV, disguised or oversized file                         | CSV only (spec §9 #36): any other extension refused in the browser; workbooks, XML and JSON renamed to `.csv` refused by content; the server refuses any non-CSV dataset; size, row and column caps in the browser and again on the server | T-4, T-28        |
| Prototype pollution in request bodies or the dataset payload | `secure-json-parse` defaults; prototype-free maps; depth ≤ 10                                                                                                                                                                              | T-3              |
| Prompt injection in cells or questions                       | Untrusted data blocks; code scan reports instruction-like text; agents have read-only tools                                                                                                                                                | T-14, T-23       |
| Personal data sent to a model                                | Masking of names, emails, phones, cards (Luhn), IBANs; special-category columns withheld; groups under 5 hidden                                                                                                                            | T-24             |
| Harmful SQL from the model                                   | One SELECT only; no `WITH RECURSIVE`; blocked functions; in-memory SQLite in a child process killed after 2 s                                                                                                                              | T-20             |
| CSV formula injection in exports                             | Cells starting with `=`, `+`, `-`, `@`, tab or CR prefixed with `'`                                                                                                                                                                        | T-30             |
| Forged dataset hash                                          | The server computes sha256 itself; client hashes are ignored                                                                                                                                                                               | T-16             |
| Budget drain                                                 | No sign-in (spec §9 #34): per-visitor daily quotas; per-run caps ($1.00 audit, $0.60 question); reserve-then-settle; global stop in `budget.stop_at`                                                                                       | T-15, T-25, T-31 |
| Secret leakage                                               | Env only via `src/lib/env.ts`; never `NEXT_PUBLIC_`; logs redact secret-like keys and never include rows                                                                                                                                   | review + CI grep |
| Database exposure                                            | Server-only connection; RLS on every table with no public policies; Supabase Data API off                                                                                                                                                  | migration test   |

## Data retention

Uploads, cubes, runs, steps, findings, questions and answers are deleted after 72 hours by the daily cron. The
original file never leaves the browser; only the compressed canonical dataset is stored.

## Controls added with the AI layer

| Threat                        | Control                                                                                                                      | Where                                                  |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Prompt injection in cells     | Data only inside `<data>` blocks; instruction-like cells reported as Security findings; agents can only name catalogue tools | `server/agents/agent.ts`, `engine/safety/injection.ts` |
| Prompt injection in questions | Code screen before any model (`refused`, 422), then the guard agent                                                          | `server/guards/question.ts`                            |
| Questions about one person    | The value linker spots names from masked columns and refuses by code                                                         | `engine/linker/linker.ts`                              |
| Model-invented numbers        | Grounding blocks any number code did not compute                                                                             | `engine/grounding/grounding.ts`                        |
| Hostile SQL from the SQL key  | One SELECT only, no recursion or blocked functions, in-memory copy without personal columns, 2 s kill, empty environment     | `server/sql/sandbox.ts`                                |
| Runaway spend                 | Global stop in one SQL statement; per-run caps checked before each call; quotas per visitor                                  | `server/budget/*`, `server/guards/quotas.ts`           |
| Visitor identity              | No passcode or session cookie (§9 #34); quotas key on HMAC(SESSION_SECRET, first forwarded IP + UTC day), so no IP is stored | `server/session/session.ts`                            |
| Corrupt uploads               | Server re-decompresses under a cap, re-validates schema and limits, computes its own sha256                                  | `engine/dataset/codec.ts`                              |
