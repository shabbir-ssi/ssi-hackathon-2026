/**
 * Friendly names for the steps of a run (spec §5.6): "Jev · column reading: posted_by" instead of
 * `system1:column`, "Typed judge (Claude)" instead of `typed_judge`, "Interpreter" instead of `specialist`.
 * Pure, so the live feed and the Agents panel name steps the same way.
 */
const JOB_NAME: Record<string, string> = {
  domain: "domain pick",
  column: "column reading",
  injection: "injection screen",
  applicability: "check applies?",
  claim: "claim check",
  route: "question route",
};

const AGENT_NAME: Record<string, string> = {
  typed_judge: "Typed judge (Claude)",
  specialist: "Interpreter",
  ai_analyst: "AI analyst",
  cube_architect: "Cube architect",
  skeptic: "Skeptic",
  reporter: "Reporter",
  restater: "Restater",
  question_guard: "Question guard",
  plan_key: "Key 1: metric planner",
  sql_key: "Key 2: SQL writer",
  arbiter: "Arbiter",
  answer_writer: "Answer writer",
};

/** `system1:column` → "column"; any other agent → "". */
export const jobOf = (agent: string) => (agent.startsWith("system1:") ? agent.slice("system1:".length) : "");

/** "column reading" for `column`; an unknown job is shown in words. */
export const jobName = (job: string) => JOB_NAME[job] ?? job.replaceAll("_", " ");

function words(id: string): string {
  const text = id.replaceAll("_", " ").trim();
  return text ? `${text[0]?.toUpperCase()}${text.slice(1)}` : "Step";
}

/** Subjects worth naming: a column, never a sentence or finding id (those read as noise). */
function subjectPart(job: string, subject?: string): string {
  if (!subject || (job !== "column" && job !== "injection")) return "";
  return `: ${subject}`;
}

/** "Jev · column reading: posted_by", "Typed judge (Claude)", "Interpreter", "Cube architect". */
export function stepName(agent: string, subject?: string): string {
  const job = jobOf(agent);
  if (job || agent === "system1") return `Jev · ${jobName(job || "domain")}${subjectPart(job, subject)}`;
  return AGENT_NAME[agent] ?? words(agent);
}

/** Why a typed question went to Claude instead of using Jev's answer (spec §5.10.6), in a few words. */
export const TRIGGER_TEXT: Record<string, string> = {
  review_band: "Jev was unsure",
  kill_switch: "System 1 is switched off",
  missing_key: "Jev is not configured",
  jev_error: "Jev returned an error",
  timeout: "Jev timed out",
  rate_limited: "Jev was busy",
  invalid_reply: "Jev's reply was not valid",
  jev_failures: "Jev failed three times this run",
  token_cap: "the run's Jev token cap was reached",
  s1_stop: "the System 1 budget stop was reached",
};

export const triggerText = (trigger?: string) => (trigger ? (TRIGGER_TEXT[trigger] ?? trigger) : "");
