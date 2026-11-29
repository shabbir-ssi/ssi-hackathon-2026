import "server-only";
import type { PlanCube } from "@/engine/cube/plan";
import type { Dataset, Table } from "@/engine/dataset/types";
import { getPack, PACK_IDS, runPackWith, type PackId } from "@/packs";
import { createCaller, type CallRecord, type ModelSource } from "../ai/provider";
import { settle } from "../budget/budget";
import { CAPS, RunBudget } from "../budget/run-budget";
import { answerCacheKey } from "../cache/answer-key";
import { findCachedAnswer, saveAnswer } from "../cache/answers";
import { ensureSampleUpload, isSampleId, loadSample, sampleIdSchema, SAMPLES_DIR } from "../cache/samples";
import type { Db } from "../db/client";
import { listCubes } from "../db/queries/results";
import { getRun } from "../db/queries/runs";
import { getUpload, latestFinishedRun, loadDataset } from "../db/queries/uploads";
import { normalizeQuestion, screenQuestion } from "../guards/question";
import { admit } from "../guards/quotas";
import { createSystem1 } from "../system1/judge";
import { dbGate } from "../system1/run-state";
import { askPipeline, type Answer } from "./ask";
import { auditRules } from "./ask-rules";
import type { AuditResult } from "./audit";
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

/** What Ask keeps of the stored audit: the verdict's pack and the columns it ran on (AI and System 1 readings). */
export type StoredAudit = Pick<AuditResult, "packMap"> & { domain?: { pack: string } };

const packIdOf = (id: string | null | undefined): PackId =>
  (PACK_IDS as readonly string[]).includes(id ?? "") ? (id as PackId) : "generic";

/**
 * The pack run Ask answers with: the same pack as the audit, on the same columns (owner, 2026-11-29). There are
 * no column requirements: whatever the file allows runs, the rest is simply not offered, and nothing throws.
 * Every cube of the upload's set goes to key 1, which picks the one to compute from.
 */
export function askPackContext(input: {
  dataset: Dataset;
  table: Table;
  cubes?: PlanCube[];
  audit: StoredAudit | null;
  domain?: string | null;
  asOf: string;
}) {
  const { dataset, table, audit } = input;
  const cubeSet = input.cubes ?? [];
  const pack = getPack(packIdOf(audit?.domain?.pack ?? input.domain));
  const readings = audit?.packMap;
  const run = runPackWith(pack, dataset, {
    tableId: table.id,
    asOf: input.asOf,
    ...(readings ? { readings } : {}),
  });
  return {
    dataset,
    table,
    cubes: cubeSet,
    metrics: run.metrics,
    rules: auditRules(run, table),
    privacy: pack.id === "hr" || cubeSet.some((c) => c.def.privacy),
  };
}

/** The audit stored for an upload: the sample's committed one, else the upload's latest finished run, if any. */
async function storedAudit(
  database: Db,
  upload: { id: string; sampleId: string | null },
  samplesDir?: string,
): Promise<StoredAudit | null> {
  if (upload.sampleId && isSampleId(upload.sampleId))
    return loadSample(upload.sampleId, samplesDir ?? SAMPLES_DIR).then((s) => s.audit as StoredAudit);
  const run = await latestFinishedRun(database, upload.id);
  return run ? ((await getRun(database, run.id)).report as StoredAudit | null) : null;
}

async function context(database: Db, uploadId: string, asOf: string, samplesDir?: string) {
  const [upload, dataset, cubes] = await Promise.all([
    getUpload(database, uploadId),
    loadDataset(database, uploadId),
    listCubes(database, uploadId),
  ]);
  const table = primaryTable(dataset.tables);
  if (!table) throw new Error("the dataset has no tables");
  const cubeSet = cubes.map((c) => ({ def: c.definition, cells: c.cells }));
  const audit = await storedAudit(database, upload, samplesDir);
  return askPackContext({ dataset, table, cubes: cubeSet, audit, domain: upload.domain, asOf });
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
    const ctx = await context(database, uploadId, req.now.toISOString().slice(0, 10), req.samplesDir);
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
