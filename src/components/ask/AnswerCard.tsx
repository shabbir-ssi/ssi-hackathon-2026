import { BarChart } from "@/components/charts/BarChart";
import { LineChart } from "@/components/charts/LineChart";
import { Badge, type Tone } from "@/components/ui/Badge";
import { Table } from "@/components/ui/Table";
import type { Cell } from "@/engine/dataset/types";
import type { AnswerResponse } from "@/server/workflows/ask-context";
import { Tip } from "@/components/result/Tip";
import { routeLabel, verdictLabel } from "./verdict";

/** One answer with its proof: verdict, result, both keys side by side, and the working in the footer. */
const TONE: Record<AnswerResponse["verifiedBy"], Tone> = {
  two_keys: "code",
  one_path: "warn",
  refused: "bad",
  not_answerable: "neutral",
};

function Chart({ answer }: { answer: AnswerResponse }) {
  const rows = answer.result?.rows ?? [];
  const cols = answer.result?.columns ?? [];
  const labelCol = cols.find((c) => typeof rows[0]?.[c] === "string");
  const valueCol = cols.find((c) => typeof rows[0]?.[c] === "number");
  if (!labelCol || !valueCol || rows.length < 2) return null;
  const points = rows.map((r) => ({ label: String(r[labelCol]), value: Number(r[valueCol] ?? 0) }));
  if (answer.trend)
    return (
      <LineChart label={`${valueCol} by month`} data={points.map((p) => ({ x: p.label, y: p.value }))} />
    );
  return <BarChart label={`${valueCol} by ${labelCol}`} data={points} />;
}

function Keys({ answer }: { answer: AnswerResponse }) {
  if (!answer.keys) return null;
  const { plan, sql, agree, detail } = answer.keys;
  const planText = [
    plan.kind,
    plan.target,
    plan.groupBy.length ? `by ${plan.groupBy.join(", ")}` : "",
    ...plan.filters.map((f) => `${f.dimension} = ${f.values.join("/")}`),
  ];
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <div className="min-w-0 rounded-md bg-sunken p-3">
        <div className="mb-1 text-xs font-medium text-muted">Key 1 · metric plan on the cube</div>
        <code className="block font-mono text-xs break-words">{planText.filter(Boolean).join(" · ")}</code>
      </div>
      <div className="min-w-0 rounded-md bg-sunken p-3">
        <div className="mb-1 text-xs font-medium text-muted">Key 2 · SQL in a sandbox</div>
        <code className="block font-mono text-xs break-words">{sql ?? "—"}</code>
      </div>
      <p className="text-xs text-muted sm:col-span-2">
        <Tip id="bothKeys" /> {agree ? `The keys agree: ${detail}.` : `The keys differ: ${detail}.`}
      </p>
    </div>
  );
}

const PICKED: Record<string, string> = { plan: "the metric plan (key 1)", sql: "the SQL query (key 2)" };

/** Who decided a result that is not two agreeing keys: the Arbiter's choice, or the question guard's reply. */
const byArbiter = ({ keys }: AnswerResponse) =>
  Boolean(keys && !keys.agree && keys.sql && !keys.detail.startsWith("SQL key failed"));

function decisionText(answer: AnswerResponse): string | null {
  if (!answer.reason) return null;
  const arbiter = byArbiter(answer);
  if (arbiter && answer.path) return `Arbiter (Claude Sonnet) chose ${PICKED[answer.path]}: ${answer.reason}`;
  if (arbiter && answer.verifiedBy === "not_answerable")
    return `Arbiter (Claude Sonnet) asks you to choose: ${answer.reason}`;
  if (answer.route?.[0]?.resolvedBy === "question_guard") return `Question guard (Claude): ${answer.reason}`;
  return answer.verifiedBy === "one_path" ? null : `Why: ${answer.reason}`;
}

function Decision({ answer }: { answer: AnswerResponse }) {
  const text = decisionText(answer);
  return text ? (
    <p className="text-xs text-muted">
      <Tip id="answerDecision" /> {text}
    </p>
  ) : null;
}

function ResultRows({ result }: { result: AnswerResponse["result"] }) {
  const rows = (result?.rows ?? []) as Record<string, Cell>[];
  if (rows.length === 0) return null;
  const columns = (result?.columns ?? []).map((c) => ({
    key: c,
    label: c,
    numeric: typeof rows[0]?.[c] === "number",
  }));
  return (
    <>
      <Table caption="Answer rows" columns={columns} rows={rows} />
      {result?.suppressed ? (
        <p className="text-xs text-muted">{result.suppressed} group(s) under 5 people are hidden.</p>
      ) : null}
    </>
  );
}

function Details({ answer }: { answer: AnswerResponse }) {
  return (
    <>
      {answer.text ? <p>{answer.text}</p> : null}
      {answer.clarify ? (
        <p className="text-sm text-muted">Options: {answer.clarify.choices.join(" · ")}</p>
      ) : null}
      {answer.missing?.length ? (
        <p className="text-sm text-muted">Missing data: {answer.missing.join(", ")}</p>
      ) : null}
      <ResultRows result={answer.result} />
    </>
  );
}

function Working({ answer }: { answer: AnswerResponse }) {
  return (
    <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
      <Tip id="askWorking" />
      {answer.formula ? (
        <span>
          Formula: <span className="font-mono">{answer.formula}</span>
        </span>
      ) : null}
      {answer.rowsUsed !== undefined ? (
        <span>Rows used: {answer.rowsUsed.toLocaleString("en-US")}</span>
      ) : null}
      <span>AI calls: {answer.usage.calls}</span>
      <span>Cost: ${answer.usage.costUsd.toFixed(4)}</span>
      <span>Time: {(answer.usage.ms / 1000).toFixed(1)} s</span>
    </footer>
  );
}

export function AnswerCard({ answer }: { answer: AnswerResponse }) {
  return (
    <article className="space-y-3 rounded-lg border border-line p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={TONE[answer.verifiedBy]}>{verdictLabel(answer)}</Badge>
        <Tip id="askVerdict" />
        {answer.cached ? <Badge>from cache · no AI calls</Badge> : null}
        {routeLabel(answer) ? <Badge tone="warn">{routeLabel(answer)}</Badge> : null}
        {routeLabel(answer) ? <Tip id="routeChip" /> : null}
        <span className="text-sm text-muted">{answer.question}</span>
        <Tip id="answerCard" />
      </div>
      <Details answer={answer} />
      <Chart answer={answer} />
      <Keys answer={answer} />
      <Decision answer={answer} />
      <Working answer={answer} />
    </article>
  );
}
