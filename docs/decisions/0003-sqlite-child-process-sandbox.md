# 0003 · Key 2 runs SQL in node:sqlite inside a killable child process

- **Status:** accepted · 2026-11-27 · retired: the app has no SQL key and no sandbox
- **Context:** The SQL key wrote arbitrary SELECTs. They were not to touch the real database, read personal
  columns, or run forever. PGlite was tested: 1.2 s start, ~1 GB memory, and no reliable timeout.
- **Decision:** `src/server/sql/sandbox.ts` parsed the query (one SELECT, no `WITH RECURSIVE`, no blocked
  functions), then ran it on an in-memory SQLite copy in a separate Node process whose environment held only `NODE_ENV`,
  killed after 2 s. Personal (masked) and special-category columns were not copied at all.
- **Consequences:** ~2 ms start, hard kill, and privacy by construction. Needed `node:sqlite` and child processes
  on the Vercel runtime.
