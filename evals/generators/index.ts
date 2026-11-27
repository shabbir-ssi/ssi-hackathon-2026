import * as data from "./data";
import type { Defect } from "./shared";
import * as spreadsheet from "./spreadsheet";

/** One generator per §5.9.2 detector (evals/generate in the docs). Add a defect here and the suite runs it. */
export const DEFECTS: Defect[] = [...Object.values(spreadsheet), ...Object.values(data)];
export type { Case, Defect, Plant } from "./shared";
