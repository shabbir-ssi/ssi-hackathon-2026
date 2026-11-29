import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { headcountCube } from "@/engine/cube/fixtures";
import type { CubeCell } from "@/engine/cube/build";
import type { Db } from "../client";
import { resetTables, testDb } from "../test-db";
import { listCubes, replaceCubes } from "./results";
import { insertUpload } from "./uploads";

/** The `cubes` table holds one row per cube of an upload's set; a re-audit replaces the set. */
let database: Db;
beforeAll(async () => {
  database = await testDb();
});
afterEach(async () => resetTables(database));

const cell: CubeCell = { set: [], key: {}, measures: { headcount: 18 }, metrics: {}, rows: 6, entities: 3 };
const named = (name: string) => ({
  definition: { ...headcountCube, name, subject: `About ${name}` },
  cells: [cell],
});

describe("replaceCubes", () => {
  it("stores every cube of a set with its name, subject and grain, and replaces the set on a re-audit", async () => {
    const { id } = await insertUpload(database, {
      fileName: "staff.csv",
      sha256: "e".repeat(64),
      format: "csv",
      gz: new Uint8Array([1]),
    });
    await replaceCubes(database, id, [named("by_dept"), named("by_month"), named("by_grade")]);
    const first = await listCubes(database, id);
    expect(first.map((c) => c.definition.name).sort()).toEqual(["by_dept", "by_grade", "by_month"]);
    expect(first[0]?.definition).toMatchObject({
      subject: expect.stringMatching(/^About /),
      grain: "month, dept",
    });
    expect(first[0]?.cells).toEqual([cell]);

    await replaceCubes(database, id, [named("by_location")]);
    expect((await listCubes(database, id)).map((c) => c.definition.name)).toEqual(["by_location"]);
  });
});
