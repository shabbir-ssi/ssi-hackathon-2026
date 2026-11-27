import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { cacheLife } from "next/cache";

/**
 * The spec's Markdown (SPEC_FILE in src/lib/product.ts), read once at build and cached. The path is written
 * as literal segments so the bundler traces just this file, not the whole project.
 */
export async function readSpec(): Promise<string> {
  "use cache";
  cacheLife("max");
  return readFile(join(process.cwd(), "docs", "specs", "SPEC-S-0001-two-key-app.md"), "utf8");
}
