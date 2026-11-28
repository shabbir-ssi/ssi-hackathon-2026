# Evals

Three layers (spec §3, §7):

1. **Deterministic suites** (`bun run evals:ci`, no model calls, $0). Vitest files in `evals/*.eval.test.ts`:
   NIST math, planted-defect detectors with clean twins, domain packs with hand-computed answers, golden Q&A
   with recorded plans, determinism. They run in CI and in `bun run build`, so a failing eval blocks a deploy.
   Results are written to `evals/results/*.json` and shown on the app's "Why trust this" page.
2. **Live agent suites** (`bun run evals:ai`, promptfoo). Domain detection, cube design, question planning,
   refusals and injection. Run on demand; outputs are recorded so later runs replay for free.
3. **Runtime checks** on every run: schema validity, verifier reproduction, key agreement, grounding, the
   determinism hash and guardrail events, shown on the result screen.

## NIST accuracy (AC-5)

`evals/math.eval.test.ts` runs the engine on 18 NIST StRD datasets in `evals/fixtures/nist/` and scores each
value by its log relative error (LRE, the number of matching significant digits). The floor is 9 digits.
Three values are limited by their data, and only they get a lower floor:

| Value                      | Floor | Why                                                                                                      |
| -------------------------- | ----- | -------------------------------------------------------------------------------------------------------- |
| NumAcc4 standard deviation | 8     | Inputs like 10000000.2 have no exact double; ≈ 8.3 digits is the ceiling for any double-precision engine |
| Wampler4 coefficients      | 7     | Degree-5 fit; certified standard errors up to 2e5 on coefficients equal to 1                             |
| Wampler5 coefficients      | 5     | Same design with 100× the noise; standard errors up to 2e7                                               |

Residual SD and R² for both Wampler sets are still held to 9. Filip (degree 10) is excluded: NIST notes it
needs more than double precision. OLS uses column-scaled Householder QR with one step of iterative refinement.

## Planted-defect detectors (AC-6)

`evals/detectors.eval.test.ts` runs every §5.9.2 detector on 40 seeded files with planted defects and on
each file's clean twin (same seed, no defect). Files are real CSV and go through the app's own parser. Uploads
are CSV only (spec §9 #36) and a CSV carries no formulas, so the three formula detectors
(`hardcoded_constant`, `inconsistent_formula`, `range_omits_adjacent`) are scored on one-sheet datasets with
formulas built in code instead; on an uploaded CSV they report "not applicable". A detector passes with recall ≥ 0.95, precision ≥ 0.90 and zero hits on clean twins.
Generators live in `evals/generators/` (one per detector). Limit: the defects are synthetic, so this proves
each rule does what it says; it does not measure precision on messy real-world files.

The same suite holds the Amendment A1 tools (spec §10.5) to the same bars. Structure defects (AC-35:
`constant_column`, `hidden_nulls`, `duplicate_ignoring_id`, `id_gaps`) and relationship defects (AC-36:
`threshold_dependency`, `functional_dependency`, `conditional_constant`, `noise_column`, `collinear_pair`)
are scored on every call the audit plans for the tool (`auditCalls`), so a hit on any other column or pair
counts against precision. The noise generator spreads its values evenly by construction (one draw per equal
slice of the range): a KS test rejects 5% of honest uniform samples by design, and the eval measures the
detector, not that 5%. Two more cases: shape-based `outliers` flags nothing on a skewed measure, does not
run on a 15-value scale or a two-value rating, and flags one planted extreme (AC-37); and every planned
check on 100,000 rows × 60 columns finishes within 30 seconds (AC-45). `bun evals/profile-checks.ts` prints
the time per tool on that file.

## Domain packs (AC-7)

`evals/domains.eval.test.ts` runs each MVP pack on one labelled file in `evals/fixtures/domains/<pack>/`.
Every check in the pack must run and fire on its planted rows, and every metric must equal the answer in
`expected.json`. Those answers come from `build_fixtures.py`, which computes them with plain arithmetic
from the formulas in spec §5.9.4 and never calls the engine; regenerate with
`python3 -I evals/fixtures/domains/build_fixtures.py`. Values match to 1e-9 relative (summation order can
change the last bits of a float).

The suite also runs every code check on the fictional HR snapshot in
`evals/fixtures/domains/hr-snapshot/` (spec §10.9): 1,500 invented people, 34 columns, no date column. Its
defects are planted and counted by `evals/generators/hr-snapshot.ts`, never by a tool, and each result code
finds on its own must fire with the planted count while nothing else fires. Regenerate with
`bun evals/build-hr-snapshot.ts`; the eval fails if the committed CSV differs from the generator's output.
`bun evals/explore-hr-snapshot.ts` lists what is flagged and not run on it.

## Adding a case

- Detector: add a generator to `evals/generators/` and list it in `evals/generators/index.ts`.
- Domain pack: extend `build_fixtures.py` (data, planted rows, independently computed answers) and rerun it.
- Q&A: add `{ question, expected }` to `evals/fixtures/qa/<sample>.json`.

## Other deterministic suites

- **Golden Q&A (AC-11):** `evals/qa.eval.test.ts` replays 60 recorded metric plans and SQL queries over two
  labelled files; both keys must agree with answers computed in `evals/fixtures/qa/build_qa.py`.
- **Determinism (AC-19):** `evals/determinism.eval.test.ts` audits the same file five times with recorded agent
  replies; fact-sheet hashes and accepted findings must be identical.

## Live agent suite (AC-33)

`bun run evals:ai` runs `evals/ai/agents.live.test.ts` through the real gateway (about $1; on demand, never in
CI): domain detection on about 30 labelled files, cube designs, Q&A answer types, refusals and injection, and
reports scored by a rubric judge. See ADR 0004.
