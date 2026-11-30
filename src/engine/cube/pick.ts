import { grainColumns, type CubeDefinition } from "./definition";

/** What one row of a cube stands for, in code's words. */
export function rowMeaning(def: CubeDefinition): string {
  const grain = grainColumns(def).join(" + ");
  return def.rollup ? `one ${def.rollup.by} (file rows rolled up by ${def.rollup.by})` : `one ${grain}`;
}
