import { describe, expect, it } from "vitest";
import { DATASETS } from "./datasets";

describe("public datasets list", () => {
  const all = DATASETS.flatMap((g) => g.items);

  it("links every dataset over https, once, and only CSV files (§9 #36)", () => {
    for (const d of all) {
      expect(d.url.startsWith("https://")).toBe(true);
      expect(d.type).toBe("CSV");
      expect(d.url).not.toMatch(/\.(xlsx|zip|json|xml)(\?|$)/i);
    }
    expect(new Set(all.map((d) => d.url)).size).toBe(all.length);
  });

  it("caps portal slices at 10,000 rows, and says so in the name where a dataset is larger", () => {
    const slices = all.filter((x) => x.url.includes("$limit="));
    expect(slices.length).toBeGreaterThan(10);
    for (const d of slices) expect(Number(new URL(d.url).searchParams.get("$limit"))).toBe(10_000);
    expect(all.some((d) => d.name.includes("50k"))).toBe(false);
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
