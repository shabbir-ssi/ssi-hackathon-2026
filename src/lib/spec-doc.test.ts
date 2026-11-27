import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseSpec, slug } from "./spec-doc";
import { SPEC_FILE } from "./product";

describe("parseSpec", () => {
  it("splits headings from text and ignores # lines inside code fences", () => {
    const blocks = parseSpec("# Title\nintro\n\n## Part one\n```\n# not a heading\n```\n### Small");
    expect(blocks).toEqual([
      { kind: "heading", level: 1, text: "Title", id: "title" },
      { kind: "text", text: "intro" },
      { kind: "heading", level: 2, text: "Part one", id: "part-one" },
      { kind: "text", text: "```\n# not a heading\n```" },
      { kind: "heading", level: 3, text: "Small", id: "small" },
    ]);
  });

  it("makes stable anchor ids", () => {
    expect(slug("5.7 Constraints & limits")).toBe("5-7-constraints-limits");
  });

  it("parses the real spec, starting with its title", () => {
    const blocks = parseSpec(readFileSync(join(process.cwd(), SPEC_FILE), "utf8"));
    expect(blocks[0]).toMatchObject({ kind: "heading", level: 1 });
    expect(blocks.filter((b) => b.kind === "heading").length).toBeGreaterThan(10);
  });
});
