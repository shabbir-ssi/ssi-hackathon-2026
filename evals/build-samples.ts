/**
 * Builds samples/<id>/result.json by running the real audit pipeline on each fictional source file
 * (spec §6 step 10). Uses the LiteLLM gateway (needs LITELLM_* and MODEL_* in the environment).
 *
 *   bun --conditions=react-server evals/build-samples.ts                 # all samples, real models
 *   bun --conditions=react-server evals/build-samples.ts --recorded --out <dir>   # layout preview only
 *
 * --recorded replays canned agent replies and refuses to write into samples/: recorded output must never be
 * committed as if a model had produced it.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Duplex } from "node:stream";
import { createGunzip, createGzip } from "node:zlib";
import { join, resolve } from "node:path";
import { system1Facts } from "@/components/result/badges";
import type { StepRow } from "@/components/result/types";
import { encodeDataset } from "@/engine/dataset/codec";
import { parseFile } from "@/engine/parse";
import { JEV_DEFAULT_MODEL } from "@/lib/env";
import {
  createCaller,
  gatewayModels,
  type CallRecord,
  type Caller,
  type ModelSource,
} from "@/server/ai/provider";
import { CAPS, RunBudget } from "@/server/budget/run-budget";
import { system1Config } from "@/server/system1/config";
import { createSystem1 } from "@/server/system1/judge";
import type { S1StepRow } from "@/server/system1/records";
import type { Sample, SampleId } from "@/server/cache/samples";
import { auditPipeline } from "@/server/workflows/audit";
import { auditReplies, SALES_CUBE } from "./harness/audit-replies";
import { recordedModels } from "./harness/recorded";

const SAMPLES: { id: SampleId; file: string; title: string; description: string }[] = [
  {
    id: "hr-kestrel",
    file: "hr-kestrel.csv",
    title: "Kestrel staff list",
    description:
      "220 employees of a fictional company: turnover, pay gap and promotion screening, with names masked.",
  },
  {
    id: "gl-journal",
    file: "gl-journal.csv",
    title: "General ledger journal",
    description: "A year of journal lines with an unbalanced entry, a post-closing entry and unusual users.",
  },
  {
    id: "sales-orders",
    file: "sales-orders.csv",
    title: "Sales order lines",
    description:
      "A year of order lines with a negative quantity, a price and a discount far off the norm, weekend orders and a line entered twice.",
  },
];
const LICENCE = "Fictional data generated for Two-Key";

/** Bun 1.3 lacks the Web Compression Streams the codec uses (browsers and Node have them): bridge to zlib. */
function bridgeCompressionStreams(): void {
  if ("CompressionStream" in globalThis) return;
  const make = (zlib: () => Duplex) =>
    class {
      readonly readable: ReadableStream;
      readonly writable: WritableStream;
      constructor() {
        const web = Duplex.toWeb(zlib());
        this.readable = web.readable as ReadableStream;
        this.writable = web.writable as WritableStream;
      }
    };
  Object.assign(globalThis, { CompressionStream: make(createGzip), DecompressionStream: make(createGunzip) });
}

const callStep = (c: CallRecord): StepRow => ({
  agent: c.role,
  model: c.model,
  tier: c.tier,
  tokensIn: c.tokensIn,
  tokensOut: c.tokensOut,
  costUsd: c.costUsd,
  ms: c.ms,
  type: "run.step.finished",
  ok: c.ok,
});

/** A System 1 request as the Agents panel shows it: its band, who answered, and Jev's model, cost and time. */
const system1Step = (row: S1StepRow): StepRow => ({
  agent: row.agent,
  model: row.model,
  tier: null,
  tokensIn: row.tokensIn,
  tokensOut: 0,
  costUsd: row.costUsd,
  ms: row.ms,
  type: "system1.judged",
  ok: true,
  ...system1Facts(row.data),
});

/** The run's System 1 as a live run has it: Jev first when TYPESAFE_API_KEY is set, its gate always open. */
function system1For(call: Caller, budget: RunBudget, steps: StepRow[], recorded: boolean) {
  const config = recorded
    ? { apiKey: null, model: JEV_DEFAULT_MODEL, disabled: "missing_key" as const }
    : system1Config();
  return createSystem1({
    call,
    budget,
    gate: { open: async () => true, add: async () => true },
    config,
    sink: (row) => {
      if (row.type === "system1.judged") steps.push(system1Step(row));
    },
  });
}

async function build(
  spec: (typeof SAMPLES)[number],
  models: ModelSource,
  recorded: boolean,
): Promise<Sample> {
  const bytes = readFileSync(join(process.cwd(), "samples", "sources", spec.file));
  const dataset = await parseFile(new Uint8Array(bytes), spec.file);
  // Model calls and System 1 requests in the order they finished, as a live run's steps rows are.
  const steps: StepRow[] = [];
  const budget = new RunBudget(CAPS.audit);
  const started = Date.now();
  // The timeline goes to stdout so a build is also a timing measurement: when each call finished and how long it took.
  const onCall = (r: CallRecord) => {
    steps.push(callStep(r));
    const at = ((Date.now() - started) / 1000).toFixed(1);
    process.stdout.write(
      `  +${at}s ${r.role} ${r.tier} ${(r.ms / 1000).toFixed(1)}s ${r.ok ? "ok" : "failed"}\n`,
    );
  };
  const call = createCaller({ models, budget, onCall });
  const s1 = system1For(call, budget, steps, recorded);
  const { result, cells, derived } = await auditPipeline(
    { call, emit: async () => {}, asOf: new Date().toISOString().slice(0, 10), s1 },
    dataset,
  );
  const cubes = [
    ...(result.cube.definition ? [{ definition: result.cube.definition, cells }] : []),
    ...(derived?.definition ? [{ definition: derived.definition, cells: derived.cells }] : []),
  ];
  return {
    id: spec.id,
    title: spec.title,
    description: spec.description,
    source: { fileName: spec.file, licence: LICENCE },
    ranAt: new Date().toISOString(),
    datasetGz: (await encodeDataset(dataset)).base64,
    audit: result,
    cubes,
    steps,
    costUsd: budget.spentUsd,
    elapsedMs: Date.now() - started,
  };
}

async function main(): Promise<void> {
  bridgeCompressionStreams();
  const args = process.argv.slice(2);
  const recorded = args.includes("--recorded");
  const outArg = args[args.indexOf("--out") + 1];
  const out = resolve(args.includes("--out") && outArg ? outArg : join(process.cwd(), "samples"));
  if (recorded && out.startsWith(resolve(process.cwd(), "samples")))
    throw new Error("--recorded output may not be written into samples/; pass --out <scratch dir>");
  const models = recorded
    ? recordedModels(auditReplies({ pack: "sales-orders", confidence: 0.5, cube: SALES_CUBE }))
    : gatewayModels();
  const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : undefined;
  for (const spec of SAMPLES.filter((x) => !only || x.id === only)) {
    const sample = await build(spec, models, recorded).catch((error: unknown) => {
      process.stdout.write(
        `${spec.id}: FAILED: ${error instanceof Error ? error.message.slice(0, 200) : "error"}\n`,
      );
      return null;
    });
    if (!sample) continue;
    mkdirSync(join(out, spec.id), { recursive: true });
    writeFileSync(join(out, spec.id, "result.json"), `${JSON.stringify(sample)}\n`);
    const typed = sample.steps.filter((s) => s.type === "system1.judged");
    const jevCost = typed.reduce((n, s) => n + s.costUsd, 0);
    process.stdout.write(
      `${spec.id}: ${sample.audit.findings.filter((f) => f.status === "proven").length} findings, $${sample.costUsd.toFixed(4)} (Jev $${jevCost.toFixed(5)}), ${sample.steps.filter((s) => s.tier).length} Claude calls, System 1 requests answered by Jev ${typed.filter((s) => !s.byClaude).length} and by Claude ${typed.filter((s) => s.byClaude).length}, ${(sample.elapsedMs / 1000).toFixed(1)} s, domain ${sample.audit.domain.pack}\n`,
    );
  }
}

await main();
