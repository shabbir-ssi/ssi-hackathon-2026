/**
 * Writes the fictional HR snapshot fixture (spec §5.9.11) and its expected results:
 * evals/fixtures/domains/hr-snapshot/staff_snapshot.csv and expected.json.
 *
 *   bun evals/build-hr-snapshot.ts
 *
 * The file is generated, never hand-edited; `evals/domains.eval.test.ts` fails if the committed CSV differs
 * from what the generator produces.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HR_SNAPSHOT, hrSnapshot } from "./generators/hr-snapshot";

const dir = join(import.meta.dirname, "fixtures", "domains", "hr-snapshot");
const { bytes, expected } = hrSnapshot();
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, `${HR_SNAPSHOT.table}.csv`), bytes);
writeFileSync(join(dir, "expected.json"), `${JSON.stringify(expected, null, 2)}\n`);
