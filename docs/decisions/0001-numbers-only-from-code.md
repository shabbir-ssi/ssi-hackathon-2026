# 0001 · Numbers come only from code; models choose, code computes

- **Status:** accepted · 2026-11-27
- **Context:** General AI assistants answer data questions confidently and are often wrong. The product's value is
  that every number can be trusted.
- **Decision:** Models never compute or type a data value. They pick from a fixed catalogue (packs, tools, cube
  measures) and write prose with `{{placeholders}}`. Code runs every tool, re-runs each proposed finding
  (`src/engine/verify`), fills placeholders and blocks any number it can't trace (`src/engine/grounding`). The AI
  analyst's analysis, insights and data trends cite keys of a fact book that code computes from the file
  (`src/engine/facts`); code fills every value. Every answer is computed twice — a metric plan on the cube of the
  file's set that key 1 names, and an independent SQL query — and compared by code.
- **Consequences:** Agents are cheaper (small structured outputs) and safer (a hallucinated number cannot reach
  the screen). The cost is a fixed catalogue: questions outside it get a SQL-only answer labelled "one path", or
  "not answerable".
