import { z } from "zod";
import { columnsOf, findTable, hitAt, tableArg } from "../tools/table";
import { output, type Tool } from "../tools/types";

/** Spreadsheet-export detectors (spec §5.9.2): a file cut off at a format's row limit, error values left in cells. */

const optionalTable = z.strictObject({ table: z.string().min(1).optional() });
type OptionalTable = z.infer<typeof optionalTable>;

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
