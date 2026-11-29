import type { Cell, Column, Table } from "../dataset/types";
import type { CubeDefinition } from "./definition";

/**
 * Roll-ups (Kimball's aggregated fact table): a cube can be built one level up from the file's rows, such as
 * orders rolled up from order lines. Code makes one row per value of the `rollup.by` column: each dimension
 * column must hold one value per group (an order has one customer), each numeric measure column is summed and
 * any other measure column is counted, and `line_count` says how many file rows each group holds.
 */
export const LINE_COUNT = "line_count";

export type CubeSource = { table: Table } | { problems: string[] };

function groupsOf(table: Table, key: number): number[][] {
  const groups = new Map<string, number[]>();
  for (let r = 0; r < table.rows; r += 1) {
    const k = JSON.stringify(table.values[key]?.[r] ?? null);
    const rows = groups.get(k);
    if (rows) rows.push(r);
    else groups.set(k, [r]);
  }
  return [...groups.values()];
}

function rolledMeasure(column: Column, values: readonly Cell[], groups: number[][]) {
  const numeric = column.physical === "number";
  const cells = groups.map((rows) => {
    const picked = rows.map((r) => values[r] ?? null);
    if (!numeric) return picked.filter((v) => v !== null && v !== "").length;
    const xs = picked.filter((v): v is number => typeof v === "number");
    return xs.length ? xs.reduce((a, b) => a + b, 0) : null;
  });
  return { column: numeric ? column : { ...column, physical: "number" as const }, cells };
}

const varies = (values: readonly Cell[], groups: number[][]) =>
  groups.some((rows) => new Set(rows.map((r) => JSON.stringify(values[r] ?? null))).size > 1);

interface Parts {
  table: Table;
  by: number;
  groups: number[][];
}

function rolledColumns({ table, by, groups }: Parts, def: CubeDefinition) {
  const index = new Map(table.columns.map((c, i) => [c.id, i]));
  const byId = table.columns[by]?.id ?? "";
  const dims = [...new Set(def.dimensions.map((d) => d.column))].filter((c) => c !== byId && index.has(c));
  const taken = new Set([byId, ...dims, LINE_COUNT]);
  const measures = [...new Set(def.measures.map((m) => m.column))].filter(
    (c) => !taken.has(c) && index.has(c),
  );
  const valuesOf = (id: string) => table.values[index.get(id) ?? -1] ?? [];
  const problems = dims
    .filter((id) => varies(valuesOf(id), groups))
    .map(
      (id) => `${id} varies within one ${byId}, so it cannot be a dimension of a cube rolled up by ${byId}`,
    );
  const first = (id: string) => ({
    column: table.columns[index.get(id) ?? -1] as Column,
    cells: groups.map((rows) => valuesOf(id)[rows[0] ?? 0] ?? null),
  });
  const counted = {
    column: { id: LINE_COUNT, header: "line count", physical: "number" as const },
    cells: groups.map((g) => g.length),
  };
  const columns = [
    first(byId),
    ...dims.map(first),
    ...measures.map((id) =>
      rolledMeasure(table.columns[index.get(id) ?? -1] as Column, valuesOf(id), groups),
    ),
    ...(index.has(LINE_COUNT) ? [] : [counted]),
  ];
  return { columns, problems };
}

/** The table a cube is built on: the file's table itself, or its roll-up when the cube declares one. */
export function cubeSource(def: CubeDefinition, table: Table): CubeSource {
  const by = def.rollup?.by;
  if (!by) return { table };
  const key = table.columns.findIndex((c) => c.id === by);
  if (key < 0) return { problems: [`rollup column ${by} is not in table ${table.id}`] };
  const groups = groupsOf(table, key);
  const { columns, problems } = rolledColumns({ table, by: key, groups }, def);
  if (problems.length > 0) return { problems };
  const { parentRows: _rows, ...rest } = table;
  return {
    table: {
      ...rest,
      origin: `${table.origin}, one row per ${by}`,
      rows: groups.length,
      columns: columns.map((c) => c.column),
      values: columns.map((c) => c.cells),
    },
  };
}
