import { BarChart } from "@/components/charts/BarChart";
import { LineChart } from "@/components/charts/LineChart";
import { Badge, type Tone } from "@/components/ui/Badge";
import { Table } from "@/components/ui/Table";
import type { Cell } from "@/engine/dataset/types";
import type { AnswerResponse } from "@/server/workflows/ask-context";
import { Tip } from "@/components/result/Tip";
import { rowsNote, verdictLabel } from "./verdict";

/** One answer: verdict, the written answer, the rows and a chart, the SQL behind it, and what it cost. */
const TONE: Record<AnswerResponse["verdict"], Tone> = {
  answered: "code",
  outside_file: "neutral",
  not_answered: "bad",
};

/** Charts stay readable up to this many rows; longer results show as the table only. */
const CHART_ROWS = 50;
const PERIOD = /^\d{4}-\d{2}(-\d{2})?$/;

function Chart({ answer }: { answer: AnswerResponse }) {
  const rows = answer.result?.rows ?? [];
  const cols = answer.result?.columns ?? [];
  const labelCol = cols.find((c) => typeof rows[0]?.[c] === "string");
  const valueCol = cols.find((c) => typeof rows[0]?.[c] === "number");
  if (!labelCol || !valueCol || rows.length < 2 || rows.length > CHART_ROWS) return null;
  const points = rows.map((r) => ({ label: String(r[labelCol]), value: Number(r[valueCol] ?? 0) }));
  if (points.every((p) => PERIOD.test(p.label)))
    return (
      <LineChart
        label={`${valueCol} by ${labelCol}`}
        data={points.map((p) => ({ x: p.label, y: p.value }))}
      />
    );
  return <BarChart label={`${valueCol} by ${labelCol}`} data={points} />;
}

function ResultRows({ answer }: { answer: AnswerResponse }) {
  const rows = (answer.result?.rows ?? []) as Record<string, Cell>[];
  if (rows.length === 0) return null;
  const columns = (answer.result?.columns ?? []).map((c) => ({
    key: c,
    label: c,
    numeric: typeof rows[0]?.[c] === "number",
  }));
  const note = rowsNote(answer);
  return (
    <>
      <Table caption="Answer rows" columns={columns} rows={rows} />
      {note ? <p className="text-xs text-muted">{note}</p> : null}
    </>
  );
}

function HowWorkedOut({ answer }: { answer: AnswerResponse }) {
  if (!answer.sql) return null;
  return (
    <details className="rounded-md bg-sunken p-3 text-xs">
      <summary className="cursor-pointer font-medium text-muted">
        How it was worked out <Tip id="askSql" />
      </summary>
      <p className="mt-2 text-muted">
        The AI wrote this query; code ran it on every row of your file
        {answer.attempts === 2 ? ", after one fix of a query that failed" : ""}.
      </p>
      <code className="mt-2 block font-mono break-words whitespace-pre-wrap">{answer.sql}</code>
    </details>
  );
}

function Working({ answer }: { answer: AnswerResponse }) {
  return (
    <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
      <Tip id="askWorking" />
      {answer.totalRows !== undefined ? (
        <span>Result rows: {answer.totalRows.toLocaleString("en-US")}</span>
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
        <Badge tone={TONE[answer.verdict]}>{verdictLabel(answer)}</Badge>
        <Tip id="askVerdict" />
        {answer.cached ? <Badge>from cache · no AI calls</Badge> : null}
        <span className="text-sm text-muted">{answer.question}</span>
        <Tip id="answerCard" />
      </div>
      {answer.text ? <p>{answer.text}</p> : null}
      <ResultRows answer={answer} />
      <Chart answer={answer} />
      <HowWorkedOut answer={answer} />
      <Working answer={answer} />
    </article>
  );
}
