# 0004 · Live agent evals run in Vitest, not promptfoo

- **Status:** accepted · 2026-11-27
- **Context:** Live agent evals must test the prompts that run in production. Promptfoo would need the prompts copied into YAML
  or a custom provider, so evals could drift from the code that runs in production.
- **Decision:** `evals/ai/agents.live.test.ts` (Vitest project `ai`, `bun run evals:ai`) calls the real agents
  through the gateway with the AC-62 thresholds: the AI analyst's domain ≥ 90% on the labelled files, the outcome
  column named and an AI finding confirmed by code on the HR snapshot, no untraced number in AI text, Q&A ≥ 90%
  with 100% refusals and injection, reports ≥ 4/5 by a rubric judge. System 1 runs on the typed-judge path there;
  the only direct Jev run is `bun run jev:dev`.
  Deterministic suites stay in `bun run evals:ci` and gate every build.
- **Consequences:** One source of truth for prompts and one less dependency. Results land in `evals/results/ai.json`
  and on the "Why trust this" page. Costs about $0.60 per pass, so it runs on demand only.
