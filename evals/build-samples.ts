/**
 * Builds samples/<id>/result.json by running the real audit pipeline on each fictional source file
 * (spec step 12). Uses the LiteLLM gateway (needs LITELLM_* and MODEL_* in the environment).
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
import type { StepRow } from "@/components/result/types";
import { encodeDataset } from "@/engine/dataset/codec";
import { parseFile } from "@/engine/parse";
import { createCaller, gatewayModels, type CallRecord, type ModelSource } from "@/server/ai/provider";
import { CAPS, RunBudget } from "@/server/budget/run-budget";
import type { Sample, SampleId } from "@/server/cache/samples";
import { auditPipeline } from "@/server/workflows/audit";
import { auditReplies, PAYABLES_CUBE } from "./harness/audit-replies";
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
    id: "ap-invoices",
    file: "ap-invoices.csv",
    title: "Supplier invoices",
    description: "480 supplier invoices with a duplicate payment and a vendor spelt two ways.",
  },
  {
    id: "timesheets",
    file: "timesheets.csv",
    title: "Consulting timesheets",
    description:
      "Three months of time entries: utilization, realization, an over-24-hour day and weekend work.",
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

function stepsOf(calls: CallRecord[]): StepRow[] {
  return calls.map((c) => ({
    agent: c.role,
    model: c.model,
    tier: c.tier,
    tokensIn: c.tokensIn,
    tokensOut: c.tokensOut,
    costUsd: c.costUsd,
    ms: c.ms,
    type: "run.step.finished",
    ok: c.ok,
  }));
}

async function build(spec: (typeof SAMPLES)[number], models: ModelSource): Promise<Sample> {
  const bytes = readFileSync(join(process.cwd(), "samples", "sources", spec.file));
  const dataset = await parseFile(new Uint8Array(bytes), spec.file);
  const calls: CallRecord[] = [];
  const budget = new RunBudget(CAPS.audit);
  const call = createCaller({ models, budget, onCall: (r) => void calls.push(r) });
  const started = Date.now();
  const { result, cells, derived } = await auditPipeline(
    { call, emit: async () => undefined, asOf: new Date().toISOString().slice(0, 10) },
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
    steps: stepsOf(calls),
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
    ? recordedModels(auditReplies({ pack: "payables", confidence: 0.5, cube: PAYABLES_CUBE }))
    : gatewayModels();
  const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : undefined;
  for (const spec of SAMPLES.filter((x) => !only || x.id === only)) {
    const sample = await build(spec, models).catch((error: unknown) => {
      process.stdout.write(
        `${spec.id}: FAILED: ${error instanceof Error ? error.message.slice(0, 200) : "error"}\n`,
      );
      return null;
    });
    if (!sample) continue;
    mkdirSync(join(out, spec.id), { recursive: true });
    writeFileSync(join(out, spec.id, "result.json"), `${JSON.stringify(sample)}\n`);
    process.stdout.write(
      `${spec.id}: ${sample.audit.findings.filter((f) => f.status === "proven").length} findings, $${sample.costUsd.toFixed(4)}\n`,
    );
  }
}

await main();
