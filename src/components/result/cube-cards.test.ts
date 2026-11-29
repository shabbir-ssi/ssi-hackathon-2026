import { describe, expect, it } from "vitest";
import { buildCube } from "@/engine/cube/build";
import { headcount, headcountCube } from "@/engine/cube/fixtures";
import { suppressSmallGroups } from "@/engine/cube/suppress";
import { cubeView } from "@/engine/cube/view";
import { cubeCards } from "./cube-cards";

/** The Data Analysis tab's cube cards: one per cube of the set, plus dropped designs; old results still show. */
const cells = buildCube(headcountCube, headcount);
const named = { ...headcountCube, name: "headcount_by_dept", subject: "Headcount by department" };

describe("cube cards", () => {
  it("makes one card per cube with what a row is, its groupings, measures and a sample", () => {
    const { cards, dropped } = cubeCards({
      cube: { status: "built", attempts: [], sample: [] },
      cubes: {
        built: [
          cubeView({ definition: named, cells, design: 2 }),
          cubeView({ definition: headcountCube, cells }),
        ],
        dropped: [{ name: "by_grade", subject: "Pay by grade", reason: "grain (grade) is not unique" }],
      },
    });
    expect(cards).toHaveLength(2);
    expect(cards[0]).toMatchObject({
      title: "Headcount by department",
      name: "headcount_by_dept",
      rowMeans: "one month + dept",
      factType: "periodic snapshot",
      groupings: ["total", "month", "dept", "month × dept"],
      measures: [{ label: "sum(headcount)", tone: "warn" }],
      badge: "Redone by Sonnet",
      cellCount: cells.length,
    });
    expect(cards[0]?.sample.by).toEqual(["month"]);
    expect(cards[0]?.sample.rows[0]).toEqual({ month: "2026-01-31", headcount: "15" });
    expect(cards[1]).toMatchObject({ title: "headcount", badge: null });
    expect(dropped).toEqual([expect.objectContaining({ name: "by_grade" })]);
  });

  it("shows hidden cells as hidden, with the cube's privacy floor", () => {
    const privateCube = { ...named, privacy: { minGroupSize: 5 } };
    const hidden = suppressSmallGroups(cells, 5);
    const { cards } = cubeCards({
      cube: { status: "built", attempts: [], sample: [] },
      cubes: { built: [cubeView({ definition: privateCube, cells: hidden })], dropped: [] },
    });
    expect(cards[0]?.privacy).toBe(5);
    expect(cards[0]?.sample.rows[0]?.headcount).toBe("hidden (< 5)");
  });

  it("shows a result stored before cube sets: its one cube and HR's derived cube", () => {
    const { cards, dropped } = cubeCards({
      cube: {
        status: "built",
        definition: headcountCube,
        attempts: [],
        sample: cells.slice(0, 2),
        derived: { definition: named, sample: cells.slice(0, 1) },
      },
    });
    expect(cards.map((c) => c.name)).toEqual(["headcount", "headcount_by_dept"]);
    expect(cards[0]?.cellCount).toBeNull();
    expect(dropped).toEqual([]);
  });
});
