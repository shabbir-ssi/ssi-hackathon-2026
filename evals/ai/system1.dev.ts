/**
 * Direct Jev development run (spec §5.10.7, AC-63). Sends the real §5.10 requests for the samples, the HR
 * snapshot and the header-style variants, plus about 20 questions, straight to TypeSafe's Jev, and prints each
 * answer beside the label the generator knows. Run by hand only; it spends the TypeSafe key (well under $0.05).
 *
 *   bun --conditions=react-server evals/ai/system1.dev.ts [domain|column|route]
 *
 * It reads only `TYPESAFE_API_KEY` and never calls the LiteLLM gateway. The model is the pinned default.
 */
import { join } from "node:path";
import { JEV_DEFAULT_MODEL } from "@/lib/env";
import { jevCostUsd } from "@/server/ai/prices";
import { readings } from "@/server/system1/bands";
import { askJev } from "@/server/system1/client";
import { devCases, type DevCase } from "./system1-cases";

export const MISSING_KEY_MESSAGE =
  "TYPESAFE_API_KEY is not set, so no request was sent. Add it to .env.local (server only) and run again.";

export interface DevIo {
  write: (line: string) => void;
  fetch?: typeof fetch;
  root?: string;
  only?: string;
}

const ROOT = join(import.meta.dirname, "..", "..");
const AT_ONCE = 8;

function summary(c: DevCase, result: Awaited<ReturnType<typeof askJev>>): string {
  if (!result.ok) return `NO ANSWER (${result.trigger}: ${result.error})`;
  return readings(c.kind, c.subject, result.answers)
    .map((r) => {
      const name = r.subject.slice(c.subject.length + 1) || r.job;
      return `${name}=${String(r.answer)} ${r.probability.toFixed(2)} ${r.band}`;
    })
    .join(" · ");
}

/** Returns the process exit code: 1 when the key is missing (nothing is sent), else 0. */
export async function runDev(source: Record<string, string | undefined>, io: DevIo): Promise<number> {
  const apiKey = source.TYPESAFE_API_KEY;
  if (!apiKey) {
    io.write(MISSING_KEY_MESSAGE);
    return 1;
  }
  const { cases, skipped } = await devCases(io.root ?? ROOT);
  for (const name of skipped) io.write(`skipped ${name}: source file not found`);
  const chosen = cases.filter((c) => !io.only || c.kind === io.only);
  const config = { apiKey, model: JEV_DEFAULT_MODEL, fetch: io.fetch };
  let tokens = 0;
  let failures = 0;
  for (let i = 0; i < chosen.length; i += AT_ONCE) {
    const batch = chosen.slice(i, i + AT_ONCE);
    const results = await Promise.all(batch.map((c) => askJev(config, c.request)));
    results.forEach((result, k) => {
      const c = batch[k] as DevCase;
      tokens += result.inputTokens;
      if (!result.ok) failures += 1;
      io.write(`${c.name}\n  label: ${c.label}\n  jev:   ${summary(c, result)} (${result.ms} ms)`);
    });
  }
  io.write(
    `${chosen.length} requests · ${failures} without an answer · ${tokens} input tokens · $${jevCostUsd(tokens).toFixed(6)}`,
  );
  return 0;
}

if ((import.meta as ImportMeta & { main?: boolean }).main) {
  const code = await runDev(process.env, {
    write: (line) => process.stdout.write(`${line}\n`),
    only: process.argv[2],
  });
  process.exit(code);
}
