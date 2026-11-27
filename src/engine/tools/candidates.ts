import { ID_NAME, RATE_NAME } from "../dataset/names";
import type { Dataset, Table } from "../dataset/types";
import type { ToolCall } from "../verify/verifier";
import type { ToolName } from "./types";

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
