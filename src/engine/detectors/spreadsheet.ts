import { z } from "zod";
import type { Dataset, Formula } from "../dataset/types";
import { columnsOf, findTable, hitAt, tableArg } from "../tools/table";
import { notApplicable, output, type Hit, type Tool } from "../tools/types";
import {
  cellAt,
  decodeAddress,
  formulasOf,
  formulaWhere,
  literals,
  relativeForm,
  type Address,
} from "./formulas";

/** Spreadsheet detectors (spec §5.9.2): truncation, broken ranges, inconsistent and hard-coded formulas, errors. */

const optionalTable = z.strictObject({ table: z.string().min(1).optional() });
type OptionalTable = z.infer<typeof optionalTable>;

const formulaHit = (f: Formula, detail: string): Hit => ({
  table: f.table,
  where: formulaWhere(f),
  value: f.text,
  detail,
});

const LIMITS = [65_536, 1_048_576];

export const formatLimitTruncation: Tool<z.infer<typeof tableArg>> = {
  name: "format_limit_truncation",
  family: "integrity",
  rule: "row count exactly 65,536 or 1,048,576 including the header (old and current Excel limits)",
  args: tableArg,
  run(dataset, { table: id }) {
    const table = findTable(dataset, id);
    const total = table.rows + 1;
    const hit = LIMITS.includes(total) || LIMITS.includes(table.rows);
    return output(
      hit
        ? [
            {
              table: id,
              where: `${id}, row ${total}`,
              detail: `${total} rows: the file probably stops at a format limit`,
            },
          ]
        : [],
      { rows: table.rows },
    );
  },
};

const ERROR = /^#(REF!|DIV\/0!|N\/A|VALUE!|NAME\?|NUM!|NULL!)$/;

export const errorValues: Tool<OptionalTable> = {
  name: "error_values",
  family: "integrity",
  rule: "cells showing #REF!, #DIV/0!, #N/A, #VALUE!, #NAME?, #NUM! or #NULL!",
  args: optionalTable,
  run(dataset, { table }) {
    const hits = dataset.tables
      .filter((t) => !table || t.id === table)
      .flatMap(columnsOf)
      .flatMap((ref) =>
        ref.values.flatMap((v, r) =>
          typeof v === "string" && ERROR.test(v.trim()) ? [hitAt(ref, r, `error value ${v}`)] : [],
        ),
      );
    return output(hits);
  },
};

export const hardcodedConstant: Tool<OptionalTable> = {
  name: "hardcoded_constant",
  family: "integrity",
  rule: "numbers typed inside formulas (other than 0, 1 and rounding digits) instead of referenced cells",
  args: optionalTable,
  run(dataset, { table }) {
    const formulas = formulasOf(dataset, table);
    if (formulas.length === 0) return notApplicable("no formulas in this file");
    const hits = formulas.flatMap((f) => {
      const found = literals(f.text);
      return found.length > 0 ? [formulaHit(f, `constant ${found.join(", ")} typed into the formula`)] : [];
    });
    return output(hits, { formulas: formulas.length });
  },
};

const TRAILING_AGGREGATE = /^(SUM|SUBTOTAL|AVERAGE|AGGREGATE)\(/i;
const MIN_RUN = 4;
const DOMINANT_SHARE = 0.6;

function columnRuns(formulas: Formula[]): Map<string, { f: Formula; at: Address }[]> {
  const runs = new Map<string, { f: Formula; at: Address }[]>();
  for (const f of formulas) {
    const at = decodeAddress(f.cell);
    if (!at) continue;
    const key = `${f.table}|${at.col}`;
    runs.set(key, [...(runs.get(key) ?? []), { f, at }]);
  }
  for (const run of runs.values()) run.sort((a, b) => a.at.row - b.at.row);
  return runs;
}

function outliersInRun(run: { f: Formula; at: Address }[]): Hit[] {
  const last = run.at(-1);
  // A total at the foot of a column is meant to differ from the rows above it.
  const body = last && TRAILING_AGGREGATE.test(last.f.text) ? run.slice(0, -1) : run;
  if (body.length < MIN_RUN) return [];
  const forms = body.map(({ f, at }) => relativeForm(f.text, at));
  const counts = new Map<string, number>();
  for (const form of forms) counts.set(form, (counts.get(form) ?? 0) + 1);
  const [dominant, count] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  if (count / body.length < DOMINANT_SHARE || count === body.length) return [];
  return body.flatMap(({ f }, i) =>
    forms[i] === dominant ? [] : [formulaHit(f, `breaks the pattern of the ${count} formulas around it`)],
  );
}

export const inconsistentFormula: Tool<OptionalTable> = {
  name: "inconsistent_formula",
  family: "integrity",
  rule: `a formula that differs (in relative form) from the pattern of ≥ ${DOMINANT_SHARE * 100}% of its column (runs of ${MIN_RUN}+)`,
  args: optionalTable,
  run(dataset, { table }) {
    const formulas = formulasOf(dataset, table);
    if (formulas.length === 0) return notApplicable("no formulas in this file");
    return output([...columnRuns(formulas).values()].flatMap(outliersInRun), { formulas: formulas.length });
  },
};

const RANGE = /^(SUM|AVERAGE)\(\$?([A-Z]{1,3})\$?(\d+):\$?([A-Z]{1,3})\$?(\d+)\)$/i;

interface ColumnRange {
  at: Address;
  from: Address;
  to: Address;
  label: string;
}

/** A SUM/AVERAGE over a range in the formula's own column, or null for anything else. */
function ownColumnRange(f: Formula): ColumnRange | null {
  const match = RANGE.exec(f.text.trim());
  if (!match) return null;
  const at = decodeAddress(f.cell);
  const from = decodeAddress(`${match[2]}${match[3]}`);
  const to = decodeAddress(`${match[4]}${match[5]}`);
  if (!at || !from || !to || from.col !== to.col || from.col !== at.col) return null;
  return { at, from, to, label: `${match[2]}${match[3]}:${match[4]}${match[5]}` };
}

/** Numeric rows just above the range, or between its end and the formula, that the range leaves out. */
function omitted(dataset: Dataset, f: Formula): string | null {
  const range = ownColumnRange(f);
  const table = dataset.tables.find((t) => t.id === f.table);
  if (!range || !table) return null;
  const { at, from, to } = range;
  const isNumber = (row: number) => typeof cellAt(table, { col: at.col, row }) === "number";
  const between = Array.from({ length: Math.max(0, at.row - to.row - 1) }, (_, i) => to.row + 1 + i);
  const skipped = [from.row - 1, ...between].filter(isNumber);
  return skipped.length > 0
    ? `range ${range.label} skips row(s) ${skipped.map((r) => r + 1).join(", ")}`
    : null;
}

export const rangeOmitsAdjacent: Tool<OptionalTable> = {
  name: "range_omits_adjacent",
  family: "integrity",
  rule: "a SUM or AVERAGE over its own column that leaves out adjacent numeric rows",
  args: optionalTable,
  run(dataset, { table }) {
    const formulas = formulasOf(dataset, table);
    if (formulas.length === 0) return notApplicable("no formulas in this file");
    const hits = formulas.flatMap((f) => {
      const detail = omitted(dataset, f);
      return detail ? [formulaHit(f, detail)] : [];
    });
    return output(hits, { formulas: formulas.length });
  },
};
