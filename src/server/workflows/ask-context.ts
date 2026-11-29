import "server-only";
import { getPack, runPack, type PackId } from "@/packs";
import { createCaller, type CallRecord, type ModelSource } from "../ai/provider";
import { settle } from "../budget/budget";
import { CAPS, RunBudget } from "../budget/run-budget";
import { answerCacheKey } from "../cache/answer-key";
import { findCachedAnswer, saveAnswer } from "../cache/answers";
import { ensureSampleUpload, sampleIdSchema, SAMPLES_DIR } from "../cache/samples";
import type { Db } from "../db/client";
import { listCubes } from "../db/queries/results";
import { getUpload, loadDataset } from "../db/queries/uploads";
import { normalizeQuestion, screenQuestion } from "../guards/question";
import { admit } from "../guards/quotas";
import { createSystem1 } from "../system1/judge";
import { dbGate } from "../system1/run-state";
import { askPipeline, type Answer } from "./ask";
import { auditRules } from "./ask-rules";
import { primaryTable } from "./domain";

/** Everything around one question: sample loading, cache, admission, the pipeline, saving and settling. */
export interface QuestionRequest {
  uploadId?: string;
  sampleId?: string;
  question: string;
  visitor: string;
  now: Date;
  models: () => ModelSource;
  samplesDir?: string;
}

export interface Usage {
  calls: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  ms: number;
}

export type AnswerResponse = Answer & { usage: Usage; cached: boolean; uploadId: string };

const usageOf = (records: CallRecord[]): Usage => ({
  calls: records.length,
  tokensIn: records.reduce((n, r) => n + r.tokensIn, 0),
  tokensOut: records.reduce((n, r) => n + r.tokensOut, 0),
  costUsd: Math.round(records.reduce((n, r) => n + r.costUsd, 0) * 1e6) / 1e6,
  ms: records.reduce((n, r) => n + r.ms, 0),
});

async function resolveUpload(database: Db, req: QuestionRequest): Promise<string> {
  if (req.sampleId)
    return ensureSampleUpload(database, sampleIdSchema.parse(req.sampleId), req.samplesDir ?? SAMPLES_DIR);
  return getUpload(database, req.uploadId ?? "").then((u) => u.id);
}

async function context(database: Db, uploadId: string, asOf: string) {
  const [upload, dataset, cubes] = await Promise.all([
    getUpload(database, uploadId),
    loadDataset(database, uploadId),
    listCubes(database, uploadId),
  ]);
  const table = primaryTable(dataset.tables);
  if (!table) throw new Error("the dataset has no tables");
  // Every cube of the upload's set goes to key 1, which picks the one to compute from.
  const cubeSet = cubes.map((c) => ({ def: c.definition, cells: c.cells }));
  const pack = getPack((upload.domain ?? "generic") as PackId);
  const run = runPack(pack, dataset, table.id, asOf);
  return {
    dataset,
    table,
    cubes: cubeSet,
    metrics: run.metrics,
    rules: auditRules(run, table),
    privacy: pack.id === "hr" || cubeSet.some((c) => c.def.privacy),
  };
}

/**
 * Only answers with a verified result are reused. Refusals and "can't answer" replies are re-asked, so an
 * improved guard, metric or prompt takes effect instead of a stale refusal being served forever.
 */
const reusable = (answer: Pick<Answer, "verifiedBy">) =>
  answer.verifiedBy === "two_keys" || answer.verifiedBy === "one_path";

export async function answerQuestion(database: Db, req: QuestionRequest): Promise<AnswerResponse> {
  const uploadId = await resolveUpload(database, req);
  const normalized = answerCacheKey(normalizeQuestion(req.question));
  const cached = await findCachedAnswer<AnswerResponse>(database, uploadId, normalized);
  if (cached && reusable(cached))
    return { ...cached, cached: true, usage: { calls: 0, tokensIn: 0, tokensOut: 0, costUsd: 0, ms: 0 } };
  const question = screenQuestion(req.question, uploadId);
  await admit(database, { visitor: req.visitor, kind: "questions", capUsd: CAPS.question, now: req.now });
  const budget = new RunBudget(CAPS.question);
  const records: CallRecord[] = [];
  try {
    const ctx = await context(database, uploadId, req.now.toISOString().slice(0, 10));
    const call = createCaller({ models: req.models(), budget, onCall: (r) => void records.push(r) });
    // The router's Jev cost goes on this question's budget; the typed judge's call is one of its records.
    const s1 = createSystem1({ call, budget, gate: dbGate(database) });
    const answer = await askPipeline(call, { question, ...ctx }, s1);
    const response: AnswerResponse = { ...answer, usage: usageOf(records), cached: false, uploadId };
    if (!reusable(answer)) return response;
    await saveAnswer(database, {
      uploadId,
      normalized,
      visitor: req.visitor,
      result: response,
      verifiedBy: answer.verifiedBy,
      interpretation: answer.interpretation,
      costUsd: budget.spentUsd,
    });
    return response;
  } finally {
    await settle(database, CAPS.question, budget.spentUsd);
  }
}
