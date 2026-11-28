import type { Cell } from "@/engine/dataset/types";
import { csv, evenSpread, int, normal, pick, rng, sample, type Random } from "./shared";

/**
 * The fictional HR snapshot (spec §5.9.11, AC-25): one row per person at one point in time, no date column.
 * Every name and value is invented. The defects below are planted on purpose and counted here, by the
 * generator, so the eval compares the tools with counts they did not produce.
 */
export const HR_SNAPSHOT = { table: "staff_snapshot", rows: 1500, seed: 20261128 };

const RATING_CUT = 20;
const AGE_FLOOR = 21;
const DEGREE_LEVEL = 3;
const TOO_YOUNG = 9;
const ID_SKIPS = 12;

/** One of `items`, chosen with the given weights. */
function weighted<T>(r: Random, items: readonly T[], weights: readonly number[]): T {
  let roll = r() * weights.reduce((a, b) => a + b, 0);
  const index = weights.findIndex((w) => (roll -= w) < 0);
  return items[index < 0 ? items.length - 1 : index] as T;
}

const SCORE = [1, 2, 3, 4];
const SCORE_WEIGHTS = [0.19, 0.2, 0.31, 0.3];
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

interface Person {
  education: number;
  age: number;
  family: string;
  extra: string;
  grade: number;
  prior: number;
  firm: number;
  rise: number;
  pay: number;
}

function person(r: Random): Person {
  const education = weighted(r, [1, 2, 3, 4, 5], [0.12, 0.2, 0.38, 0.25, 0.05]);
  const drawn = clamp(Math.round(37 + 9 * normal(r)), 18, 60);
  // A degree-level education is never held under 21 here; the planted rows below break exactly this.
  const age = education >= DEGREE_LEVEL && drawn < AGE_FLOOR ? int(r, AGE_FLOOR, 24) : drawn;
  const grade = weighted(r, [1, 2, 3, 4, 5], [0.36, 0.34, 0.16, 0.09, 0.05]);
  return {
    education,
    age,
    family: weighted(r, ["single", "partnered", "separated"], [0.32, 0.46, 0.22]),
    extra: r() < 0.28 ? "yes" : "no",
    grade,
    prior: weighted(r, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [12, 30, 12, 11, 10, 6, 5, 5, 5, 4]),
    firm: Math.floor(Math.min(age - 18, 40) * r() ** 1.5),
    rise: 11 + Math.floor(15 * r() ** 1.6),
    pay: Math.round(Math.exp(7.6 + 0.28 * grade + 0.35 * normal(r))),
  };
}

/** The chance of leaving: higher for single people and for those working extra hours (both planted). */
const leaves = (r: Random, p: Person) =>
  r() < 0.07 * (p.family === "single" ? 2.2 : 1) * (p.extra === "yes" ? 2.4 : 1) ? "Yes" : "No";

const COLUMNS: [header: string, value: (r: Random, p: Person) => Cell][] = [
  ["staff_id", () => 0],
  ["age_years", (_r, p) => p.age],
  ["sex", (r) => (r() < 0.42 ? "F" : "M")],
  ["family_status", (_r, p) => p.family],
  ["education_level", (_r, p) => p.education],
  ["study_field", (r) => pick(r, ["science", "commerce", "arts", "engineering", "law", "other"])],
  ["division", (r) => weighted(r, ["Research", "Commercial", "People"], [0.62, 0.32, 0.06])],
  [
    "job_family",
    (r) => pick(r, ["analyst", "technician", "advisor", "planner", "lead", "agent", "clerk", "head"]),
  ],
  ["job_grade", (_r, p) => p.grade],
  ["commute_km", (r) => clamp(Math.round(Math.exp(1.8 + 0.8 * normal(r))), 1, 60)],
  ["travel_frequency", (r) => weighted(r, ["never", "sometimes", "often"], [0.1, 0.71, 0.19])],
  ["monthly_pay", (_r, p) => p.pay],
  ["annual_package", (r, p) => Math.round(p.pay * 12 * (1.02 + 0.12 * r()))],
  ["shift_rate", () => 0],
  ["day_rate", () => 0],
  ["contract_rate", () => 0],
  ["record_count", () => 1],
  ["eligible_flag", () => "Y"],
  ["weekly_hours", () => 40],
  ["salary_rise_pct", (_r, p) => p.rise],
  ["review_rating", (_r, p) => (p.rise >= RATING_CUT ? 4 : 3)],
  ["prior_employers", (_r, p) => p.prior],
  ["years_at_firm", (_r, p) => p.firm],
  // Coded two ways: with no earlier employer the career is always one year more than the time here.
  ["career_years", (r, p) => p.firm + (p.prior === 0 ? 1 : int(r, 0, 15))],
  ["years_in_post", (r, p) => Math.floor(p.firm * r())],
  ["years_since_promotion", (r, p) => Math.floor(p.firm * r())],
  ["workplace_score", (r) => weighted(r, SCORE, SCORE_WEIGHTS)],
  ["role_score", (r) => weighted(r, SCORE, SCORE_WEIGHTS)],
  ["team_score", (r) => weighted(r, SCORE, SCORE_WEIGHTS)],
  ["balance_score", (r) => weighted(r, SCORE, [0.05, 0.23, 0.61, 0.11])],
  ["extra_hours", (_r, p) => p.extra],
  ["training_days", (r) => int(r, 0, 6)],
  ["share_plan_tier", (r) => weighted(r, [0, 1, 2, 3], [0.43, 0.4, 0.11, 0.06])],
  ["left_firm", leaves],
];

export const HR_HEADERS = COLUMNS.map(([header]) => header);
const at = (header: string) => HR_HEADERS.indexOf(header);
const NOISE: [header: string, range: [number, number], decimals: number][] = [
  ["shift_rate", [30, 100], 2],
  ["day_rate", [100, 1500], 0],
  ["contract_rate", [2000, 27_000], 0],
];

/** Writes ids that skip numbers at a few places and returns how many numbers are missing. */
function plantIdGaps(r: Random, rows: Cell[][]): number {
  const skips = new Set(sample(r, 1, rows.length, ID_SKIPS));
  let id = 1;
  let missing = 0;
  rows.forEach((row, i) => {
    const skipped = skips.has(i) ? int(r, 1, 3) : 0;
    missing += skipped;
    id += skipped;
    row[at("staff_id")] = id;
    id += 1;
  });
  return missing;
}

/**
 * Sets a few degree-level people to an age under 21 and returns their rows. Only people at the start of
 * their career are chosen, so the planted age contradicts the education level and nothing else.
 */
function plantTooYoung(r: Random, rows: Cell[][]): number[] {
  const career = (row: Cell[]) => Number(row[at("career_years")]);
  const early = rows.flatMap((row, i) =>
    Number(row[at("education_level")]) >= DEGREE_LEVEL && career(row) <= 2 ? [i] : [],
  );
  const chosen = sample(r, 0, early.length, TOO_YOUNG).map((k) => early[k] ?? 0);
  for (const i of chosen) {
    const row = rows[i] as Cell[];
    row[at("age_years")] = int(r, 18 + career(row), AGE_FLOOR - 1);
  }
  return chosen;
}

const count = (rows: Cell[][], header: string, value: Cell) =>
  rows.filter((row) => row[at(header)] === value).length;
const rowsWhere = (rows: Cell[][], header: string, value: Cell) =>
  rows.flatMap((row, i) => (row[at(header)] === value ? [i] : []));

export function hrSnapshot() {
  const r = rng(HR_SNAPSHOT.seed);
  const rows = Array.from({ length: HR_SNAPSHOT.rows }, () => {
    const p = person(r);
    return COLUMNS.map(([, value]) => value(r, p));
  });
  for (const [header, range, decimals] of NOISE)
    evenSpread(r, rows.length, range, decimals).forEach((v, i) => ((rows[i] as Cell[])[at(header)] = v));
  const tooYoung = plantTooYoung(r, rows);
  const missingIds = plantIdGaps(r, rows);
  const leavers = count(rows, "left_firm", "Yes");
  const t = HR_SNAPSHOT.table;
  return {
    headers: HR_HEADERS,
    rows,
    bytes: csv(HR_HEADERS, rows),
    expected: {
      table: t,
      rows: rows.length,
      columns: HR_HEADERS,
      outcome: { column: "left_firm", positive: "Yes" },
      protected: ["sex", "family_status"],
      results: {
        conditional_constant: {
          a: "years_at_firm",
          b: "career_years",
          by: "prior_employers",
          rows: rowsWhere(rows, "prior_employers", 0),
        },
        noise_column: NOISE.map(([header]) => `${t}.${header}`),
        constant_column: ["record_count", "eligible_flag", "weekly_hours"].map((h) => `${t}.${h}`),
        threshold_dependency: { where: `${t}.salary_rise_pct ~ review_rating`, cut: RATING_CUT },
        implies: {
          rule: {
            kind: "implies",
            if: { column: "education_level", op: ">=", value: DEGREE_LEVEL },
            then: { column: "age_years", op: ">=", value: AGE_FLOOR },
          },
          rows: [...tooYoung].sort((a, b) => a - b),
        },
        time_axis: { dateColumns: 0 },
        class_balance: { rarer: "Yes", count: leavers, share: leavers / rows.length },
        collinear_pair: [`${t}.monthly_pay ~ annual_package`],
        group_rates: { flagged: ["family_status", "extra_hours"], protectedFlagged: ["family_status"] },
        id_gaps: { where: `${t}.staff_id`, missing: missingIds },
        outliers_not_run: ["salary_rise_pct", "review_rating"],
      },
    },
  };
}

export type HrSnapshotExpected = ReturnType<typeof hrSnapshot>["expected"];
