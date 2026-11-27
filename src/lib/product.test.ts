import { describe, expect, it } from "vitest";
import { isActivePath, NAV_LINKS } from "./product";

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

  it("marks only absolute https links as external", () => {
    for (const link of NAV_LINKS) expect(link.external).toBe(link.href.startsWith("https://"));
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
