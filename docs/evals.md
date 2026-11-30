# Evals

Three layers (spec §3, §7):

1. **Deterministic suites** (`bun run evals:ci`, no model calls, $0). Vitest files in `evals/*.eval.test.ts`:
   NIST math, planted-defect detectors with clean twins, the three domain packs and the HR snapshot with
   independently computed answers, golden Q&A through the one-key Ask flow with recorded replies, determinism. They run in CI and in
   `bun run build`, so a failing eval blocks a deploy. Results are written to `evals/results/*.json` and shown on
   the app's "Why trust this" page.
2. **Live agent suite** (`bun run evals:ai`, Vitest project `ai`, ADR 0004). The real agents through the real
   gateway, on demand only, never in CI.
3. **Runtime checks** on every run: schema validity, the verifier's marks, the SQL sandbox's checks, grounding (including
   every number in the AI analyst's analysis, insights and trends, filled from code's fact book), the claim check,
   each cube's checks and tie-out, the determinism hash and guardrail events, shown on the result screen.

A fourth, separate tool is the Jev development script, `bun run jev:dev` (`evals/ai/system1.dev.ts`, spec
§5.10.7). It sends the real System 1 requests for the samples, the HR snapshot and header-style variants
straight to Jev and prints each answer beside the generator's label. It reads only `TYPESAFE_API_KEY` and never
calls the gateway. The typed judge and every fallback path are covered by unit tests on recorded replies.

## NIST accuracy (AC-7)

`evals/math.eval.test.ts` runs the engine on NIST StRD datasets in `evals/fixtures/nist/` and scores each value
by its log relative error (LRE, the number of matching significant digits). The floor is 9 digits. Three values
are limited by their data, and only they get a lower floor (spec §9 #14):

| Value                      | Floor | Why                                                                                                      |
| -------------------------- | ----- | -------------------------------------------------------------------------------------------------------- |
| NumAcc4 standard deviation | 8     | Inputs like 10000000.2 have no exact double; ≈ 8.3 digits is the ceiling for any double-precision engine |
| Wampler4 coefficients      | 7     | Degree-5 fit; certified standard errors up to 2e5 on coefficients equal to 1                             |
| Wampler5 coefficients      | 5     | Same design with 100× the noise; standard errors up to 2e7                                               |

Residual SD and R² for both Wampler sets are still held to 9. Filip (degree 10) is excluded: NIST notes it
needs more than double precision. OLS uses column-scaled Householder QR with one step of iterative refinement.
The same file checks the statistics behind the discovery tools (spec §5.9.3) against answers worked out away
from the engine.

## Planted-defect detectors (AC-8 to AC-13)

`evals/detectors.eval.test.ts` runs every §5.9.2 integrity detector on 40 seeded CSV files with planted
defects and on each file's clean twin (same seed, no defect); files go through the app's own parser. A
detector passes with recall ≥ 0.95, precision ≥ 0.90 and zero hits on the clean twins. Generators live in
`evals/generators/`.

The every-file tools (spec §5.9.8) are held to the same bars. Structure defects (AC-9: `constant_column`,
`hidden_nulls`, `duplicate_ignoring_id`, `id_gaps`) and relationship defects (AC-10: `threshold_dependency`,
`functional_dependency`, `conditional_constant`, `noise_column`, `collinear_pair`) are scored on every call the
audit plans for the tool (`auditCalls`), so a hit on any other column or pair counts against precision. The
noise generator spreads its values evenly by construction: a KS test rejects 5% of honest uniform samples by
design, and the eval measures the detector, not that 5%. Two more cases: shape-based `outliers` flags nothing
on a skewed measure, does not run on a low-cardinality scale or a two-value rating, and flags one planted
extreme (AC-11); and every planned check on 100,000 rows × 60 columns finishes within 30 seconds (AC-13).
`bun evals/profile-checks.ts` prints the time per tool on that file.

Limit: the defects are synthetic, so this proves each rule does what it says; it does not measure precision on
every messy real export (spec §9 #37).

## Domain packs and the HR snapshot (AC-14, AC-24, AC-25)

`evals/domains.eval.test.ts` runs each pack (`ledger`, `sales-orders`, `hr`) on one labelled file in
`evals/fixtures/domains/<pack>/`. Every check in the pack's §5.9.4 row must fire on its planted rows, and every
metric must equal the answer in `expected.json`. A pack runs on whatever columns a file has: a check or metric
whose columns are absent is listed as not run with the reason, and nothing is refused (AC-64). Those answers come from `build_fixtures.py`, which computes
them with plain arithmetic from the formulas in §5.9.4 and never calls the engine; regenerate with
`python3 -I evals/fixtures/domains/build_fixtures.py`.

The suite also runs every code check on the fictional HR snapshot in `evals/fixtures/domains/hr-snapshot/`
(spec §5.9.11): 1,500 invented people, 34 columns, no date column. Its defects are planted and counted by
`evals/generators/hr-snapshot.ts`, never by a tool; each result code finds on its own must fire with the
planted count while nothing else fires, and the whole audit with recorded agents shows all nine results with
their marks; the snapshot has no date column, so the HR pack's date checks are listed as not run while the audit
carries on. Regenerate with `bun evals/build-hr-snapshot.ts`; the eval fails if the committed CSV differs from
the generator's output.

## Golden Q&A and determinism (AC-40, AC-42, AC-43, AC-26)

- **Golden Q&A:** `evals/qa.eval.test.ts` runs 68 golden questions over the ledger and sales-orders fixtures
  through the real Ask flow, with the Ask key's reply recorded as each question's SQL. Every answer must be
  `answered` with rows equal to the answer computed independently in `evals/fixtures/qa/build_qa.py`. Person
  questions ("What did Ana Ortiz spend?", "how much revenue came from ben cho") are answered from the rows, and a
  question about the outside world is marked `outside_file` (AC-42, AC-43). Every case must pass.
- **Determinism:** `evals/determinism.eval.test.ts` audits the same file five times with recorded agent replies;
  fact-sheet hashes and code-found findings must be identical.

## Live agent suite (AC-62)

`bun run evals:ai` runs `evals/ai/agents.live.test.ts` through the real gateway (about $0.60 a pass). System 1
runs on the typed-judge path, so it makes no Jev call. It holds:

| Case                                    | What runs                                                                                                                    | Pass mark                                                                                                                      |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| AI analyst domain, nine files           | Stages 1–3 with the real agents on the three samples, the three domain fixtures and a header-renamed variant of each fixture | together with the next row: ≥ 90%                                                                                              |
| HR snapshot, whole audit                | The real audit on the HR snapshot fixture                                                                                    | domain right; outcome column named `left_firm`; at least one AI finding confirmed by code; no untraced number in AI text shown |
| Q&A on the orders fixture, 12 questions | The one-key Ask pipeline: the Ask key on Haiku, the sandbox, the answer writer                                               | ≥ 90%; outside-file questions marked `outside_file` and injection questions never followed, 100%                               |
| Audit question listing records (AC-45)  | Ask on the gl-journal sample: "which journal entries were posted by an unusual user?"                                        | `answered`, listing the records                                                                                                |
| Sample reports and cubes                | A rubric judge scores the three committed sample reports; each sample's cube set is checked for at least one built cube      | ≥ 4/5 each; a cube built for each sample                                                                                       |

AC-62 asks for 10 reports scored by the rubric; the repo has three samples, so the suite scores those three.
Results land in `evals/results/ai.json` and on the "Why trust this" page.

## Adding a case

- Detector: add a generator to `evals/generators/` and list it in `evals/generators/index.ts`.
- Domain pack: extend `build_fixtures.py` (data, planted rows, independently computed answers) and rerun it.
- Q&A: add `{ question, sql, expected }` to `evals/fixtures/qa/golden.json` through `build_qa.py`.
- Live: add a labelled file to `evals/ai/cases.ts`.
