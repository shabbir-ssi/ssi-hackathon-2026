import { ID_NAME, RATE_NAME } from "../dataset/names";
import type { Cell, Column, Dataset, Table } from "../dataset/types";
import type { ToolCall } from "../verify/verifier";
import { columnsOf, type ColumnRef } from "./table";
import type { ToolName, ToolOutput } from "./types";
import { shapeOf } from "./views";

/**
 * The tool calls an audit may make, built by code. Baseline calls always run; optional calls are the menu
 * the orchestrator picks from. Agents never invent a call: they can only name one of these ids.
 */
const MAX_OPTIONAL = 40;
const SPREADSHEET_TOOLS: ToolName[] = ["hardcoded_constant", "inconsistent_formula", "range_omits_adjacent"];

/** A call factory with its own numbering, so ids are stable for the same dataset. */
function make(prefix: string) {
  let n = 0;
  return (tool: ToolName, title: string, args: Record<string, unknown>): ToolCall => {
    n += 1;
    return { id: `${prefix}${n}`, tool, title, args };
  };
}

/** Quality dimensions and safety checks that run on every table of every audit. */
export function baselineCalls(dataset: Dataset): ToolCall[] {
  const call = make("b");
  return [
    ...dataset.tables.flatMap((t) => [
      call("completeness", `Completeness of ${t.id}`, { table: t.id }),
      call("uniqueness", `Duplicate rows in ${t.id}`, { table: t.id }),
      call("format_limit_truncation", `Row count at a format limit in ${t.id}`, { table: t.id }),
    ]),
    call("injection_scan", "Instruction-like text in cells", {}),
    // CSV exports keep spreadsheet error text (#REF!, #N/A…), so this runs on every audit (§9 #36).
    call("error_values", "Error values in cells (#REF!, #N/A…)", {}),
  ];
}

function columnCalls(table: Table, call: ReturnType<typeof make>): ToolCall[] {
  const date = table.columns.find((c) => c.physical === "date");
  return table.columns.flatMap((c) => {
    if (c.specialCategory) return [];
    const args = { table: table.id, column: c.id };
    if (c.physical === "number" && !ID_NAME.test(c.id)) {
      return [
        call("modified_z", `Outliers in ${c.header}`, args),
        ...(date
          ? [call("mann_kendall", `Trend in ${c.header} over ${date.header}`, { ...args, order: date.id })]
          : []),
        ...(table.rows >= 300 && !RATE_NAME.test(c.id)
          ? [call("benford", `First digits of ${c.header}`, args)]
          : []),
      ];
    }
    if (c.physical === "string" && !c.masked)
      return [call("category_variants", `Spelling variants in ${c.header}`, args)];
    return [];
  });
}

function tableCalls(table: Table, call: ReturnType<typeof make>): ToolCall[] {
  const ids = table.columns.filter((c) => ID_NAME.test(c.id) && !c.masked);
  return [
    ...ids.map((c) => call("key_uniqueness", `Repeated ${c.header}`, { table: table.id, columns: [c.id] })),
    call("id_mangled_to_date", `IDs converted to dates in ${table.id}`, { table: table.id }),
    call("totals_tie_out", `Total rows in ${table.id}`, { table: table.id }),
    call("aggregation_mismatch", `Total aggregations in ${table.id}`, { table: table.id }),
  ];
}

/** Optional calls for the orchestrator to choose from (capped). */
export function optionalCalls(dataset: Dataset): ToolCall[] {
  const call = make("o");
  const spreadsheet =
    (dataset.formulas?.length ?? 0) > 0
      ? SPREADSHEET_TOOLS.map((tool) => call(tool, `Formula check: ${tool.replaceAll("_", " ")}`, {}))
      : [];
  const perTable = dataset.tables.flatMap((t) => [...tableCalls(t, call), ...columnCalls(t, call)]);
  return [...spreadsheet, ...perTable].slice(0, MAX_OPTIONAL);
}

/** Pack checks become mandatory calls with stable ids. */
export function packCalls(
  checks: { title: string; tool: ToolName; args: Record<string, unknown> }[],
): ToolCall[] {
  return checks.map((c, i) => ({ id: `p${i + 1}`, tool: c.tool, title: c.title, args: c.args }));
}

/**
 * Full coverage (spec §10.5, AC-38): one call for every deterministic tool on every eligible column, key and
 * column pair, planned by code. Nothing is cut by position: what cannot be planned is listed with its reason.
 * Tools that need a rule or a role a file cannot supply by itself (`consistency`, `cross_field_rule`,
 * `foreign_key`, `cycle_detection`, `ols`, `fisher_exact`, the HR tools) come from packs and the AI analyst;
 * `modified_z` and `tukey_fences` stay for the Ask flow and are replaced here by `outliers`.
 */
export const PAIR_COLUMN_LIMIT = 60;
/** The trend tests compare every pair of rows, so they are planned only up to this many rows. */
export const TREND_ROW_LIMIT = 2000;
const TREND_TOOLS: ToolName[] = ["mann_kendall", "theil_sen", "pettitt"];
const MAX_KEYS = 5;

export interface NotRun {
  title: string;
  reason: string;
}

export interface CheckPlan {
  calls: ToolCall[];
  /** Checks that could not be planned at all; they count as planned and not run. */
  notRun: NotRun[];
}

export interface Coverage {
  passed: number;
  flagged: number;
  notRun: NotRun[];
}

export interface AuditOptions {
  /** The run date (YYYY-MM-DD); with it, `currency` runs on every date column. */
  asOf?: string;
}

interface Planner {
  table: Table;
  call: ReturnType<typeof make>;
  notRun: NotRun[];
}

const isKey = (c: Column) => ID_NAME.test(c.id);
const isMeasure = (c: Column) => c.physical === "number" && !isKey(c);
const between = (n: number, min: number, max: number) => n >= min && n <= max;
const pairsOf = <T>(items: T[]): [T, T][] =>
  items.flatMap((a, i) => items.slice(i + 1).map((b): [T, T] => [a, b]));

function keyCalls({ table: t, call, notRun }: Planner): ToolCall[] {
  const args = { table: t.id };
  const title = `One record under two ids in ${t.id}`;
  const keys = t.columns.filter((c) => isKey(c) && !c.masked && !c.specialCategory);
  if (keys.length === 0) {
    notRun.push({ title, reason: "no key column" });
    return [];
  }
  return [
    ...keys.flatMap((c) => [
      call("key_uniqueness", `Repeated ${c.header}`, { ...args, columns: [c.id] }),
      call("id_gaps", `Gaps in ${c.header}`, { ...args, column: c.id }),
    ]),
    call("duplicate_ignoring_id", title, { ...args, keys: keys.slice(0, MAX_KEYS).map((c) => c.id) }),
  ];
}

function structureCalls(planner: Planner): ToolCall[] {
  const { table: t, call } = planner;
  const args = { table: t.id };
  return [
    call("completeness", `Completeness of ${t.id}`, args),
    call("uniqueness", `Duplicate rows in ${t.id}`, args),
    call("format_limit_truncation", `Row count at a format limit in ${t.id}`, args),
    call("id_mangled_to_date", `IDs converted to dates in ${t.id}`, args),
    call("totals_tie_out", `Total rows in ${t.id}`, args),
    call("aggregation_mismatch", `Total aggregations in ${t.id}`, args),
    call("time_axis", `Time dimension of ${t.id}`, args),
    ...keyCalls(planner),
  ];
}

function everyColumnCalls({ table: t, call, notRun }: Planner, options: AuditOptions): ToolCall[] {
  return t.columns.flatMap((c) => {
    if (c.specialCategory) {
      const reason = "special-category column: never checked per column";
      notRun.push({ title: `Checks on ${c.header}`, reason });
      return [];
    }
    const args = { table: t.id, column: c.id };
    return [
      call("validity", `Validity of ${c.header}`, args),
      call("constant_column", `Single value in ${c.header}`, args),
      call("hidden_nulls", `Placeholder values in ${c.header}`, args),
      ...(c.physical === "string" && !c.masked
        ? [call("category_variants", `Spelling variants in ${c.header}`, args)]
        : []),
      ...(c.physical === "date" && options.asOf
        ? [call("currency", `Age of the latest ${c.header}`, { ...args, asOf: options.asOf })]
        : []),
    ];
  });
}

function trendCalls({ table: t, call, notRun }: Planner, c: Column): ToolCall[] {
  const date = t.columns.find((d) => d.physical === "date");
  if (!date) return [];
  const title = (tool: ToolName) => `${tool.replaceAll("_", " ")} of ${c.header} over ${date.header}`;
  if (t.rows > TREND_ROW_LIMIT) {
    const reason = `trend tests compare every pair of rows and are limited to ${TREND_ROW_LIMIT} rows`;
    notRun.push(...TREND_TOOLS.map((tool) => ({ title: title(tool), reason })));
    return [];
  }
  return TREND_TOOLS.map((tool) => call(tool, title(tool), { table: t.id, column: c.id, order: date.id }));
}

function measureCalls(planner: Planner, among: string[]): ToolCall[] {
  const { table: t, call } = planner;
  return t.columns.flatMap((c) => {
    if (!isMeasure(c) || c.specialCategory) return [];
    const args = { table: t.id, column: c.id };
    return [
      call("outliers", `Outliers in ${c.header}`, args),
      call("noise_column", `Noise in ${c.header}`, { ...args, among }),
      ...(t.rows >= 300 && !RATE_NAME.test(c.id)
        ? [call("benford", `First digits of ${c.header}`, args)]
        : []),
      ...trendCalls(planner, c),
    ];
  });
}

/** The columns pair checks are formed from: at most 60, by lowest empty share then name. */
function pairColumns({ table: t, notRun }: Pick<Planner, "table" | "notRun">): ColumnRef[] {
  const empty = (ref: ColumnRef) => t.rows - shapeOf(ref.values).present;
  const ranked = columnsOf(t)
    .filter((ref) => !ref.column.specialCategory)
    .sort((a, b) => empty(a) - empty(b) || (a.column.id < b.column.id ? -1 : 1));
  const reason = `over the ${PAIR_COLUMN_LIMIT}-column limit for pair checks (columns are taken by lowest empty share, then name)`;
  for (const ref of ranked.slice(PAIR_COLUMN_LIMIT))
    notRun.push({ title: `Pair checks on ${ref.column.header}`, reason });
  return ranked.slice(0, PAIR_COLUMN_LIMIT).sort((a, b) => a.index - b.index);
}

function dependencyCalls({ table: t, call }: Planner, chosen: ColumnRef[]): ToolCall[] {
  const distinct = (ref: ColumnRef) => shapeOf(ref.values).distinct;
  const plain = chosen.filter((ref) => !isKey(ref.column));
  const xs = plain.filter((ref) => ref.column.physical === "number" && distinct(ref) >= 10);
  const ys = plain.filter((ref) => between(distinct(ref), 2, 10) && shapeOf(ref.values).leastCount >= 20);
  const same = pairsOf(plain.filter((ref) => between(distinct(ref), 2, 50))).map(([a, b]) =>
    call("functional_dependency", `Same information in ${a.column.header} and ${b.column.header}`, {
      table: t.id,
      a: a.column.id,
      b: b.column.id,
    }),
  );
  const cuts = xs.flatMap((x) =>
    ys
      .filter((y) => y.index !== x.index)
      .map((y) =>
        call("threshold_dependency", `${y.column.header} decided by ${x.column.header}`, {
          table: t.id,
          x: x.column.id,
          y: y.column.id,
        }),
      ),
  );
  return [...same, ...cuts];
}

function measurePairCalls({ table: t, call }: Planner, measures: ColumnRef[]): ToolCall[] {
  const columns = measures.map((ref) => ref.column.id);
  const pairs = pairsOf(measures).flatMap(([a, b]) => {
    const args = { table: t.id, a: a.column.id, b: b.column.id };
    const names = `${a.column.header} and ${b.column.header}`;
    return [
      call("collinear_pair", `Near-interchangeable ${names}`, args),
      call("conditional_constant", `Coding of ${names}`, args),
    ];
  });
  const related =
    columns.length >= 2 ? [call("spearman_bh", `Related columns in ${t.id}`, { table: t.id, columns })] : [];
  const arithmetic =
    columns.length >= 3
      ? [call("arithmetic_identity", `Arithmetic between columns of ${t.id}`, { table: t.id, columns })]
      : [];
  return [...pairs, ...related, ...arithmetic];
}

function tablePlan(planner: Planner, options: AuditOptions): ToolCall[] {
  const chosen = pairColumns(planner);
  // A single-value column has nothing to relate: constant_column reports it, and pairs leave it out.
  const measures = chosen.filter((ref) => isMeasure(ref.column) && shapeOf(ref.values).distinct > 1);
  const among = measures.map((ref) => ref.column.id);
  return [
    ...structureCalls(planner),
    ...everyColumnCalls(planner, options),
    ...measureCalls(planner, among),
    ...dependencyCalls(planner, chosen),
    ...measurePairCalls(planner, measures),
  ];
}

/** Every code check of an audit: the calls to run and the checks that could not be planned. */
export function auditCalls(dataset: Dataset, options: AuditOptions = {}): CheckPlan {
  const call = make("c");
  const notRun: NotRun[] = [];
  const formulas = (dataset.formulas?.length ?? 0) > 0;
  const calls = [
    call("injection_scan", "Instruction-like text in cells", {}),
    call("error_values", "Error values in cells (#REF!, #N/A…)", {}),
    ...(formulas
      ? SPREADSHEET_TOOLS.map((tool) => call(tool, `Formula check: ${tool.replaceAll("_", " ")}`, {}))
      : []),
    ...dataset.tables.flatMap((table) => tablePlan({ table, call, notRun }, options)),
  ];
  return { calls, notRun };
}

export interface OutcomeRoles {
  table: string;
  /** The confirmed two-value outcome column; without it the outcome checks are listed as not run. */
  outcome?: string;
  /** The outcome value whose rate is reported; the rarer value when omitted. */
  positive?: Exclude<Cell, null>;
  /** Columns confirmed as protected attributes; a significant result on one is labelled. */
  protected?: string[];
}

const BALANCE_TITLE = "Balance of the outcome";
const RATES_TITLE = "Outcome rate by group";
const LEAKAGE_TITLE = "Columns that give the outcome away";

function rateCalls(call: Planner["call"], roles: OutcomeRoles, groups: string[]): ToolCall[] {
  if (groups.length === 0) return [];
  return [
    call("group_rates", RATES_TITLE, {
      table: roles.table,
      outcome: roles.outcome,
      columns: groups,
      ...(roles.positive === undefined ? {} : { positive: roles.positive }),
      protected: (roles.protected ?? []).filter((id) => groups.includes(id)),
    }),
  ];
}

/** The outcome checks (spec §10.5), planned once the outcome role is confirmed. */
export function outcomeCalls(dataset: Dataset, roles: OutcomeRoles): CheckPlan {
  const table = dataset.tables.find((t) => t.id === roles.table);
  const { outcome } = roles;
  const reason = "needs a confirmed outcome column";
  if (!table || !outcome)
    return {
      calls: [],
      notRun: [BALANCE_TITLE, RATES_TITLE, LEAKAGE_TITLE].map((title) => ({ title, reason })),
    };
  const call = make("y");
  const notRun: NotRun[] = [];
  const base = { table: table.id, outcome };
  const others = pairColumns({ table, notRun }).filter((ref) => ref.column.id !== outcome);
  const groups = others
    .filter((ref) => !isKey(ref.column) && between(shapeOf(ref.values).distinct, 2, 20))
    .map((ref) => ref.column.id);
  if (groups.length === 0) notRun.push({ title: RATES_TITLE, reason: "no category column with 2–20 values" });
  const calls = [
    call("class_balance", BALANCE_TITLE, base),
    ...rateCalls(call, roles, groups),
    ...others.map((ref) =>
      call("target_leakage", `${ref.column.header} gives the outcome away`, {
        ...base,
        column: ref.column.id,
      }),
    ),
  ];
  return { calls, notRun };
}

function notRunReason(out: ToolOutput | undefined): string {
  return out ? (out.reason ?? "not applicable") : "the check did not run";
}

/** Passed, flagged and not run, with reasons: passed + flagged + not run = every check planned. */
export function coverageOf(
  calls: readonly ToolCall[],
  outputs: ReadonlyMap<string, ToolOutput>,
  notRun: readonly NotRun[] = [],
): Coverage {
  const coverage: Coverage = { passed: 0, flagged: 0, notRun: [...notRun] };
  for (const call of calls) {
    const out = outputs.get(call.id);
    if (!out?.applicable) coverage.notRun.push({ title: call.title, reason: notRunReason(out) });
    else if (Number(out.measures.hits ?? out.hits.length) > 0) coverage.flagged += 1;
    else coverage.passed += 1;
  }
  return coverage;
}
