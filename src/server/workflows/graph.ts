/**
 * The agent graph (spec §5.3, staged by §10.8). The README diagram and the in-app Agents panel are both
 * generated from this list, so they cannot drift from what the workflows run.
 */
export interface GraphNode {
  id: string;
  label: string;
  kind: "agent" | "code";
  model?: "fast" | "strong";
  flow: "audit" | "ask";
}

export const NODES: GraphNode[] = [
  { id: "parse", label: "Parse + safety (browser)", kind: "code", flow: "audit" },
  { id: "semantic_typer", label: "Semantic typer", kind: "agent", model: "fast", flow: "audit" },
  { id: "profile", label: "Profiler + data card", kind: "code", flow: "audit" },
  {
    id: "domain_classifier",
    label: "Domain classifier (first pick)",
    kind: "agent",
    model: "fast",
    flow: "audit",
  },
  { id: "cube_architect", label: "Cube architect", kind: "agent", model: "strong", flow: "audit" },
  { id: "cube_builder", label: "Cube builder + tie-out", kind: "code", flow: "audit" },
  { id: "tools", label: "Every catalogue check + analysis", kind: "code", flow: "audit" },
  {
    id: "ai_analyst",
    label: "AI analyst (domain, roles, findings, notes)",
    kind: "agent",
    model: "strong",
    flow: "audit",
  },
  { id: "verifier", label: "Verifier (ticks what code confirms)", kind: "code", flow: "audit" },
  {
    id: "specialist",
    label: "Specialists (interpret: domain, integrity, statistics)",
    kind: "agent",
    model: "fast",
    flow: "audit",
  },
  { id: "skeptic", label: "Skeptic", kind: "agent", model: "fast", flow: "audit" },
  { id: "reporter", label: "Reporter", kind: "agent", model: "strong", flow: "audit" },
  { id: "grounding", label: "Grounding check", kind: "code", flow: "audit" },
  { id: "screen", label: "Code screen", kind: "code", flow: "ask" },
  { id: "linker", label: "Value linker", kind: "code", flow: "ask" },
  { id: "question_guard", label: "Question guard", kind: "agent", model: "fast", flow: "ask" },
  { id: "plan_key", label: "Key 1: metric plan", kind: "agent", model: "fast", flow: "ask" },
  { id: "sql_key", label: "Key 2: SQL", kind: "agent", model: "fast", flow: "ask" },
  { id: "comparator", label: "Comparator", kind: "code", flow: "ask" },
  { id: "arbiter", label: "Arbiter (only on disagreement)", kind: "agent", model: "strong", flow: "ask" },
  { id: "answer_writer", label: "Answer writer", kind: "agent", model: "fast", flow: "ask" },
];

export const EDGES: [string, string][] = [
  ["parse", "semantic_typer"],
  ["parse", "domain_classifier"],
  ["semantic_typer", "profile"],
  ["domain_classifier", "profile"],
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
  ["reporter", "grounding"],
  ["screen", "linker"],
  ["linker", "question_guard"],
  ["question_guard", "plan_key"],
  ["question_guard", "sql_key"],
  ["plan_key", "comparator"],
  ["sql_key", "comparator"],
  ["comparator", "arbiter"],
  ["comparator", "answer_writer"],
  ["arbiter", "answer_writer"],
];

/** Mermaid source for the README (agents rounded, code square). */
export function mermaid(flow: GraphNode["flow"]): string {
  const nodes = NODES.filter((n) => n.flow === flow);
  const ids = new Set(nodes.map((n) => n.id));
  const shape = (n: GraphNode) =>
    n.kind === "agent" ? `${n.id}(["${n.label}${n.model ? ` · ${n.model}` : ""}"])` : `${n.id}["${n.label}"]`;
  const edges = EDGES.filter(([a, b]) => ids.has(a) && ids.has(b)).map(([a, b]) => `  ${a} --> ${b}`);
  return ["flowchart LR", ...nodes.map((n) => `  ${shape(n)}`), ...edges].join("\n");
}
