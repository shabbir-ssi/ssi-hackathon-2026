import type { Cell } from "@/engine/dataset/types";
import {
  csv,
  evenSpread,
  int,
  normal,
  pick,
  rng,
  round,
  type Defect,
  type Plant,
  type Random,
} from "./shared";

/**
 * Relationship defects (spec §5.9.8, AC-10): a category decided by a cut point, two one-to-one columns, a
 * gap that is fixed inside one category only, a column of uniform noise, and a collinear pair. Every file
 * shares the same base staff columns, none of which trips any relationship tool; the clean twin replaces
 * the planted relationship with an ordinary, noisy one. Scored on every call the audit plans.
 */
const BASE = ["staff_id", "age", "tenure", "salary", "dept", "site"];
const TABLE = "staff";

interface Person {
  age: number;
  tenure: number;
  salary: number;
}

function people(r: Random, n: number): Person[] {
  return Array.from({ length: n }, () => {
    const age = Math.min(64, Math.max(19, Math.round(40 + 9 * normal(r))));
    const tenure = Math.floor((age - 18) * r() * 0.8);
    return { age, tenure, salary: round(Math.exp(10.2 + 0.03 * tenure + 0.35 * normal(r))) };
  });
}

/** The base columns plus the defect's own, as a CSV file. */
function file(r: Random, staff: Person[], extra: Record<string, Cell[]>, plants: Plant[]) {
  const names = Object.keys(extra);
  const rows = staff.map((p, i): Cell[] => [
    5001 + i,
    p.age,
    p.tenure,
    p.salary,
    pick(r, ["Finance", "Sales", "Support", "Build", "People"]),
    pick(r, ["Leeds", "York", "Hull"]),
    ...names.map((name) => extra[name]?.[i] ?? null),
  ]);
  return { bytes: csv([...BASE, ...names], rows), fileName: `${TABLE}.csv`, plants };
}

const pairPlant = (a: string, b: string): Plant[] => [{ where: `${TABLE}.${a} ~ ${b}` }];

export const thresholdDependency: Defect = {
  tool: "threshold_dependency",
  args: {},
  make(seed, dirty) {
    const r = rng(seed);
    const staff = people(r, int(r, 300, 600));
    const cut = int(r, 15, 21);
    const rise = staff.map(() => int(r, 11, 25));
    // Clean twin: the rating follows the rise only loosely, so the two ranges overlap.
    const rating = rise.map((v) => (v + (dirty ? 0 : int(r, -3, 3)) >= cut ? 4 : 3));
    return file(r, staff, { rise_pct: rise, rating }, dirty ? pairPlant("rise_pct", "rating") : []);
  },
};

const GRADES = ["Associate", "Analyst", "Senior", "Principal", "Director"];

export const functionalDependency: Defect = {
  tool: "functional_dependency",
  args: {},
  make(seed, dirty) {
    const r = rng(seed);
    const staff = people(r, int(r, 300, 600));
    const level = staff.map(() => int(r, 1, 5));
    // Clean twin: one row in ten carries a different title, so the columns are not one-to-one.
    const title = level.map((v) => (dirty || r() > 0.1 ? GRADES[v - 1] : pick(r, GRADES)) ?? null);
    const plants = dirty ? pairPlant("grade_level", "grade_title") : [];
    return file(r, staff, { grade_level: level, grade_title: title }, plants);
  },
};

export const conditionalConstant: Defect = {
  tool: "conditional_constant",
  args: {},
  make(seed, dirty) {
    const r = rng(seed);
    const staff = people(r, int(r, 300, 600));
    const prior = staff.map(() => int(r, 0, 5));
    // Coded two ways: with no earlier job the career is always tenure + 1; elsewhere the gap varies.
    const career = staff.map((p, i) => p.tenure + (dirty && prior[i] === 0 ? 1 : int(r, 0, 15)));
    const planted = dirty ? prior.flatMap((v, row) => (v === 0 ? [{ row, column: "prior_jobs" }] : [])) : [];
    return file(r, staff, { prior_jobs: prior, career_years: career }, planted);
  },
};

export const noiseColumn: Defect = {
  tool: "noise_column",
  args: {},
  make(seed, dirty) {
    const r = rng(seed);
    const staff = people(r, int(r, 1500, 2200));
    const noise = evenSpread(r, staff.length, [100, 1500]);
    // Clean twin: the rate is a real one, derived from the salary.
    const rate = staff.map((p, i) =>
      dirty ? (noise[i] ?? 0) : round((p.salary / 260) * (0.9 + 0.2 * r()), 2),
    );
    return file(r, staff, { daily_rate: rate }, dirty ? [{ where: `${TABLE}.daily_rate` }] : []);
  },
};

export const collinearPair: Defect = {
  tool: "collinear_pair",
  args: {},
  make(seed, dirty) {
    const r = rng(seed);
    const staff = people(r, int(r, 300, 600));
    // Clean twin: the package depends on much more than the salary.
    const factor = () => (dirty ? 1.05 + 0.06 * r() : 0.3 + 3 * r());
    const annual = staff.map((p) => round(p.salary * factor()));
    return file(r, staff, { package_value: annual }, dirty ? pairPlant("salary", "package_value") : []);
  },
};
