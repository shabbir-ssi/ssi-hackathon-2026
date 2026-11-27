import { parse, stringify } from "yaml";
import type { PhysicalType, Table } from "../dataset/types";
import { cubeDefinitionSchema, grainColumns, type CubeDefinition, type Measure } from "../cube/definition";
import { parseFormula, renderFormula } from "../cube/formula";

/**
 * Apache Ossie (formerly Open Semantic Interchange) export, core spec 0.1.1: one semantic model with one
 * dataset; dimensions become fields, measures and ratio metrics become dataset metrics written as portable
 * SQL. What Ossie has no slot for (grain, fact type, additivity, grouping sets, privacy) travels in a
 * `two_key` nonportable extension, so the YAML both works in other tools and round-trips exactly (AC-30).
 */
export const OSSIE_VERSION = "0.1.1";
const VENDOR = "two_key";
const DIALECT = "ANSI_SQL";

const DATATYPES: Partial<Record<PhysicalType, string>> = {
  number: "Decimal",
  boolean: "Boolean",
  date: "Date",
  string: "String",
};

const quote = (column: string) =>
  /^[a-z_][a-z0-9_]*$/.test(column) ? column : `"${column.replaceAll('"', '""')}"`;
const sql = (expression: string) => ({ dialects: [{ dialect: DIALECT, expression }] });
const extension = (data: Record<string, unknown>) => [{ vendor_name: VENDOR, data }];

const AGG_SQL: Record<Measure["agg"], (column: string) => string> = {
  sum: (c) => `SUM(${c})`,
  count: (c) => `COUNT(${c})`,
  avg: (c) => `AVG(${c})`,
  median: (c) => `PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY ${c})`,
  min: (c) => `MIN(${c})`,
  max: (c) => `MAX(${c})`,
};

const measureSql = (m: Measure) => AGG_SQL[m.agg](quote(m.column));

function fields(def: CubeDefinition, table?: Table) {
  const physical = (column: string) => table?.columns.find((c) => c.id === column)?.physical;
  const dims = def.dimensions.map((d) => ({
    name: d.name,
    expression: sql(quote(d.column)),
    dimension: { is_time: physical(d.column) === "date" },
    ...(DATATYPES[physical(d.column) ?? "empty"]
      ? { datatype: DATATYPES[physical(d.column) ?? "empty"] }
      : {}),
    nonportable_extensions: extension({
      kind: "dimension",
      column: d.column,
      hierarchy: d.hierarchy,
      topN: d.topN,
    }),
  }));
  const keys = grainColumns(def)
    .filter((column) => !def.dimensions.some((d) => d.column === column))
    .map((column) => ({
      name: `key_${column.replace(/[^A-Za-z0-9_]/g, "_")}`,
      expression: sql(quote(column)),
      nonportable_extensions: extension({ kind: "key", column }),
    }));
  return [...dims, ...keys];
}

function metrics(def: CubeDefinition) {
  const bySql = new Map(def.measures.map((m) => [m.name, measureSql(m)]));
  return [
    ...def.measures.map((m) => ({
      name: m.name,
      expression: sql(measureSql(m)),
      nonportable_extensions: extension({ kind: "measure", ...m }),
    })),
    ...def.metrics.map((m) => ({
      name: m.name,
      expression: sql(renderFormula(parseFormula(m.formula), (part) => bySql.get(part) ?? part)),
      nonportable_extensions: extension({ kind: "metric", formula: m.formula, parts: m.parts }),
    })),
  ];
}

export function toOssieYaml(def: CubeDefinition, table?: Table): string {
  const allFields = fields(def, table);
  const grainFields = grainColumns(def).flatMap((column) =>
    allFields.filter((f) => f.nonportable_extensions[0]?.data.column === column).map((f) => f.name),
  );
  const model = {
    version: OSSIE_VERSION,
    name: `${def.table}_cube`.replace(/[^A-Za-z0-9_]/g, "_"),
    description: `${def.factType.replace("_", " ")} cube of ${def.table}; one row per ${def.grain}`,
    datasets: [
      {
        name: def.table.replace(/[^A-Za-z0-9_]/g, "_"),
        source: def.table,
        primary_key: grainFields,
        fields: allFields,
        metrics: metrics(def),
        nonportable_extensions: extension({
          table: def.table,
          grain: def.grain,
          factType: def.factType,
          groupingSets: def.groupingSets,
          ...(def.privacy ? { privacy: def.privacy } : {}),
        }),
      },
    ],
  };
  return stringify(model, { aliasDuplicateObjects: false, lineWidth: 0 });
}

type Extended = {
  name: string;
  nonportable_extensions?: { vendor_name: string; data: Record<string, unknown> }[];
};
const ours = (item: Extended) =>
  item.nonportable_extensions?.find((e) => e.vendor_name === VENDOR)?.data ?? {};
const strip = (data: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(data).filter(([k, v]) => k !== "kind" && v !== undefined));

/** Reads a Two-Key Ossie export back into a validated CubeDefinition. */
export function fromOssieYaml(text: string): CubeDefinition {
  const model = parse(text, { maxAliasCount: 0 }) as {
    datasets?: (Extended & { fields?: Extended[]; metrics?: Extended[] })[];
  };
  const dataset = model.datasets?.[0];
  const cube = dataset ? ours(dataset) : {};
  const byKind = (items: Extended[] | undefined, kind: string) =>
    (items ?? []).filter((i) => ours(i).kind === kind).map((i) => ({ name: i.name, ...strip(ours(i)) }));
  return cubeDefinitionSchema.parse({
    ...cube,
    dimensions: byKind(dataset?.fields, "dimension"),
    measures: byKind(dataset?.metrics, "measure"),
    metrics: byKind(dataset?.metrics, "metric"),
  });
}
