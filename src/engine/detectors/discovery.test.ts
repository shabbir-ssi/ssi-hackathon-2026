import { describe, expect, it } from "vitest";
import { columns, fill, random } from "../tools/fixtures";
import { runTool } from "../tools/registry";

const N = 400;
const next = random(5);
const int = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1));

describe("conditional_constant", () => {
  const prior = fill(N, () => int(0, 4));
  const here = fill(N, () => int(0, 20));
  // Coded two ways: with no earlier employer the career is always one year longer than the time here.
  const career = here.map((v, i) => (prior[i] === 0 ? v + 1 : v + int(0, 15)));
  const data = columns({
    prior_employers: prior,
    years_here: here,
    career_years: career,
    site: fill(N, () => ["North", "South"][int(0, 1)] ?? null),
    other: fill(N, () => int(0, 50)),
  });
  const run = (args: Record<string, unknown>) =>
    runTool(data, "conditional_constant", { table: "t", ...args });
  const planted = prior.flatMap((v, i) => (v === 0 ? [i] : []));

  it("flags every row of the group whose gap is one fixed value", () => {
    const out = run({ a: "years_here", b: "career_years" });
    expect(out.hits.map((h) => h.row)).toEqual(planted);
    expect(out.measures).toMatchObject({ ordered: 1, by: "prior_employers", hits: planted.length });
    expect(out.hits[0]?.detail).toMatch(/career_years − years_here is always 1 when prior_employers = 0/);
  });

  it("gives the same answer whichever way round the pair is named, or with the category named", () => {
    expect(run({ a: "career_years", b: "years_here" }).hits).toHaveLength(planted.length);
    expect(run({ a: "years_here", b: "career_years", by: "prior_employers" }).hits).toHaveLength(
      planted.length,
    );
    expect(run({ a: "years_here", b: "career_years", by: "site" }).hits).toEqual([]);
  });

  it("passes a pair that is not ordered and is not run on text", () => {
    expect(run({ a: "years_here", b: "other" }).measures).toMatchObject({ ordered: 0, hits: 0 });
    expect(run({ a: "site", b: "other" }).reason).toBe("both columns must hold numbers");
  });

  it("passes when the gap is fixed in every group (nothing is coded differently)", () => {
    const flat = columns({ k: fill(60, (i) => i % 2), a: fill(60, (i) => i), b: fill(60, (i) => i + 3) });
    expect(runTool(flat, "conditional_constant", { table: "t", a: "a", b: "b" }).hits).toEqual([]);
  });
});

describe("arithmetic_identity", () => {
  const net = fill(N, () => int(100, 900));
  const tax = fill(N, () => int(5, 90));
  const qty = fill(N, () => int(1, 12));
  const broken = [7, 120, 301];
  const gross = net.map((v, i) => v + (tax[i] ?? 0) + (broken.includes(i) ? 50 : 0));
  const data = columns({
    net,
    tax,
    gross,
    qty,
    line_total: net.map((v, i) => v * (qty[i] ?? 0)),
    copy_of_net: net,
    mostly_zero: fill(N, (i) => (i === 9 ? 4 : 0)),
    other: fill(N, () => int(0, 1000)),
  });
  const run = (cols?: string[]) =>
    runTool(data, "arithmetic_identity", { table: "t", ...(cols ? { columns: cols } : {}) });

  it("finds a sum and lists the rows that break it", () => {
    const out = run(["net", "tax", "gross", "other"]);
    expect(out.hits.map((h) => h.row)).toEqual(broken);
    expect(out.hits[0]).toMatchObject({ column: "gross" });
    expect(out.measures).toMatchObject({ identities: 1, identity_1: "gross = net + tax" });
  });

  it("finds a product that holds in every row: an identity with no exceptions", () => {
    const out = run(["net", "qty", "line_total"]);
    expect(out.hits).toEqual([]);
    expect(out.measures).toMatchObject({ identities: 1, identity_1: "line_total = net × qty" });
  });

  it("does not mistake a copy plus a near-empty column for arithmetic", () => {
    expect(run(["net", "copy_of_net", "mostly_zero"]).measures.identities).toBe(0);
  });

  it("checks every numeric column by default and is not run on fewer than three", () => {
    // gross = net + tax and line_total = net × qty, each found again through the copy of net.
    expect(run().measures.identities).toBe(4);
    expect(run(["net", "tax", "copy_of_net"]).measures.identities).toBe(0);
    const two = columns({ a: [1, 2, 3], b: [2, 3, 4], c: ["x", "y", "z"] });
    expect(runTool(two, "arithmetic_identity", { table: "t" }).applicable).toBe(false);
  });

  it("allows the stated tolerance on money", () => {
    const money = columns({
      a: fill(50, (i) => i + 0.105),
      b: fill(50, (i) => i * 2 + 0.2),
      c: fill(50, (i) => Math.round((i * 3 + 0.305) * 100) / 100),
    });
    const out = runTool(money, "arithmetic_identity", { table: "t" });
    expect(out.measures.identities).toBe(1);
    expect(out.hits).toEqual([]);
  });
});
