import type { CubeCell } from "./build";

/**
 * Small-group suppression (AC-24, ICO k-anonymity guidance): any cell covering fewer than `k` people has its
 * numbers hidden. Secondary suppression then hides the smallest sibling when a group would otherwise have
 * exactly one hidden cell, because parent total minus the visible siblings would reveal it.
 */
export const DEFAULT_MIN_GROUP = 5;

const hide = (cell: CubeCell): CubeCell => ({
  ...cell,
  measures: Object.fromEntries(Object.keys(cell.measures).map((k) => [k, null])),
  metrics: Object.fromEntries(Object.keys(cell.metrics).map((k) => [k, null])),
  suppressed: true,
});

/** Siblings share a grouping set and every key part except the set's last dimension. */
function siblingKey(cell: CubeCell): string {
  const parents = cell.set.slice(0, -1).map((d) => cell.key[d]);
  return JSON.stringify([cell.set, parents]);
}

function secondary(cells: CubeCell[]): CubeCell[] {
  const groups = new Map<string, number[]>();
  cells.forEach((cell, i) => {
    if (cell.set.length === 0) return;
    const key = siblingKey(cell);
    groups.set(key, [...(groups.get(key) ?? []), i]);
  });
  const result = [...cells];
  for (const members of groups.values()) {
    const hidden = members.filter((i) => result[i]?.suppressed);
    const visible = members.filter((i) => !result[i]?.suppressed);
    if (hidden.length !== 1 || visible.length === 0) continue;
    const smallest = visible.reduce((a, b) =>
      (result[b]?.entities ?? 0) < (result[a]?.entities ?? 0) ? b : a,
    );
    const cell = result[smallest];
    if (cell) result[smallest] = hide(cell);
  }
  return result;
}

export function suppressSmallGroups(cells: readonly CubeCell[], k = DEFAULT_MIN_GROUP): CubeCell[] {
  return secondary(cells.map((cell) => (cell.entities < k ? hide(cell) : cell)));
}
