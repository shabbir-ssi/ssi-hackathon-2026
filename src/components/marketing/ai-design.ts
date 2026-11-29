import { CLAUDE_AGENT_COUNT } from "@/server/workflows/graph";

/**
 * How the AI is arranged and kept honest, in plain words, for "Why trust this" and the Trust panel (spec §5.2,
 * §5.10, §5.6): System 1 (Jev) with the typed-judge fallback and its bands, the Claude agents, code's checks,
 * and what each outside processor receives.
 */
export const AI_DESIGN = {
  parts: [
    {
      title: "System 1: Jev decides fast",
      text: "TypeSafe's Jev, a fast typed model, makes six kinds of quick decision: the domain first pick, what each column holds, the injection screen, whether a check applies, the claim check and the Ask route.",
    },
    {
      title: "Bands: act, review, hand off",
      text: "Each answer gets a band from its probability. Act: Jev was sure and its answer is used. Review: Jev was unsure, so the typed judge (Claude) answers the same question. Hand off: neither was sure, so the AI analyst or the question guard decides.",
    },
    {
      title: `System 2: ${CLAUDE_AGENT_COUNT} Claude agents reason`,
      text: "The AI analyst and the Arbiter run on Sonnet. The cube architect, three interpreters, Skeptic, Reporter and typed judge, and in Ask the question guard, two keys and answer writer, run on Haiku, with a Sonnet redo or tie-break when code rejects their work.",
    },
    {
      title: "Code verifies and computes",
      text: "Tested code computes every number, runs every check on every column, marks each AI result verified, no support or not checkable, and traces every number in the prose back to code.",
    },
    {
      title: "Claim checks and applicability labels",
      text: "Jev reads each sentence of the report against code's facts; a flagged sentence is rewritten once by Sonnet. On a check with a precondition, Jev labels whether it applies, and the Skeptic weighs the label.",
    },
    {
      title: "Ask: router, then two keys",
      text: "Code screens the question, then Jev routes it: straight to two independent keys (a metric plan and a SQL query), or to the question guard. Code compares the keys; the Arbiter settles a disagreement.",
    },
  ],
  processors: [
    {
      name: "Claude (Anthropic), through the LiteLLM gateway",
      receives:
        "The data card (column types, ranges, masked top values), the column profile, at most 5 masked sample values per column and at most 50 rows of cube slices. Never a raw row, never a special-category column.",
    },
    {
      name: "TypeSafe's Jev (System 1)",
      receives:
        "Column headers and types, filled share and distinct count in words, at most 5 masked samples per unmasked column (none for a masked column), at most 20 lines of computed facts, and your question after code's screen. Never a row or a cube slice.",
    },
  ],
} as const;
