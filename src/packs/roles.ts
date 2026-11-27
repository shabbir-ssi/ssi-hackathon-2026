import type { Table } from "@/engine/dataset/types";
import type { Mapping, Pack, Role } from "./types";

/** Matches a table's columns to a pack's roles, one column per role, in role order. */

const typeOk = (role: Role, physical: string) =>
  !role.type || (Array.isArray(role.type) ? role.type.includes(physical as never) : role.type === physical);

export function mapRoles(roles: readonly Role[], table: Table): Mapping {
  const used = new Set<string>();
  const map: Record<string, string> = {};
  for (const role of roles) {
    const column = table.columns.find(
      (c) =>
        !used.has(c.id) &&
        !c.specialCategory &&
        typeOk(role, c.physical) &&
        (role.names.test(c.id) || role.names.test(c.header)),
    );
    if (column) {
      map[role.id] = column.id;
      used.add(column.id);
    }
  }
  return map;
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
