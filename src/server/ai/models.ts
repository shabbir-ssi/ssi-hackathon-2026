import "server-only";

/**
 * Agent roles and their model settings (spec §5.2). Haiku-class ("fast") by default; the four roles where
 * reasoning quality decides the outcome use the strong model. Model ids come from MODEL_FAST / MODEL_STRONG.
 */
export type Tier = "fast" | "strong";

export const AGENT_ROLES = [
  "table_finder",
  "semantic_typer",
  "domain_classifier",
  "cube_architect",
  "orchestrator",
  "specialist",
  "skeptic",
  "reporter",
  "question_guard",
  "plan_key",
  "sql_key",
  "arbiter",
  "answer_writer",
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

const fast = (maxOutputTokens: number, timeoutMs = 30_000): RoleConfig => ({
  tier: "fast",
  maxOutputTokens,
  temperature: 0,
  timeoutMs,
});
const strong = (maxOutputTokens: number, timeoutMs = 60_000): RoleConfig => ({
  tier: "strong",
  maxOutputTokens,
  temperature: 0.1,
  timeoutMs,
});

export const ROLE_CONFIG: Record<AgentRole, RoleConfig> = {
  table_finder: fast(600),
  // ~25 output tokens per column: 4,000 covers ~160 columns (~320 after the doubled retry), wide workbooks too.
  semantic_typer: fast(4000),
  domain_classifier: fast(400),
  cube_architect: strong(2000),
  orchestrator: strong(1200),
  specialist: fast(2500),
  skeptic: fast(3000),
  reporter: strong(1500),
  question_guard: fast(800),
  // Measured 2026-11-27: simple questions need 100–250 output tokens, hard ones up to ~1,250.
  plan_key: fast(1200),
  sql_key: fast(2000),
  arbiter: strong(800),
  answer_writer: fast(500),
  judge: strong(1500),
};
