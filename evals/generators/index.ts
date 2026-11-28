import * as data from "./data";
import * as relationships from "./relationships";
import type { Defect } from "./shared";
import * as spreadsheet from "./spreadsheet";
import * as structure from "./structure";

/** One generator per §5.9.2 detector (evals/generate in the docs). Add a defect here and the suite runs it. */
export const DEFECTS: Defect[] = [...Object.values(spreadsheet), ...Object.values(data)];
/** Amendment A1 (§10.5): structure defects (AC-35) and relationship defects (AC-36), scored on the audit's own calls. */
export const STRUCTURE_DEFECTS: Defect[] = Object.values(structure);
export const RELATIONSHIP_DEFECTS: Defect[] = Object.values(relationships);
export type { Case, Defect, Plant } from "./shared";
