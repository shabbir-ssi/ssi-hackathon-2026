import type { Cell, Table } from "@/engine/dataset/types";
import { codesOf, numericView, shapeOf } from "@/engine/tools/views";

/**
 * Column roles read by the AI and checked by code (spec §5.3 Roles). They belong to no pack and are offered on
 * every file. The AI names the column; code runs a fit test and ticks the roles that pass. A role that
 * fails is still shown as the AI's reading, unticked, with the reason.
 */
export const DATA_ROLES = ["outcome", "protected", "entity_id", "ordinal_scale", "tenure"] as const;
export type DataRole = (typeof DATA_ROLES)[number];

export interface RoleClaim {
  role: DataRole;
  column: string;
  reason: string;
  /** For an outcome: the value that counts as "it happened", and whether that is good or bad news. */
  positive?: string | null;
  polarity?: "favourable" | "adverse" | null;
}

export interface RoleReading {
  role: DataRole;
  column: string;
  reason: string;
  /** Code's fit test. */
  verified: boolean;
  /** Why the fit test failed, when it did. */
  why?: string;
  positive?: string;
  polarity?: "favourable" | "adverse";
}

const MAX_AGE = 120;
const CATEGORY = { min: 2, max: 20 } as const;
const SCALE_VALUES = 10;

interface View {
  rows: number;
  values: readonly Cell[];
}

const allNumbers = ({ values }: View) => numericView(values).n === shapeOf(values).present;
const within = (n: number, min: number, max: number) => n >= min && n <= max;

function outcome({ values }: View): string | null {
  return shapeOf(values).distinct === 2 ? null : "an outcome needs exactly two distinct values";
}

function protectedAttribute(view: View): string | null {
  const { distinct, present } = shapeOf(view.values);
  if (within(distinct, CATEGORY.min, CATEGORY.max)) return null;
  const numeric = numericView(view.values);
  const age = present > 0 && allNumbers(view) && numeric.min >= 0 && numeric.max <= MAX_AGE;
  return age ? null : "a protected attribute needs a category with 2–20 values, or an age in years";
}

function entityId({ rows, values }: View): string | null {
  const { distinct, present } = shapeOf(values);
  return rows > 0 && present === rows && distinct === rows ? null : "an id needs every row filled and unique";
}

function ordinalScale(view: View): string | null {
  const reason = "a scale needs consecutive whole numbers with at most 10 distinct values";
  const { distinct, present } = shapeOf(view.values);
  if (present === 0 || !allNumbers(view) || distinct > SCALE_VALUES) return reason;
  const { min, max } = numericView(view.values);
  const whole = view.values.every((v) => v === null || Number.isInteger(v));
  return whole && max - min + 1 === distinct ? null : reason;
}

function tenure(view: View): string | null {
  const ok = shapeOf(view.values).present > 0 && allNumbers(view) && numericView(view.values).min >= 0;
  return ok ? null : "a tenure needs numbers of zero or more";
}

/** Each role's fit test: null when the column fits, else the reason it does not. */
const FIT: Record<DataRole, (view: View) => string | null> = {
  outcome,
  protected: protectedAttribute,
  entity_id: entityId,
  ordinal_scale: ordinalScale,
  tenure,
};

function failure(table: Table, claim: RoleClaim): string | null {
  const index = table.columns.findIndex((c) => c.id === claim.column);
  const column = table.columns[index];
  if (!column) return `no column ${claim.column} in ${table.id}`;
  if (column.specialCategory) return "special-category columns are never used for a role";
  return FIT[claim.role]({ rows: table.rows, values: table.values[index] ?? [] });
}

export function readRole(table: Table, claim: RoleClaim): RoleReading {
  const why = failure(table, claim);
  return {
    role: claim.role,
    column: claim.column,
    reason: claim.reason,
    verified: why === null,
    ...(why === null ? {} : { why }),
    ...(claim.positive ? { positive: claim.positive } : {}),
    ...(claim.polarity ? { polarity: claim.polarity } : {}),
  };
}

/** One reading per claim, in the AI's order; a repeated (role, column) pair is read once. */
export function readRoles(table: Table, claims: readonly RoleClaim[]): RoleReading[] {
  const seen = new Set<string>();
  return claims
    .filter((c) => {
      const key = `${c.role}:${c.column}`;
      return !seen.has(key) && Boolean(seen.add(key));
    })
    .map((c) => readRole(table, c));
}

export interface ConfirmedRoles {
  table: string;
  outcome?: string;
  positive?: Exclude<Cell, null>;
  protected: string[];
}

/** The cell value the AI's "positive" text names (a "1" may be the number 1); undefined when none matches. */
function positiveCell(table: Table, reading: RoleReading): Exclude<Cell, null> | undefined {
  const index = table.columns.findIndex((c) => c.id === reading.column);
  const labels = codesOf(table.values[index] ?? []).labels;
  const match = labels.find((v) => v !== null && String(v) === reading.positive);
  return match ?? undefined;
}

/** The ticked roles the outcome checks and the analysis block run on: the first verified outcome wins. */
export function confirmedRoles(table: Table, readings: readonly RoleReading[]): ConfirmedRoles {
  const outcomeRole = readings.find((r) => r.role === "outcome" && r.verified);
  const positive = outcomeRole ? positiveCell(table, outcomeRole) : undefined;
  return {
    table: table.id,
    ...(outcomeRole ? { outcome: outcomeRole.column } : {}),
    ...(positive === undefined ? {} : { positive }),
    protected: readings.filter((r) => r.role === "protected" && r.verified).map((r) => r.column),
  };
}
