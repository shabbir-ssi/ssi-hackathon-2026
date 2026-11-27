import { describe, expect, it } from "vitest";
import { DATASETS } from "./datasets";

describe("public datasets list", () => {
  const all = DATASETS.flatMap((g) => g.items);

  it("links every dataset over https, once, with a known file type", () => {
    for (const d of all) {
      expect(d.url.startsWith("https://")).toBe(true);
      expect(["CSV", "XLSX", "ZIP"]).toContain(d.type);
    }
    expect(new Set(all.map((d) => d.url)).size).toBe(all.length);
  });

  it("keeps portal slices under the 100,000-row upload limit", () => {
    for (const d of all.filter((x) => x.url.includes("$limit="))) {
      expect(Number(new URL(d.url).searchParams.get("$limit"))).toBeLessThanOrEqual(100_000);
    }
  });

  it("covers every domain pack except the generic one", () => {
    expect(DATASETS.map((g) => g.domain)).toEqual([
      "General ledger",
      "Accounts payable",
      "Accounts receivable",
      "Sales orders",
      "Sales pipeline",
      "HR",
      "Projects & timesheets",
    ]);
  });
});
