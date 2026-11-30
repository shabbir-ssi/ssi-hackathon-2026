import "server-only";
import { spawn } from "node:child_process";
import { Parser } from "node-sql-parser";
import { RefusedError } from "@/lib/errors";
import type { Cell, Dataset, Table } from "@/engine/dataset/types";

/**
 * The Ask key's SQL sandbox (spec §5.7, AC-20). The model's SQL must parse as exactly one SELECT, with no
 * WITH RECURSIVE and no blocked functions. It then runs on an in-memory SQLite copy of every row and column
 * of the dataset inside a separate Node process with an empty environment, killed after 10 seconds. The
 * query reads all rows; at most MAX_RESULT_ROWS come back for display, with the full result count.
 */
export const SQL_TIMEOUT_MS = 10_000;
export const MAX_RESULT_ROWS = 500;

const BLOCKED =
  /\b(load_extension|readfile|writefile|edit|zeroblob|randomblob|fts\d|sqlite_\w+)\s*\(|\b(pragma|attach|detach|vacuum)\b/i;
const parser = new Parser();

const firstLine = (error: unknown) =>
  String(error instanceof Error ? error.message : error)
    .split("\n")[0]
    ?.slice(0, 200);

export function checkSql(sql: string): string {
  const text = sql.trim().replace(/;+\s*$/, "");
  if (/\bwith\s+recursive\b/i.test(text)) throw new RefusedError("Recursive queries are not allowed.");
  if (BLOCKED.test(text))
    throw new RefusedError("The query uses a function or statement that is not allowed.");
  let ast: unknown;
  try {
    ast = parser.astify(text, { database: "Sqlite" });
  } catch (error) {
    throw new RefusedError(`The query is not valid SQL: ${firstLine(error)}`);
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

/** The SQLite type a column of this physical type has in the sandbox copy. */
export const sqlType = (physical: string): string => SQL_TYPE[physical] ?? "TEXT";

export function schemaOf(dataset: Dataset): string {
  return dataset.tables
    .map(
      (t: Table) =>
        `CREATE TABLE ${quote(t.id)} (${t.columns.map((c) => `${quote(c.id)} ${sqlType(c.physical)}`).join(", ")});`,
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
    const rows = Array.from({ length: t.rows }, (_, r) =>
      t.columns.map((_c, i) => {
        const v = t.values[i]?.[r] ?? null;
        return typeof v === "boolean" ? Number(v) : v;
      }),
    );
    return { name: t.id, columns: t.columns.map((c) => c.id), rows };
  });
  return { tables, schema: schemaOf(dataset), sql, limit: MAX_RESULT_ROWS };
}

/** Runs inside the child: build the in-memory database, run the query over every row, print JSON. */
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
    const rows = [];
    let total = 0;
    for (const row of db.prepare(p.sql).iterate()) {
      if (total < p.limit) rows.push(row);
      total += 1;
    }
    process.stdout.write(JSON.stringify({ ok: true, rows, total }));
  } catch (e) {
    process.stdout.write(JSON.stringify({ ok: false, error: String(e && e.message || e).slice(0, 300) }));
  }
});`;

export interface SqlResult {
  /** At most MAX_RESULT_ROWS rows, for display. */
  rows: Record<string, Cell>[];
  /** Every row the query returned. */
  total: number;
  truncated: boolean;
  ms: number;
}

interface RunnerReply {
  ok: boolean;
  rows?: Record<string, Cell>[];
  total?: number;
  error?: string;
}

function readReply(out: string, started: number): SqlResult {
  let result: RunnerReply;
  try {
    result = JSON.parse(out) as RunnerReply;
  } catch {
    throw new RefusedError("The query produced no result.");
  }
  if (!result.ok || !result.rows) throw new RefusedError(`The query failed: ${result.error ?? "no result"}`);
  const total = result.total ?? result.rows.length;
  return { rows: result.rows, total, truncated: total > result.rows.length, ms: Date.now() - started };
}

/** Async, so a query the rules refuse comes back as a rejected promise rather than a throw. */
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
        resolve(readReply(out, started));
      } catch (error) {
        reject(error instanceof Error ? error : new RefusedError("The query produced no result."));
      }
    });
    child.stdin.end(JSON.stringify(payload(dataset, checked)));
  });
}
