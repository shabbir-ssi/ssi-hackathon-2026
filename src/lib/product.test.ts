import { describe, expect, it } from "vitest";
import { STANDARDS } from "@/components/marketing/content";
import { CLAUDE_AGENT_COUNT, NODES } from "@/server/workflows/graph";
import { isActivePath, KEY_FACTS, KEY_POINTS, NAV_LINKS, opensInNewTab } from "./product";

describe("home key points", () => {
  it("shows the four-step flow, each step short", () => {
    expect(KEY_POINTS.map((p) => p.icon)).toEqual(["system1", "agents", "verify", "keys"]);
    for (const p of KEY_POINTS) expect(p.text.split(/\s+/).length).toBeLessThanOrEqual(16);
  });

  it("states the Claude agent count the code actually runs", () => {
    expect(KEY_POINTS[1].title).toBe(`System 2 · ${CLAUDE_AGENT_COUNT} orchestrated Claude agents`);
    expect(KEY_POINTS[1].text).toContain("Vercel AI SDK");
    expect(CLAUDE_AGENT_COUNT).toBe(NODES.filter((n) => n.kind === "agent").length + 2);
  });

  it("names only standards the app lists as followed", () => {
    const followed = STANDARDS.join(" ");
    for (const name of ["Kimball", "NIST", "ISO 30414", "OWASP"]) {
      expect(followed).toContain(name);
      expect(KEY_FACTS).toContain(name);
    }
  });

  it("states that personal data is masked and secrets stay on the server", () => {
    expect(KEY_FACTS).toContain("personal data masked; secrets stay server-side");
  });
});

describe("main navigation", () => {
  it("lists the app pages, then the outside write-ups, in order", () => {
    expect(NAV_LINKS.map((l) => l.label)).toEqual([
      "Audit a file",
      "Scoring",
      "Why trust this",
      "Design Artifact",
      "Technical Artifact",
      "Spec File",
    ]);
  });

  it("opens only the documents (spec and artifacts) in a new tab", () => {
    for (const link of NAV_LINKS) expect(link.external).toBe(opensInNewTab(link.href));
    expect(NAV_LINKS.filter((l) => l.external).map((l) => l.label)).toEqual([
      "Design Artifact",
      "Technical Artifact",
      "Spec File",
    ]);
  });

  it("matches the current page and its children, and home only exactly", () => {
    expect(isActivePath("/", "/")).toBe(true);
    expect(isActivePath("/", "/scoring")).toBe(false);
    expect(isActivePath("/trust", "/trust")).toBe(true);
    expect(isActivePath("/trust", "/trust/evals")).toBe(true);
    expect(isActivePath("/trust", "/trustworthy")).toBe(false);
    expect(isActivePath("/scoring", null)).toBe(false);
  });
});
