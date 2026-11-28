/**
 * Findings as CSV (AC-30). Any cell starting with =, +, -, @, tab or carriage return is prefixed with an
 * apostrophe so a spreadsheet shows it as text instead of running it as a formula (OWASP CSV injection).
 */
const FORMULA_START = /^[=+\-@\t\r]/;

export function escapeCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  const safe = FORMULA_START.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function toCsv(headers: readonly string[], rows: readonly (readonly unknown[])[]): string {
  return [headers, ...rows].map((row) => row.map(escapeCell).join(",")).join("\r\n");
}

export interface ExportableFinding {
  id: string;
  /** Absent on an AI result that code did not confirm. */
  severity?: string;
  status: string;
  title: string;
  claim: string;
  tool: string;
  hits: number;
  where: string[];
  reason?: string;
  proposedBy: string;
  resultHash?: string;
}

export const FINDING_COLUMNS = [
  "id",
  "severity",
  "status",
  "check",
  "finding",
  "method",
  "affected",
  "where",
  "reason",
  "proposed_by",
  "evidence_hash",
];

export function findingsCsv(findings: readonly ExportableFinding[]): string {
  return toCsv(
    FINDING_COLUMNS,
    findings.map((f) => [
      f.id,
      f.severity ?? "",
      f.status,
      f.title,
      f.claim,
      f.tool,
      f.hits,
      f.where.join("; "),
      f.reason ?? "",
      f.proposedBy,
      f.resultHash ?? "",
    ]),
  );
}
