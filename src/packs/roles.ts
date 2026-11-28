import type { Table } from "@/engine/dataset/types";
import type { Mapping, Pack, Role } from "./types";

/** Matches a table's columns to a pack's roles, one column per role, in role order. */

const typeOk = (role: Role, physical: string) =>
  !role.type || (Array.isArray(role.type) ? role.type.includes(physical as never) : role.type === physical);

/** "InvoiceDate", "customerID", "Due Date" → "invoice_date", "customer_id", "due_date", so camelCase headers match. */
export function snakeCase(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .replace(/[\s\-.]+/g, "_")
    .toLowerCase();
}

const nameMatches = (role: Role, id: string, header: string) =>
  role.names.test(id) || role.names.test(header) || role.names.test(snakeCase(header));

export function mapRoles(roles: readonly Role[], table: Table): Mapping {
  const used = new Set<string>();
  const map: Record<string, string> = {};
  for (const role of roles) {
    const column = table.columns.find(
      (c) =>
        !used.has(c.id) &&
        !c.specialCategory &&
        typeOk(role, c.physical) &&
        nameMatches(role, c.id, c.header),
    );
    if (column) {
      map[role.id] = column.id;
      used.add(column.id);
    }
  }
  return map;
}

/**
 * Applies the typed readings' pack roles (spec §5.3 "Roles", §5.10.2) over the header rules: a reading names a
 * column for a role; it is used when the column exists, is not special-category and has the role's declared
 * type (the fit test). A column taken by a reading is released from any role the header rules gave it.
 */
export function withReadings(roles: readonly Role[], table: Table, map: Mapping, readings: Mapping): Mapping {
  let out: Record<string, string> = { ...map };
  for (const role of roles) {
    const column = table.columns.find((c) => c.id === readings[role.id]);
    if (!column || column.specialCategory || !typeOk(role, column.physical)) continue;
    out = Object.fromEntries(Object.entries(out).filter(([, taken]) => taken !== column.id));
    out[role.id] = column.id;
  }
  return out;
}

/** Required roles with no matching column, by label: the reason a pack is refused (AC-21). */
export function missingRoles(pack: Pack, map: Mapping): string[] {
  return pack.roles.filter((r) => r.required && !map[r.id]).map((r) => r.label);
}

/** Share of a pack's roles the table fills (required roles count double): a detection signal, not a verdict. */
export function packSignal(pack: Pack, table: Table): number {
  if (pack.roles.length === 0) return 0;
  const map = mapRoles(pack.roles, table);
  const weight = (r: Role) => (r.required ? 2 : 1);
  const total = pack.roles.reduce((n, r) => n + weight(r), 0);
  return pack.roles.reduce((n, r) => n + (map[r.id] ? weight(r) : 0), 0) / total;
}
