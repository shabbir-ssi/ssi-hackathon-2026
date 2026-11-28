import "server-only";
import { spawn } from "node:child_process";
import { Parser } from "node-sql-parser";
import { RefusedError } from "@/lib/errors";
import type { Cell, Dataset, Table } from "@/engine/dataset/types";

/**
 * Key 2's SQL sandbox (spec §5.7, AC-20). The model's SQL must parse as exactly one SELECT, with no
 * WITH RECURSIVE and no blocked functions. It then runs on an in-memory SQLite copy of the dataset inside a
 * separate Node process that is killed after 2 seconds. Personal and special-category columns are left out
 * of the copy, so the SQL key cannot read them at all.
 */
export const SQL_TIMEOUT_MS = 2000;
export const MAX_RESULT_ROWS = 50;

const BLOCKED =
  /\b(load_extension|readfile|writefile|edit|zeroblob|randomblob|fts\d|sqlite_\w+)\s*\(|\b(pragma|attach|detach|vacuum)\b/i;
const parser = new Parser();

export function checkSql(sql: string): string {
  const text = sql.trim().replace(/;+\s*$/, "");
  if (/\bwith\s+recursive\b/i.test(text)) throw new RefusedError("Recursive queries are not allowed.");
  if (BLOCKED.test(text))
    throw new RefusedError("The query uses a function or statement that is not allowed.");
  let ast: unknown;
  try {
    ast = parser.astify(text, { database: "Sqlite" });
  } catch {
    throw new RefusedError("The query is not valid SQL.");
  }
  const statements = Array.isArray(ast) ? ast : [ast];
  if (statements.length !== 1 || (statements[0] as { type?: string }).type !== "select") {
    throw new RefusedError("Only a single SELECT statement is allowed.");
  }
  return text;
}

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;
const SQL_TYPE: Record<string, string> = {
  number: "REAL",
  boolean: "INTEGER",
  date: "TEXT",
  string: "TEXT",
  empty: "TEXT",
};

/** Columns the SQL key may see: everything except personal (masked) and special-category columns. */
const visible = (table: Table) =>
  table.columns.map((c, i) => ({ c, i })).filter(({ c }) => !c.masked && !c.specialCategory);

export function schemaOf(dataset: Dataset): string {
  return dataset.tables
    .map(
      (t) =>
        `CREATE TABLE ${quote(t.id)} (${visible(t)
          .map(({ c }) => `${quote(c.id)} ${SQL_TYPE[c.physical]}`)
          .join(", ")});`,
    )
    .join("\n");
}

interface Payload {
  tables: { name: string; columns: string[]; rows: Cell[][] }[];
  schema: string;
  sql: string;
  limit: number;
}

function payload(dataset: Dataset, sql: string): Payload {
  const tables = dataset.tables.map((t) => {
    const cols = visible(t);
    const rows = Array.from({ length: t.rows }, (_, r) =>
      cols.map(({ i }) => {
        const v = t.values[i]?.[r] ?? null;
        return typeof v === "boolean" ? Number(v) : v;
      }),
    );
    return { name: t.id, columns: cols.map(({ c }) => c.id), rows };
  });
  return { tables, schema: schemaOf(dataset), sql, limit: MAX_RESULT_ROWS + 1 };
}

/** Runs inside the child: build the in-memory database, run the query, print JSON. */
const RUNNER = `
const { DatabaseSync } = require("node:sqlite");
let input = "";
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", () => {
  try {
    const p = JSON.parse(input);
    const db = new DatabaseSync(":memory:");
    db.exec(p.schema);
    for (const t of p.tables) {
      if (!t.columns.length) continue;
      const q = (n) => '"' + n.replace(/"/g, '""') + '"';
      const ins = db.prepare("INSERT INTO " + q(t.name) + " VALUES (" + t.columns.map(() => "?").join(",") + ")");
      db.exec("BEGIN");
      for (const row of t.rows) ins.run(...row);
      db.exec("COMMIT");
    }
    const rows = db.prepare("SELECT * FROM (" + p.sql + ") LIMIT " + p.limit).all();
    process.stdout.write(JSON.stringify({ ok: true, rows }));
  } catch (e) {
    process.stdout.write(JSON.stringify({ ok: false, error: String(e && e.message || e).slice(0, 300) }));
  }
});`;

export interface SqlResult {
  rows: Record<string, Cell>[];
  truncated: boolean;
  ms: number;
}

/** Async, so a query the rules refuse comes back as a rejected promise (the caller falls back to one path) rather than a throw. */
export async function runSql(dataset: Dataset, sql: string, timeoutMs = SQL_TIMEOUT_MS): Promise<SqlResult> {
  const checked = checkSql(sql);
  const started = Date.now();
  return new Promise((resolve, reject) => {
    // An empty environment: the child gets no secrets.
    const child = spawn(process.execPath, ["-e", RUNNER], {
      stdio: ["pipe", "pipe", "ignore"],
      env: { NODE_ENV: "production" },
    });
    let out = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new RefusedError(`The query took longer than ${timeoutMs / 1000} s and was stopped.`));
    }, timeoutMs);
    child.stdout.on("data", (d: Buffer) => (out += d.toString()));
    child.on("close", () => {
      clearTimeout(timer);
      try {
        const result = JSON.parse(out) as { ok: boolean; rows?: Record<string, Cell>[]; error?: string };
        if (!result.ok || !result.rows)
          return reject(new RefusedError(`The query failed: ${result.error ?? "no result"}`));
        resolve({
          rows: result.rows.slice(0, MAX_RESULT_ROWS),
          truncated: result.rows.length > MAX_RESULT_ROWS,
          ms: Date.now() - started,
        });
      } catch {
        reject(new RefusedError("The query produced no result."));
      }
    });
    child.stdin.end(JSON.stringify(payload(dataset, checked)));
  });
}
