import { describe, expect, it } from "vitest";
import { buildCube, slice } from "./build";
import type { CubeDefinition } from "./definition";
import { checkProposal } from "./design-loop";
import { table } from "./fixtures";
import { suppressSmallGroups } from "./suppress";

/** T-24 (AC-24, suppression part): any group under 5 people is hidden, and cannot be recovered by subtraction. */

const people = (dept: string, team: string, n: number, start: number) =>
  Array.from({ length: n }, (_, i) => [`E${start + i}`, dept, team, 50_000 + i * 1000]);

const staff = table(
  "staff",
  ["employee_id", "dept", "team", "salary"],
  [
    ...people("Sales", "East", 6, 0),
    ...people("Sales", "West", 3, 100),
    ...people("Sales", "North", 7, 200),
    ...people("Ops", "Core", 8, 300),
  ],
);

const staffCube: CubeDefinition = {
  table: "staff",
  grain: "employee_id",
  factType: "entity",
  dimensions: [
    { name: "dept", column: "dept" },
    { name: "team", column: "team" },
  ],
  measures: [
    { name: "employees", column: "employee_id", agg: "count", additivity: "additive" },
    { name: "payroll", column: "salary", agg: "sum", additivity: "additive" },
  ],
  metrics: [{ name: "avg_salary", formula: "payroll / employees", parts: ["payroll", "employees"] }],
  groupingSets: [[], ["dept"], ["dept", "team"]],
  privacy: { minGroupSize: 5 },
};

describe("small-group suppression", () => {
  const cells = suppressSmallGroups(buildCube(staffCube, staff));
  const teams = slice(cells, ["dept", "team"]);
  const team = (name: string) => teams.find((c) => c.key.team === name);

  it("hides every number for a group under 5 people", () => {
    expect(team("West")).toMatchObject({ suppressed: true, measures: { employees: null, payroll: null } });
    expect(team("West")?.metrics.avg_salary).toBeNull();
  });

  it("hides the smallest sibling too, so Sales minus the visible teams cannot reveal West", () => {
    expect(team("East")?.suppressed).toBe(true);
    expect(team("North")?.suppressed).toBeUndefined();
    expect(team("North")?.measures.employees).toBe(7);
  });

  it("leaves groups of 5 or more alone", () => {
    expect(team("Core")?.measures.employees).toBe(8);
    expect(slice(cells, ["dept"]).every((c) => !c.suppressed)).toBe(true);
  });

  it("is applied by the design loop when the cube declares privacy", () => {
    const checked = checkProposal(staffCube, staff);
    if (!("cells" in checked)) throw new Error(checked.problems.join("; "));
    expect(checked.cells.filter((c) => c.suppressed)).toHaveLength(2);
  });
});
