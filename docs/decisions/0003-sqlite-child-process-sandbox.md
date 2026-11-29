# 0003 · Key 2 runs SQL in node:sqlite inside a killable child process

- **Status:** accepted · 2026-11-27
- **Context:** The SQL key writes arbitrary SELECTs. They must not touch the real database, read personal
  columns, or run forever. PGlite was tested: 1.2 s start, ~1 GB memory, and no reliable timeout.
- **Decision:** `src/server/sql/sandbox.ts` parses the query (one SELECT, no `WITH RECURSIVE`, no blocked
  functions), then runs it on an in-memory SQLite copy in a separate Node process whose environment holds only `NODE_ENV`,
  killed after 2 s. Personal (masked) and special-category columns are not copied at all.
- **Consequences:** ~2 ms start, hard kill, and privacy by construction. Needs `node:sqlite` and child processes
  on the Vercel runtime; without them Ask answers by one path.
