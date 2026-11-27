# 0002 · The audit is one durable step that never retries; Ask runs in the request

- **Status:** accepted · 2026-11-27
- **Context:** Vercel Workflows retries a failed step up to 3 times by default. Retrying an audit would pay for the
  same model calls again against a $25 budget. Ask must return its answer in the HTTP response within ~10 s.
- **Decision:** `auditWorkflow` runs one `"use step"` that executes the whole pipeline, writes every model call
  and event to `steps` as it goes, and on any error marks the run failed, settles the reservation and throws
  `FatalError` (no retry). Ask runs synchronously inside `POST /api/ask` with a per-question cap ($0.05 at the time; $0.60 since spec §9 #33).
- **Consequences:** No double spending and a simple failure story; a run's progress streams from `steps`
  (`GET /api/runs/[id]/stream`). The trade-off is coarse durability: a crash mid-audit means re-running the audit.
