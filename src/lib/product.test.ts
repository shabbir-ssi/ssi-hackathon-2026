import { describe, expect, it } from "vitest";
import { STANDARDS } from "@/components/marketing/content";
import { NODES } from "@/server/workflows/graph";
import { isActivePath, KEY_POINTS, NAV_LINKS, opensInNewTab } from "./product";

describe("home key points", () => {
  it("has six points of at most 8 words each", () => {
    expect(KEY_POINTS).toHaveLength(6);
    for (const p of KEY_POINTS) expect(p.text.split(/\s+/).length).toBeLessThanOrEqual(8);
  });

  it("states the agent count the code actually runs", () => {
    const agents = NODES.filter((n) => n.kind === "agent").length;
    expect(KEY_POINTS[0].text).toContain(`${agents} orchestrated AI agents`);
  });

  it("names only standards the app lists as followed", () => {
    const followed = STANDARDS.join(" ");
    for (const name of ["Kimball", "NIST", "ISO 30414", "OWASP"]) expect(followed).toContain(name);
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

  it("opens only the documents (spec and artifacts) in a new tab", () => {
    for (const link of NAV_LINKS) expect(link.external).toBe(opensInNewTab(link.href));
    expect(NAV_LINKS.filter((l) => l.external).map((l) => l.label)).toEqual([
      "Research Artifact",
      "Technical Artifact",
      "Spec File",
    ]);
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
