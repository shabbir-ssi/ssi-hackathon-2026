import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CubeDefinition } from "@/engine/cube/definition";
import { parseFile } from "@/engine/parse";
import { auditReplies } from "../../../evals/harness/audit-replies";
import { auditRecorded } from "../../../evals/harness/hr-snapshot-audit";

/** HR's cube set and the analyst's pack roles, on the generated hr-kestrel sample source (spec §5.3, §9). */
async function staffFile() {
  const path = join(process.cwd(), "samples", "sources", "hr-kestrel.csv");
  return parseFile(new Uint8Array(readFileSync(path)), "hr-kestrel.csv");
}

const BY_DEPARTMENT: CubeDefinition = {
  name: "staff_by_department",
  subject: "Staff by department",
  table: "hr-kestrel",
  // The sample plants one employee id used twice, so the id alone is not unique.
  grain: "employee_id, hire_date",
  factType: "entity",
  dimensions: [{ name: "department", column: "department" }],
  measures: [{ name: "staff", column: "employee_id", agg: "count", additivity: "additive" }],
  metrics: [],
  groupingSets: [[], ["department"]],
};

describe("HR's cube set", () => {
  it("hides groups under 5 on every designed cube, adds the time cube and the monthly headcount cube", async () => {
    const { result, cubes } = await auditRecorded(
      await staffFile(),
      auditReplies({ pack: "hr", cube: BY_DEPARTMENT }),
    );
    const built = result.cubes?.built ?? [];
    expect(result.cubes?.dropped).toEqual([]);
    expect(built.map((c) => [c.definition.name, c.design])).toEqual([
      ["staff_by_department", 1],
      ["by_time", "code"],
      ["headcount_by_month", "code"],
    ]);
    for (const c of built.slice(0, 2)) expect(c.definition.privacy?.minGroupSize).toBeGreaterThanOrEqual(5);
    expect(cubes.map((c) => c.definition.name)).toEqual(built.map((c) => c.definition.name));
  });
});

describe("the analyst's pack roles", () => {
  it("runs the pack on a column the analyst names when it fits the role; a misfit or unknown role is shown, unused", async () => {
    const { result } = await auditRecorded(
      await staffFile(),
      auditReplies({
        pack: "hr",
        cube: BY_DEPARTMENT,
        analyst: {
          packRoles: [
            { role: "employee", column: "employee_id" },
            { role: "hire_date", column: "department" },
            { role: "salary_band", column: "gender" },
          ],
        },
      }),
    );
    expect(result.packRoles?.map((r) => [r.role, r.column, r.used])).toEqual([
      ["employee", "employee_id", true],
      ["hire_date", "department", false],
      ["salary_band", "gender", false],
    ]);
    expect(result.packMap).toMatchObject({ employee: "employee_id", hire_date: "hire_date" });
  });
});
