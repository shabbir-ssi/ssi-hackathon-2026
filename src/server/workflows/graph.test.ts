import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AGENT_ROLES } from "../ai/models";
import { EDGES, mermaid, NODES } from "./graph";

/** The README diagrams and the Agents panel both come from graph.ts; this keeps the README from drifting. */
describe("agent graph", () => {
  const readme = readFileSync(join(process.cwd(), "README.md"), "utf8");

  it.each(["audit", "ask"] as const)("the README shows the current %s flow", (flow) => {
    expect(readme).toContain(mermaid(flow));
  });

  it("only links nodes that exist", () => {
    const ids = new Set(NODES.map((n) => n.id));
    for (const [from, to] of EDGES) expect(ids.has(from) && ids.has(to)).toBe(true);
  });

  it("names only real agent roles", () => {
    for (const n of NODES.filter((x) => x.kind === "agent")) expect(AGENT_ROLES).toContain(n.id);
  });
});
