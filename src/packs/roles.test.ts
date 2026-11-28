import { describe, expect, it } from "vitest";
import { table } from "@/engine/cube/fixtures";
import type { Cell } from "@/engine/dataset/types";
import { outcomeCalls } from "@/engine/tools/candidates";
import { dataset, fill } from "@/engine/tools/fixtures";
import { getPack } from "./index";
import { confirmedRoles, readRole, readRoles, type DataRole } from "./role-readings";
import { mapRoles, withReadings } from "./roles";

/** T-39 (AC-39): the AI names a column's role; code runs a fit test and ticks the roles that pass. */
const ROWS = 40;
const staff = table(
  "staff",
  ["staff_id", "left", "comment", "sex", "age", "rating", "years", "pay", "health_condition", "flag"],
  fill(ROWS, (i): Cell[] => [
    i + 1,
    i % 5 === 0 ? 1 : 0,
    `free text ${i}`,
    i % 2 === 0 ? "F" : "M",
    20 + i,
    1 + (i % 4),
    i % 9,
    2000 + i * 37.5,
    i % 2 === 0 ? "a" : "b",
    i % 3 === 0 ? "yes" : "no",
  ]),
);
const withSpecial = {
  ...staff,
  columns: staff.columns.map((c) => (c.id === "health_condition" ? { ...c, specialCategory: true } : c)),
};
const read = (role: DataRole, column: string) =>
  readRole(withSpecial, { role, column, reason: "the AI's reason" });

describe("role fit tests", () => {
  it.each<[DataRole, string]>([
    ["outcome", "left"],
    ["protected", "sex"],
    ["protected", "age"],
    ["entity_id", "staff_id"],
    ["ordinal_scale", "rating"],
    ["tenure", "years"],
  ])("ticks %s on %s", (role, column) => {
    expect(read(role, column)).toEqual({ role, column, reason: "the AI's reason", verified: true });
  });

  it.each<[DataRole, string, RegExp]>([
    ["outcome", "comment", /exactly two distinct values/],
    ["protected", "pay", /2–20 values, or an age in years/],
    ["entity_id", "sex", /every row filled and unique/],
    ["ordinal_scale", "pay", /consecutive whole numbers/],
    ["ordinal_scale", "age", /at most 10 distinct values/],
    ["tenure", "sex", /numbers of zero or more/],
    ["outcome", "missing_column", /no column missing_column in staff/],
    ["protected", "health_condition", /special-category columns are never used/],
  ])("still shows %s on %s as the AI's reading, unticked, with the reason", (role, column, why) => {
    const reading = read(role, column);
    expect(reading).toMatchObject({ role, column, reason: "the AI's reason", verified: false });
    expect(reading.why).toMatch(why);
  });

  it("keeps every reading in the AI's order, once each", () => {
    const claims = [
      { role: "outcome" as const, column: "comment", reason: "a" },
      { role: "outcome" as const, column: "left", reason: "b", positive: "1", polarity: "adverse" as const },
      { role: "outcome" as const, column: "left", reason: "again" },
    ];
    expect(readRoles(withSpecial, claims)).toEqual([
      expect.objectContaining({ column: "comment", verified: false }),
      { role: "outcome", column: "left", reason: "b", verified: true, positive: "1", polarity: "adverse" },
    ]);
  });
});

describe("confirmed roles", () => {
  const readings = readRoles(withSpecial, [
    { role: "outcome", column: "left", reason: "who left", positive: "1" },
    { role: "protected", column: "sex", reason: "gender" },
    { role: "protected", column: "pay", reason: "not really" },
  ]);

  it("runs the outcome checks on a ticked outcome, with the AI's positive value as the cell holds it", () => {
    const confirmed = confirmedRoles(withSpecial, readings);
    expect(confirmed).toEqual({ table: "staff", outcome: "left", positive: 1, protected: ["sex"] });
    const plan = outcomeCalls(dataset(withSpecial), confirmed);
    expect(plan.calls.map((c) => c.tool)).toContain("class_balance");
    const rates = plan.calls.find((c) => c.tool === "group_rates");
    expect(rates?.args).toMatchObject({ outcome: "left", positive: 1, protected: ["sex"] });
  });

  it("lists the outcome checks as not run when the outcome failed its fit test", () => {
    const failed = readRoles(withSpecial, [{ role: "outcome", column: "comment", reason: "free text" }]);
    const confirmed = confirmedRoles(withSpecial, failed);
    expect(confirmed).toEqual({ table: "staff", protected: [] });
    const plan = outcomeCalls(dataset(withSpecial), confirmed);
    expect(plan.calls).toEqual([]);
    expect(plan.notRun.map((n) => n.reason)).toEqual(fill(3, () => "needs a confirmed outcome column"));
  });
});

describe("pack roles from System 1's readings (T-19, step 6)", () => {
  const orders = table(
    "orders",
    ["order_no", "party", "placed", "qty", "amount", "note", "health_condition"],
    fill(ROWS, (i): Cell[] => [`SO-${i}`, `c${i % 4}`, "2026-01-05", i + 1, 10 * i, `n${i}`, "x"]),
  );
  const guarded = {
    ...orders,
    columns: orders.columns.map((c) => (c.id === "health_condition" ? { ...c, specialCategory: true } : c)),
  };
  const roles = getPack("sales-orders").roles;

  it("uses a reading whose column has the role's type, over the header rules", () => {
    const headers = mapRoles(roles, guarded);
    expect(headers.customer).toBeUndefined();
    const map = withReadings(roles, guarded, headers, { customer: "party", order_date: "placed" });
    expect(map).toMatchObject({ customer: "party", order_date: "placed", order: "order_no" });
  });

  it("ignores a reading that fails the type fit test, names a special-category column or no column", () => {
    const headers = mapRoles(roles, guarded);
    const map = withReadings(roles, guarded, headers, {
      quantity: "note",
      customer: "health_condition",
      amount: "missing",
    });
    expect(map).toEqual(headers);
  });

  it("frees a column the header rules gave to another role", () => {
    const headers = mapRoles(roles, guarded);
    expect(headers.quantity).toBe("qty");
    const map = withReadings(roles, guarded, headers, { unit_price: "qty" });
    expect(map.unit_price).toBe("qty");
    expect(map.quantity).toBeUndefined();
  });
});
