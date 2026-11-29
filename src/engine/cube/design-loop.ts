import { ValidationError } from "@/lib/errors";
import type { Table } from "../dataset/types";
import { buildCube, type CubeCell } from "./build";
import { cubeDefinitionSchema, type CubeDefinition } from "./definition";
import { cubeSource } from "./rollup";
import { suppressSmallGroups } from "./suppress";
import { tieOut } from "./tie-out";
import { withTimeHierarchy } from "./time";
import { timeDimension, validateCube } from "./validate";

/**
 * The design → build loop for a file's cube set (spec §3 stage 4, AC-17, AC-29). The architect proposes several
 * cubes in one call; code checks each one (shape, grain, additivity, privacy, tie-out) and builds it. Every
 * rejected cube goes back once, with code's reasons, in one redo call; a cube still failing is dropped and
 * listed with its reason while the others stand. Nothing here throws: a set with no cube is still an outcome.
 */
export const SET_LIMITS = { maxCubes: 8, maxCellsPerCube: 20_000 } as const;

export interface CheckOptions {
  /** Every cube hides groups smaller than this (HR: 5), whatever the design says. */
  privacyFloor?: number;
}

type Checked = { definition: CubeDefinition; cells: CubeCell[] } | { problems: string[] };

function withFloor(def: CubeDefinition, floor: number | undefined): CubeDefinition {
  if (!floor) return def;
  return { ...def, privacy: { minGroupSize: Math.max(def.privacy?.minGroupSize ?? 0, floor) } };
}

function buildChecked(def: CubeDefinition, table: Table): Checked {
  try {
    const cells = buildCube(def, table);
    if (cells.length > SET_LIMITS.maxCellsPerCube)
      return {
        problems: [
          `the cube has ${cells.length} cells, over ${SET_LIMITS.maxCellsPerCube}: use fewer grouping sets or a smaller topN`,
        ],
      };
    return { definition: def, cells };
  } catch (error) {
    if (error instanceof ValidationError) return { problems: [error.message] };
    throw error;
  }
}

/** Shape, data and tie-out checks for one proposal; builds the (suppressed) cells when all pass. */
export function checkProposal(proposal: unknown, table: Table, options: CheckOptions = {}): Checked {
  const parsed = cubeDefinitionSchema.safeParse(proposal);
  if (!parsed.success)
    return { problems: parsed.error.issues.map((i) => `${i.path.join(".") || "cube"}: ${i.message}`) };
  const source = cubeSource(parsed.data, table);
  if ("problems" in source) return source;
  const definition = withTimeHierarchy(withFloor(parsed.data, options.privacyFloor), source.table);
  const problems = validateCube(definition, source.table);
  if (problems.length > 0) return { problems };
  const built = buildChecked(definition, source.table);
  if ("problems" in built) return built;
  const ties = tieOut(definition, source.table, built.cells, timeDimension(definition, source.table)?.name);
  if (ties.length > 0) return { problems: ties };
  const k = definition.privacy?.minGroupSize;
  return { definition, cells: k ? suppressSmallGroups(built.cells, k) : built.cells };
}

export interface BuiltCube {
  definition: CubeDefinition;
  cells: CubeCell[];
  /** 1: the first design; 2: the redo; "code": the time cube code adds when no design groups by date. */
  design: 1 | 2 | "code";
}

export interface DroppedCube {
  name: string;
  subject: string | null;
  reason: string;
}

export interface Rejection {
  name: string;
  attempt: number;
  problems: string[];
}

export interface CubeSetOutcome {
  built: BuiltCube[];
  dropped: DroppedCube[];
  rejections: Rejection[];
  /** Model calls made: 1, or 2 when some cube needed the redo. */
  designs: number;
}

/** A rejected cube as the redo call sees it: its design (null when no design arrived) and code's reasons. */
export interface Redo {
  name: string;
  proposal: unknown;
  problems: string[];
}

/** One architect call: the whole set (no redo) or replacements for the rejected cubes. Null when none arrived. */
export type Propose = (redo: readonly Redo[]) => Promise<readonly unknown[] | null>;

const field = (proposal: unknown, key: "name" | "subject") => {
  const value = (proposal as Record<string, unknown> | null)?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
};

interface Round {
  built: BuiltCube[];
  rejected: (Redo & { subject: string | null })[];
}

function checkAll(
  proposals: readonly unknown[],
  table: Table,
  ctx: { options: CheckOptions; attempt: 1 | 2; taken: Set<string> },
): Round {
  const round: Round = { built: [], rejected: [] };
  proposals.slice(0, SET_LIMITS.maxCubes).forEach((proposal, i) => {
    const name = field(proposal, "name") ?? `cube_${i + 1}`;
    const subject = field(proposal, "subject");
    const checked = ctx.taken.has(name)
      ? { problems: [`another cube in this set is already named ${name}`] }
      : checkProposal(proposal, table, ctx.options);
    if ("problems" in checked) {
      round.rejected.push({ name, subject, proposal, problems: checked.problems });
      return;
    }
    ctx.taken.add(name);
    round.built.push({ ...checked, definition: { ...checked.definition, name }, design: ctx.attempt });
  });
  return round;
}

const NO_DESIGN: Round["rejected"] = [
  { name: "cube_set", subject: null, proposal: null, problems: ["no usable cube set arrived"] },
];

/** The redo's replacement for each rejected cube: the same name, else the same position. */
function matchRedo(replies: readonly unknown[], rejected: Round["rejected"]): unknown[] {
  if (rejected === NO_DESIGN) return [...replies];
  return rejected.flatMap((r, i) => {
    const reply = replies.find((p) => field(p, "name") === r.name) ?? replies[i];
    return reply === undefined ? [] : [{ ...(reply as object), name: r.name }];
  });
}

/** Cubes the redo still could not fix, and rejected cubes it did not answer at all, each with its reasons. */
function droppedAfterRedo(rejected: Round["rejected"], second: Round): DroppedCube[] {
  const answered = new Set([
    ...second.built.map((b) => b.definition.name),
    ...second.rejected.map((r) => r.name),
  ]);
  const wholeSetAnswered = rejected === NO_DESIGN && answered.size > 0;
  const unanswered = wholeSetAnswered ? [] : rejected.filter((r) => !answered.has(r.name));
  return [...second.rejected, ...unanswered].map((r) => ({
    name: r.name,
    subject: r.subject,
    reason: r.problems.join("; "),
  }));
}

const rejections = (round: Round, attempt: number): Rejection[] =>
  round.rejected.map((r) => ({ name: r.name, attempt, problems: r.problems }));

export async function designCubeSet(
  propose: Propose,
  table: Table,
  options: CheckOptions = {},
): Promise<CubeSetOutcome> {
  const taken = new Set<string>();
  const firstReply = await propose([]);
  const first = checkAll(firstReply ?? [], table, { options, attempt: 1, taken });
  const rejected = firstReply === null || firstReply.length === 0 ? NO_DESIGN : first.rejected;
  if (rejected.length === 0)
    return withTimeCube({ built: first.built, dropped: [], rejections: [], designs: 1 }, table, options);
  const redo = await propose(rejected.map(({ name, proposal, problems }) => ({ name, proposal, problems })));
  const second = checkAll(matchRedo(redo ?? [], rejected), table, { options, attempt: 2, taken });
  const dropped = droppedAfterRedo(rejected, second);
  return withTimeCube(
    {
      built: [...first.built, ...second.built],
      dropped,
      rejections: [...rejections({ ...first, rejected }, 1), ...rejections(second, 2)],
      designs: 2,
    },
    table,
    options,
  );
}

/** The first usable date column: one that is neither personal nor special-category data. */
const dateColumn = (table: Table) =>
  table.columns.find((c) => c.physical === "date" && !c.masked && !c.specialCategory);

/**
 * Every set with a date column gets a time cube: when no design groups by date, code adds one with the first
 * cube's grain and measures by month (and so quarter and year). Its failure is listed like any dropped design.
 */
function withTimeCube(outcome: CubeSetOutcome, table: Table, options: CheckOptions): CubeSetOutcome {
  const date = dateColumn(table);
  const base = outcome.built[0]?.definition;
  const hasTime = outcome.built.some((b) => b.definition.dimensions.some((d) => d.column === date?.id));
  if (!date || !base || hasTime) return outcome;
  const name = outcome.built.some((b) => b.definition.name === "by_time") ? "by_time_code" : "by_time";
  const subject = `${base.subject ?? "Totals"} by month, quarter and year`.slice(0, 120);
  const proposal = {
    ...base,
    name,
    subject,
    dimensions: [{ name: "month", column: date.id, timeGrain: "month" }],
    groupingSets: [[], ["month"]],
  };
  const checked = checkProposal(proposal, table, options);
  if ("problems" in checked)
    return {
      ...outcome,
      dropped: [...outcome.dropped, { name, subject, reason: checked.problems.join("; ") }],
    };
  return { ...outcome, built: [...outcome.built, { ...checked, design: "code" }] };
}
