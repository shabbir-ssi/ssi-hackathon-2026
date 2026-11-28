import "server-only";

/**
 * Agent roles and their model settings (spec §5.2). Haiku-class ("fast") by default; the roles where
 * reasoning quality decides the outcome use the strong model. Model ids come from MODEL_FAST / MODEL_STRONG.
 */
export type Tier = "fast" | "strong";

export const AGENT_ROLES = [
  "cube_architect",
  "ai_analyst",
  "specialist",
  "skeptic",
  "reporter",
  "question_guard",
  "plan_key",
  "sql_key",
  "arbiter",
  "answer_writer",
  /** System 1's fallback answerer (spec §5.10.1): Haiku, low effort, the same request and schema as Jev. */
  "typed_judge",
  /** Eval only: scores reports against the rubric in the live eval suite. */
  "judge",
] as const;
export type AgentRole = (typeof AGENT_ROLES)[number];

/**
 * Reasoning effort, sent to the gateway as `reasoning_effort` (spec §5.2, §9 #27: the gateway validates it,
 * `low` … `max`, and forwards it). Classification and routing run at low, Haiku's other roles at medium, and
 * every call on Sonnet at high, including an escalation or a redo of a Haiku role.
 */
export type Effort = "low" | "medium" | "high";

export interface RoleConfig {
  tier: Tier;
  effort: Effort;
  maxOutputTokens: number;
  temperature: number;
  timeoutMs: number;
}

/**
 * Owner, 2026-11-27 (spec §9 #33): every agent call may read and write up to 20,000 tokens. Limits are
 * ceilings, not costs: you pay for the tokens actually used, and replies are typically 100–2,500 tokens.
 */
export const TOKEN_LIMIT = 20_000;

const fast = (effort: Effort = "medium", timeoutMs = 300_000): RoleConfig => ({
  tier: "fast",
  effort,
  maxOutputTokens: TOKEN_LIMIT,
  temperature: 0,
  timeoutMs,
});
const strong = (timeoutMs = 300_000): RoleConfig => ({
  tier: "strong",
  effort: "high",
  maxOutputTokens: TOKEN_LIMIT,
  temperature: 0.1,
  timeoutMs,
});

/** Haiku first for the cube design and the report: one Sonnet redo follows code's feedback (AC-17, AC-31). */
export const ROLE_CONFIG: Record<AgentRole, RoleConfig> = {
  cube_architect: fast(),
  ai_analyst: strong(),
  specialist: fast(),
  skeptic: fast(),
  reporter: fast(),
  question_guard: fast("low"),
  plan_key: fast("low"),
  sql_key: fast(),
  arbiter: strong(),
  answer_writer: fast("low"),
  typed_judge: fast("low"),
  judge: strong(),
};

/** The effort of one attempt: the role's own on its tier, high on Sonnet. */
export const effortOf = (role: AgentRole, tier: Tier): Effort =>
  tier === "strong" ? "high" : ROLE_CONFIG[role].effort;
