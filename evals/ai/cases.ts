import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Dataset } from "@/engine/dataset/types";
import { parseFile } from "@/engine/parse";

/**
 * Labelled inputs for the live agent evals (AC-62). The AI analyst's domain is scored on ten labelled files:
 * the three samples, the three domain fixtures, one header-renamed variant of each fixture (what real exports
 * look like), and the HR snapshot fixture, which runs as a whole audit (`HR_SNAPSHOT`).
 */
const ROOT = join(import.meta.dirname, "..", "..");

const FILES: { pack: string; path: string; variant: boolean }[] = [
  { pack: "ledger", path: "evals/fixtures/domains/ledger/journal.csv", variant: true },
  { pack: "sales-orders", path: "evals/fixtures/domains/sales-orders/orders.csv", variant: true },
  { pack: "hr", path: "evals/fixtures/domains/hr/employees.csv", variant: true },
  { pack: "hr", path: "samples/sources/hr-kestrel.csv", variant: false },
  { pack: "ledger", path: "samples/sources/gl-journal.csv", variant: false },
  { pack: "sales-orders", path: "samples/sources/sales-orders.csv", variant: false },
];

export const HR_SNAPSHOT = {
  pack: "hr",
  path: "evals/fixtures/domains/hr-snapshot/staff_snapshot.csv",
  outcome: "left_firm",
};

/** The header style of a vendor export: abbreviations and Title Case words. */
const abbreviate = (h: string) =>
  h
    .replace("number", "no")
    .replace("employee", "emp")
    .replace("amount", "amt")
    .replace("date", "dt")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());

function renameHeader(csv: string, rename: (h: string) => string): string {
  const [header = "", ...rest] = csv.split("\n");
  return [header.split(",").map(rename).join(","), ...rest].join("\n");
}

export interface DomainCase {
  name: string;
  pack: string;
  dataset: Promise<Dataset>;
}

export const readDataset = (path: string): Promise<Dataset> => {
  const name = path.split("/").pop() ?? path;
  return parseFile(new TextEncoder().encode(readFileSync(join(ROOT, path), "utf8")), name);
};

export function domainCases(): DomainCase[] {
  return FILES.flatMap(({ pack, path, variant }) => {
    const text = readFileSync(join(ROOT, path), "utf8");
    const name = path.split("/").pop() ?? path;
    const original = { name, pack, dataset: readDataset(path) };
    if (!variant) return [original];
    const renamed = parseFile(new TextEncoder().encode(renameHeader(text, abbreviate)), name);
    return [original, { name: `${name} (renamed headers)`, pack, dataset: renamed }];
  });
}
