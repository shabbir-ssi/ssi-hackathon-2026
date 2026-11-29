import type { OutputPreview } from "@/server/stream/output-preview";
import type { AuditResult } from "@/server/workflows/audit";

/** Everything the result screen shows, for a live run or a committed sample (the same shape for both). */
export interface StepRow {
  agent: string;
  model: string | null;
  tier: "fast" | "strong" | null;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  ms: number;
  type: string;
  ok: boolean;
  /** 1 for a first try, 2+ for a retry (runs recorded before attempts were numbered have none). */
  attempt?: number;
  /** Why an attempt failed (scrubbed of URLs and credentials). */
  error?: string;
  /** The agent's validated output, pretty-printed and capped. */
  output?: OutputPreview;
  /** System 1 steps only: the band of the judgement used, and whether Claude answered instead of Jev. */
  band?: string;
  byClaude?: boolean;
  /** System 1 steps: the request's subject (a column id for column readings). */
  subject?: string;
  /** System 1 fallback rows: why Claude answered instead of Jev. */
  trigger?: string;
}

export interface EvalSummary {
  suite: string;
  passed: boolean;
  summary: string;
}

export interface ResultData {
  source:
    { kind: "run"; runId: string; uploadId: string } | { kind: "sample"; sampleId: string; title: string };
  status: "queued" | "running" | "done" | "failed" | "expired";
  audit: AuditResult | null;
  error?: string;
  steps: StepRow[];
  costUsd: number;
  /** When the run was created (live runs only): the live view's clock starts here. */
  startedAt?: string;
  elapsedMs: number;
  cubes: { id: string | null; table: string }[];
  packQuestions: string[];
  budget: { spent: number; stopAt: number } | null;
  evals: EvalSummary[];
}

/** Dollars: 4 places under $1, 2 above; a cost too small for 4 places reads "< $0.0001", never "$0.0000". */
export const usd = (n: number) => {
  if (n > 0 && n < 0.0001) return "< $0.0001";
  return n < 1 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`;
};
export const seconds = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
