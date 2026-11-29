/**
 * The agent graph (spec §5.3). The README diagram and the in-app Agents panel are both
 * generated from this list, so they cannot drift from what the workflows run.
 */
export interface GraphNode {
  id: string;
  label: string;
  /** `system1`: typed questions answered by Jev first, then by the typed judge (spec §5.3 "Agent graph"). */
  kind: "agent" | "code" | "system1";
  model?: "fast" | "strong";
  flow: "audit" | "ask";
  /** Agents one node stands for (the three interpreters share a node and a template). */
  roles?: number;
}

export const NODES: GraphNode[] = [
  { id: "parse", label: "Parse + safety (browser)", kind: "code", flow: "audit" },
  {
    id: "system1",
    label: "System 1 (first pick, column readings, injection screen; applicability labels; claim check)",
    kind: "system1",
    flow: "audit",
  },
  {
    id: "typed_judge",
    label: "Typed judge (Claude answers what Jev left unsure)",
    kind: "agent",
    model: "fast",
    flow: "audit",
  },
  { id: "profile", label: "Profiler + data card", kind: "code", flow: "audit" },
  {
    id: "cube_architect",
    label: "Cube architect (a cube set; Sonnet redo per rejected cube)",
    kind: "agent",
    model: "fast",
    flow: "audit",
  },
  { id: "cube_builder", label: "Cube builder + tie-out (each cube)", kind: "code", flow: "audit" },
  { id: "tools", label: "Every catalogue check + analysis", kind: "code", flow: "audit" },
  {
    id: "ai_analyst",
    label: "AI analyst (domain, roles, findings, notes, insights, questions)",
    kind: "agent",
    model: "strong",
    flow: "audit",
  },
  { id: "verifier", label: "Verifier (ticks what code confirms)", kind: "code", flow: "audit" },
  {
    id: "specialist",
    label: "Interpreters (business rules, integrity, statistics)",
    kind: "agent",
    model: "fast",
    flow: "audit",
    roles: 3,
  },
  { id: "skeptic", label: "Skeptic (votes, Sonnet tie-break)", kind: "agent", model: "fast", flow: "audit" },
  { id: "reporter", label: "Reporter (Sonnet redo)", kind: "agent", model: "fast", flow: "audit" },
  { id: "grounding", label: "Grounding check", kind: "code", flow: "audit" },
  { id: "screen", label: "Code screen", kind: "code", flow: "ask" },
  { id: "linker", label: "Value linker", kind: "code", flow: "ask" },
  {
    id: "router",
    label: "System 1 router (go: straight to the keys)",
    kind: "system1",
    flow: "ask",
  },
  {
    id: "question_guard",
    label: "Question guard (on no go or unsure)",
    kind: "agent",
    model: "fast",
    flow: "ask",
  },
  { id: "plan_key", label: "Key 1: metric plan", kind: "agent", model: "fast", flow: "ask" },
  { id: "sql_key", label: "Key 2: SQL", kind: "agent", model: "fast", flow: "ask" },
  { id: "comparator", label: "Comparator", kind: "code", flow: "ask" },
  { id: "arbiter", label: "Arbiter (only on disagreement)", kind: "agent", model: "strong", flow: "ask" },
  { id: "answer_writer", label: "Answer writer", kind: "agent", model: "fast", flow: "ask" },
];

/** The Claude agents the spec counts (§5.2): one per agent node, three for the interpreters' node. */
export const CLAUDE_AGENT_COUNT = NODES.filter((n) => n.kind === "agent").reduce(
  (t, n) => t + (n.roles ?? 1),
  0,
);

export const EDGES: [string, string][] = [
  ["parse", "system1"],
  ["system1", "typed_judge"],
  ["system1", "profile"],
  ["typed_judge", "profile"],
  ["profile", "cube_architect"],
  ["profile", "tools"],
  ["profile", "ai_analyst"],
  ["cube_architect", "cube_builder"],
  ["cube_builder", "cube_architect"],
  ["tools", "verifier"],
  ["ai_analyst", "verifier"],
  ["cube_builder", "verifier"],
  ["verifier", "specialist"],
  ["verifier", "skeptic"],
  ["specialist", "reporter"],
  ["skeptic", "reporter"],
  ["system1", "skeptic"],
  ["reporter", "system1"],
  ["reporter", "grounding"],
  ["screen", "linker"],
  ["linker", "router"],
  ["router", "plan_key"],
  ["router", "sql_key"],
  ["router", "question_guard"],
  ["question_guard", "plan_key"],
  ["question_guard", "sql_key"],
  ["plan_key", "comparator"],
  ["sql_key", "comparator"],
  ["comparator", "arbiter"],
  ["comparator", "answer_writer"],
  ["arbiter", "answer_writer"],
];

/** Mermaid source for the README (agents rounded, code square, System 1 hexagonal). */
export function mermaid(flow: GraphNode["flow"]): string {
  const nodes = NODES.filter((n) => n.flow === flow);
  const ids = new Set(nodes.map((n) => n.id));
  const shape = (n: GraphNode) => {
    if (n.kind === "system1") return `${n.id}{{"${n.label}"}}`;
    return n.kind === "agent"
      ? `${n.id}(["${n.label}${n.model ? ` · ${n.model}` : ""}"])`
      : `${n.id}["${n.label}"]`;
  };
  const edges = EDGES.filter(([a, b]) => ids.has(a) && ids.has(b)).map(([a, b]) => `  ${a} --> ${b}`);
  return ["flowchart LR", ...nodes.map((n) => `  ${shape(n)}`), ...edges].join("\n");
}
