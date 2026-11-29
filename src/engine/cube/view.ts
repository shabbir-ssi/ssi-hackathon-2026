import { slice, type CubeCell } from "./build";
import type { CubeDefinition } from "./definition";
import type { BuiltCube, DroppedCube } from "./design-loop";

/**
 * What the result screen keeps of a file's cube set: every built cube with a small sample of its cells (from its
 * first grouping), and every dropped design with code's reason. The full cells stay in the `cubes` table.
 */
export const SAMPLE_CELLS = 8;

/** One architect call and the problems code found in its designs ("cube name: problem"). */
export interface DesignAttempt {
  attempt: number;
  problems: string[];
}

export interface CubeView {
  definition: CubeDefinition;
  sample: CubeCell[];
  /** All cells in the stored cube (absent on results stored before cube sets). */
  cellCount?: number;
  /** 1: the first design; 2: the redo; "code": made by code (the time cube, HR headcount). */
  design?: BuiltCube["design"];
}

export interface CubeSetView {
  built: CubeView[];
  dropped: DroppedCube[];
}

export const firstSet = (def: CubeDefinition) => def.groupingSets.find((s) => s.length > 0) ?? [];

export function cubeView(
  cube: { definition: CubeDefinition; cells: CubeCell[]; design?: BuiltCube["design"] },
  size = SAMPLE_CELLS,
): CubeView {
  return {
    definition: cube.definition,
    sample: slice(cube.cells, firstSet(cube.definition), size),
    cellCount: cube.cells.length,
    ...(cube.design ? { design: cube.design } : {}),
  };
}
