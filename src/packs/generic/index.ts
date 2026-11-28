import type { Pack } from "../types";

/** Generic: any table. Quality dimensions and spreadsheet integrity only (spec §5.9.4 "5.9.1 and 5.9.2 only"). */
export const generic: Pack = {
  id: "generic",
  label: "Other data: basic checks",
  rowType: "detected",
  roles: [],
  checks: [
    { title: "Completeness", tool: "completeness", needs: [], args: (c) => ({ table: c.table.id }) },
    { title: "Duplicate rows", tool: "uniqueness", needs: [], args: (c) => ({ table: c.table.id }) },
    { title: "Error values", tool: "error_values", needs: [], args: (c) => ({ table: c.table.id }) },
    { title: "Totals tie out", tool: "totals_tie_out", needs: [], args: (c) => ({ table: c.table.id }) },
    {
      title: "Totals use the right aggregation",
      tool: "aggregation_mismatch",
      needs: [],
      args: (c) => ({ table: c.table.id }),
    },
    {
      title: "IDs converted to dates",
      tool: "id_mangled_to_date",
      needs: [],
      args: (c) => ({ table: c.table.id }),
    },
    {
      title: "Data cut off at a format limit",
      tool: "format_limit_truncation",
      needs: [],
      args: (c) => ({ table: c.table.id }),
    },
    {
      title: "Instruction-like text in cells",
      tool: "injection_scan",
      needs: [],
      args: (c) => ({ table: c.table.id }),
    },
  ],
  metrics: [
    { id: "rows", label: "Rows", formula: "count of rows", needs: [], compute: (c) => c.table.rows },
    {
      id: "columns",
      label: "Columns",
      formula: "count of columns",
      needs: [],
      compute: (c) => c.table.columns.length,
    },
  ],
  questions: [
    "How many rows are there?",
    "Which columns have missing values?",
    "What are the totals by category?",
    "Are there duplicate rows?",
    "What is the average of each numeric column?",
  ],
};
