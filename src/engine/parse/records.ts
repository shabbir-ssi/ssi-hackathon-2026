import { buildTable } from "../dataset/build-table";
import type { Cell, Table } from "../dataset/types";

/**
 * Turns an array of records (from JSON or XML) into tables. Nested objects flatten into dotted columns;
 * nested arrays of objects become linked child tables; arrays of scalars join into one text value.
 */
type Row = Map<string, Cell>;
interface Children {
  records: unknown[];
  parents: number[];
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isRecordArray = (v: unknown): v is Record<string, unknown>[] =>
  Array.isArray(v) && v.length > 0 && v.every(isRecord);

function scalar(value: unknown): Cell {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "string") return value;
  return JSON.stringify(value);
}

/** XML attributes (`@name`) come first, so identifiers lead the columns. */
const attributesFirst = ([a]: [string, unknown], [b]: [string, unknown]) =>
  Number(b.startsWith("@")) - Number(a.startsWith("@"));

function flatten(
  record: Record<string, unknown>,
  prefix: string,
  row: Row,
  onChild: (key: string, v: unknown[]) => void,
): void {
  for (const [key, value] of Object.entries(record).sort(attributesFirst)) {
    const name = prefix ? `${prefix}.${key}` : key;
    if (isRecordArray(value)) onChild(name, value);
    else if (Array.isArray(value)) row.set(name, value.map(scalar).join("; "));
    else if (isRecord(value)) flatten(value, name, row, onChild);
    else row.set(name, scalar(value));
  }
}

export function tablesFromRecords(
  records: unknown[],
  id: string,
  base: string,
  parentRows?: number[],
): Table[] {
  const rows: Row[] = [];
  const headers = new Set<string>();
  const children = new Map<string, Children>();
  records.forEach((record, index) => {
    const row: Row = new Map();
    const onChild = (key: string, items: unknown[]) => {
      const entry = children.get(key) ?? { records: [], parents: [] };
      for (const item of items) {
        entry.records.push(item);
        entry.parents.push(index);
      }
      children.set(key, entry);
    };
    if (isRecord(record)) flatten(record, "", row, onChild);
    else row.set("value", scalar(record));
    for (const key of row.keys()) headers.add(key);
    rows.push(row);
  });
  const names = [...headers];
  const table = buildTable({
    id,
    origin: base,
    headers: names,
    rows: rows.map((row) => names.map((name) => row.get(name) ?? null)),
    locator: { kind: "path", base },
    ...(parentRows ? { parentTable: id.slice(0, id.lastIndexOf(".")), parentRows } : {}),
  });
  const nested = [...children].flatMap(([key, child]) =>
    tablesFromRecords(child.records, `${id}.${key}`, `${base}[*].${key}`, child.parents),
  );
  return [table, ...nested];
}

/** Finds the arrays of records worth turning into tables, at most two levels below the root. */
export function findRecordArrays(
  root: unknown,
  rootName: string,
): { name: string; path: string; records: unknown[] }[] {
  if (Array.isArray(root)) return [{ name: rootName, path: "$", records: root }];
  if (!isRecord(root)) return [{ name: rootName, path: "$", records: [root] }];
  const found: { name: string; path: string; records: unknown[] }[] = [];
  for (const [key, value] of Object.entries(root)) {
    if (isRecordArray(value)) found.push({ name: key, path: `$.${key}`, records: value });
    else if (isRecord(value)) {
      for (const [inner, items] of Object.entries(value)) {
        if (isRecordArray(items)) found.push({ name: inner, path: `$.${key}.${inner}`, records: items });
      }
    }
  }
  return found.length > 0 ? found : [{ name: rootName, path: "$", records: [root] }];
}
