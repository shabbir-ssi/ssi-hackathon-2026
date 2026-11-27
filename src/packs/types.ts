import type { Dataset, PhysicalType, Table } from "@/engine/dataset/types";
import type { ToolName } from "@/engine/tools/types";

/**
 * Domain packs (spec §5.9.4): data, not code paths. A pack names the columns it understands (roles), the
 * checks it runs (a catalogue tool plus arguments) and its metrics with fixed formulas. The domain
 * classifier picks a pack; it can never add a check or change a formula.
 */
export const PACK_IDS = [
  "ledger",
  "payables",
  "receivables",
  "sales-orders",
  "sales-pipeline",
  "hr",
  "projects",
  "generic",
] as const;
export type PackId = (typeof PACK_IDS)[number];

export interface Role {
  id: string;
  label: string;
  /** Matched against column ids and headers. */
  names: RegExp;
  type?: PhysicalType | PhysicalType[];
  required?: boolean;
}

/** Role id → column id in the audited table. */
export type Mapping = Readonly<Record<string, string>>;

export interface PackContext {
  dataset: Dataset;
  table: Table;
  map: Mapping;
  /** The run date (ISO), for ageing, currency and headcount at period end. */
  asOf: string;
}

export interface PackCheck {
  title: string;
  tool: ToolName;
  /** Roles that must be mapped for the check to run; otherwise it is reported as not run. */
  needs: string[];
  args: (c: PackContext) => Record<string, unknown>;
}

export type MetricValue = number | Record<string, number> | null;

export interface PackMetric {
  id: string;
  label: string;
  /** The fixed formula in words, shown on every answer that uses it. */
  formula: string;
  needs: string[];
  compute: (c: PackContext) => MetricValue;
}

export interface Pack {
  id: PackId;
  label: string;
  rowType: string;
  roles: Role[];
  checks: PackCheck[];
  metrics: PackMetric[];
  /** Five suggested questions shown under the Ask box. */
  questions: string[];
}
