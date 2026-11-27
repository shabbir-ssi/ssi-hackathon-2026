import { describe, expect, it } from "vitest";
import { CAPS } from "@/server/budget/run-budget";
import { NODES } from "@/server/workflows/graph";
import { isActivePath, KEY_POINTS, NAV_LINKS } from "./product";

describe("home key points", () => {
  it("has six points of at most 8 words each", () => {
    expect(KEY_POINTS).toHaveLength(6);
    for (const p of KEY_POINTS) expect(p.text.split(/\s+/).length).toBeLessThanOrEqual(8);
  });

  it("states the agent count and the audit cap the code actually uses", () => {
    const agents = NODES.filter((n) => n.kind === "agent").length;
    expect(KEY_POINTS[0].text).toContain(`${agents} specialised agents`);
    expect(KEY_POINTS[5].text).toContain(`$${CAPS.audit.toFixed(2)} per audit`);
  });
});

describe("main navigation", () => {
  it("lists the app pages, then the outside write-ups, in order", () => {
    expect(NAV_LINKS.map((l) => l.label)).toEqual([
      "Audit a file",
      "Features",
      "Scoring",
      "Why trust this",
      "Research Artifact",
      "Technical Artifact",
      "Spec File",
    ]);
  });

  it("opens only the hosted artifact write-ups in a new tab", () => {
    for (const link of NAV_LINKS) expect(link.external).toBe(link.href.startsWith("/artifacts/"));
  });

  it("matches the current page and its children, and home only exactly", () => {
    expect(isActivePath("/", "/")).toBe(true);
    expect(isActivePath("/", "/features")).toBe(false);
    expect(isActivePath("/trust", "/trust")).toBe(true);
    expect(isActivePath("/trust", "/trust/evals")).toBe(true);
    expect(isActivePath("/trust", "/trustworthy")).toBe(false);
    expect(isActivePath("/features", null)).toBe(false);
  });
});
