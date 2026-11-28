import { CornerDownRight } from "lucide-react";
import type { OutputPreview } from "@/server/stream/output-preview";
import type { DetailError, DetailTone, FeedDetail } from "./feed-detail";

/**
 * The opened part of an activity row or an Agents-tab call: the error first (what went wrong, why the model
 * stopped, how the reply began, what happens next) or the agent's reply, then the usage facts and any lists.
 */
const RULE: Record<DetailTone, string> = {
  model: "border-l-model",
  good: "border-l-accent",
  warn: "border-l-warn",
  bad: "border-l-bad",
  neutral: "border-l-line-strong",
};

const ERROR_LOOK = {
  warn: { box: "bg-warn-soft", ink: "text-warn", label: "Attempt failed" },
  bad: { box: "bg-bad-soft", ink: "text-bad", label: "Error" },
} as const;

const kb = (bytes: number) => (bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`);
const Label = ({ children }: { children: string }) => (
  <p className="text-[10.5px] font-medium tracking-wide text-muted uppercase">{children}</p>
);

function ErrorBlock({ error, next, tone }: { error: DetailError; next?: string; tone: "warn" | "bad" }) {
  const look = ERROR_LOOK[tone];
  return (
    <div className={`space-y-1.5 rounded-md px-2.5 py-2 ${look.box}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <p className={`text-[10.5px] font-semibold tracking-wide uppercase ${look.ink}`}>{look.label}</p>
        {error.finish ? (
          <span className={`font-mono text-[10.5px] ${look.ink}`}>finish: {error.finish}</span>
        ) : null}
      </div>
      <p className="font-mono text-[11.5px] leading-relaxed break-words text-fg">{error.message}</p>
      {error.reply ? (
        <div>
          <Label>Reply started with</Label>
          <pre className="mt-0.5 max-h-24 overflow-auto rounded bg-surface/70 px-2 py-1 font-mono text-[11px] break-words whitespace-pre-wrap text-fg">
            {error.reply}
          </pre>
        </div>
      ) : null}
      {next ? (
        <p className={`flex items-center gap-1.5 text-[12px] font-medium ${look.ink}`}>
          <CornerDownRight aria-hidden className="size-3.5 shrink-0" />
          {next}
        </p>
      ) : null}
    </div>
  );
}

function Facts({ facts }: { facts: FeedDetail["facts"] }) {
  if (facts.length === 0) return null;
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px]">
      {facts.map(([label, value]) => (
        <div key={label} className="flex min-w-0 items-baseline gap-1.5">
          <dt className="text-muted">{label}</dt>
          <dd className="tabular font-mono break-all text-fg">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Lists({ lists }: { lists: NonNullable<FeedDetail["lists"]> }) {
  return lists.map((list) => (
    <div key={list.label}>
      <Label>{list.label}</Label>
      <ul className="mt-1 space-y-0.5 text-[12px] leading-snug text-fg">
        {list.items.map((item, i) => (
          <li key={i} className="flex gap-1.5">
            <span aria-hidden className="text-muted">
              –
            </span>
            <span className="min-w-0 break-words">{item}</span>
          </li>
        ))}
      </ul>
    </div>
  ));
}

function Response({ preview }: { preview: OutputPreview }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <Label>Response</Label>
        <span className="tabular text-[10.5px] text-muted">validated JSON · {kb(preview.bytes)}</span>
      </div>
      <pre
        tabIndex={0}
        aria-label="Agent response (JSON)"
        className="mt-1 max-h-60 overflow-auto rounded-md border border-line bg-surface px-2.5 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-fg [overflow-wrap:anywhere]"
      >
        {preview.text}
        {preview.truncated ? (
          <span className="mt-1 block text-muted">{`… truncated (${kb(preview.bytes)} in full)`}</span>
        ) : null}
      </pre>
    </div>
  );
}

export function DetailBody({ detail }: { detail: FeedDetail }) {
  const errorTone = detail.tone === "bad" ? "bad" : "warn";
  return (
    <div className={`space-y-2.5 border-l-2 py-1 pl-3 ${RULE[detail.tone]}`}>
      {detail.error ? <ErrorBlock error={detail.error} next={detail.next} tone={errorTone} /> : null}
      {detail.response ? <Response preview={detail.response} /> : null}
      <Facts facts={detail.facts} />
      {detail.lists?.length ? <Lists lists={detail.lists} /> : null}
    </div>
  );
}
