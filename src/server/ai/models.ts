import "server-only";

/**
 * Agent roles and their model settings (spec §5.2). Haiku-class ("fast") by default; the roles where
 * reasoning quality decides the outcome use the strong model. Model ids come from MODEL_FAST / MODEL_STRONG.
 */
export type Tier = "fast" | "strong";

export const AGENT_ROLES = [
  "table_finder",
  "semantic_typer",
  "domain_classifier",
  "cube_architect",
  /** Retired from the audit by Amendment A1; kept so runs and samples stored before it still load. */
  "orchestrator",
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

export interface RoleConfig {
  tier: Tier;
  maxOutputTokens: number;
  temperature: number;
  timeoutMs: number;
}

/**
 * Owner, 2026-11-27 (spec §9 #33): every agent call may read and write up to 20,000 tokens. Limits are
 * ceilings, not costs: you pay for the tokens actually used, and replies are typically 100–2,500 tokens.
 */
export const TOKEN_LIMIT = 20_000;

const fast = (timeoutMs = 300_000): RoleConfig => ({
  tier: "fast",
  maxOutputTokens: TOKEN_LIMIT,
  temperature: 0,
  timeoutMs,
});
const strong = (timeoutMs = 300_000): RoleConfig => ({
  tier: "strong",
  maxOutputTokens: TOKEN_LIMIT,
  temperature: 0.1,
  timeoutMs,
});

export const ROLE_CONFIG: Record<AgentRole, RoleConfig> = {
  table_finder: fast(),
  semantic_typer: fast(),
  domain_classifier: fast(),
  cube_architect: strong(),
  orchestrator: strong(),
  ai_analyst: strong(),
  specialist: fast(),
  skeptic: fast(),
  reporter: strong(),
  question_guard: fast(),
  plan_key: fast(),
  sql_key: fast(),
  arbiter: strong(),
  answer_writer: fast(),
  typed_judge: fast(),
  judge: strong(),
};
