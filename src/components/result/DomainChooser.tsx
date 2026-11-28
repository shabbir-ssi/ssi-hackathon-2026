"use client";

import { Bot, TriangleAlert } from "lucide-react";
import { motion } from "motion/react";
import { Button } from "@/components/ui/Button";
import { Toast } from "@/components/ui/Toast";
import type { DomainOption, DomainQuestion } from "@/server/workflows/domain";
import { usd } from "./types";
import { useDomainChoice, type DomainChoice } from "./use-domain-choice";

/**
 * "Which kind of data is this?" (§9 #38): shown in the live view when the run stopped after the domain
 * classifier, before anything else was spent. The AI's best guess comes first with its reasons and any missing
 * columns; the other domains follow as cards ranked by column match (packSignal), the ones whose required
 * columns are missing disabled with what they need; Generic checks are always available. Picking one starts a
 * new run of the same upload with that domain.
 */
interface Props {
  question: DomainQuestion;
  uploadId: string;
  reduce: boolean;
}

const CONFIDENCE_FLOOR = 0.6;
const percent = (v: number) => Math.round(v * 100);

/** A thin bar for a 0–1 value, with an optional tick (the confidence the AI needs to go ahead alone). */
function Meter({ value, tick, tone }: { value: number; tick?: number; tone: string }) {
  return (
    <span aria-hidden className="relative block h-1 w-full rounded-full bg-line">
      <span
        className={`absolute inset-y-0 left-0 rounded-full ${tone}`}
        style={{ width: `${Math.max(2, percent(value))}%` }}
      />
      {tick === undefined ? null : (
        <span className="absolute -inset-y-1 w-px bg-fg/60" style={{ left: `${percent(tick)}%` }} />
      )}
    </span>
  );
}

function confidenceNote(q: DomainQuestion): string {
  if (q.suggested === "generic") return "so you choose before anything else runs";
  if (q.confidence < CONFIDENCE_FLOOR)
    return `below the ${percent(CONFIDENCE_FLOOR)}% it needs to go ahead alone`;
  return "but the file is missing columns it needs";
}

function Guess({ q, picked, choice }: { q: DomainQuestion; picked?: DomainOption; choice: DomainChoice }) {
  const generic = q.suggested === "generic";
  const runnable = picked?.runnable ?? generic;
  return (
    <div className="rounded-lg border border-line bg-surface p-4 shadow-lift">
      <p className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-model uppercase">
        <Bot aria-hidden className="size-3.5" /> The AI&apos;s best guess
      </p>
      <p className="mt-1.5 font-heading text-lg leading-snug text-fg">
        {generic ? "No specific kind fits well" : `We think this is ${q.suggestedLabel}`}
        <span className="text-muted"> — {percent(q.confidence)}% sure</span>
      </p>
      <div className="mt-2 max-w-sm space-y-1">
        <Meter value={q.confidence} tick={CONFIDENCE_FLOOR} tone="bg-model" />
        <p className="text-[11.5px] text-muted">
          {confidenceNote(q)}
          {picked && !generic ? ` · ${percent(picked.signal)}% column match` : ""}
        </p>
      </div>
      {q.reasons.length > 0 ? (
        <ul className="mt-3 space-y-1 text-sm text-fg">
          {q.reasons.map((r) => (
            <li key={r} className="flex gap-2">
              <span aria-hidden className="text-muted">
                –
              </span>
              <span className="min-w-0">{r}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {q.missing.length > 0 ? (
        <p className="mt-3 flex items-start gap-1.5 rounded-md bg-warn-soft px-2.5 py-1.5 text-[12.5px] text-fg">
          <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warn" />
          <span>
            <span className="font-medium">Missing columns:</span> {q.missing.join(", ")}
            <span className="text-muted">
              {" "}
              — its checks can&apos;t run without them. Pick another kind or run the generic checks.
            </span>
          </span>
        </p>
      ) : null}
      {runnable ? (
        <Button
          className="mt-4 w-full sm:w-auto"
          disabled={choice.pending !== null}
          onClick={() => void choice.choose(q.suggested)}
        >
          {choice.pending === q.suggested ? "Starting…" : `Run ${q.suggestedLabel} checks`}
        </Button>
      ) : null}
    </div>
  );
}

function OptionCard({ option, choice }: { option: DomainOption; choice: DomainChoice }) {
  const starting = choice.pending === option.id;
  return (
    <li>
      <button
        type="button"
        disabled={!option.runnable || choice.pending !== null}
        onClick={() => void choice.choose(option.id)}
        className="flex h-full w-full flex-col gap-1.5 rounded-md border border-line bg-surface px-3 py-2.5 text-left transition-[background-color,border-color,transform] duration-150 ease-out enabled:hover:border-line-strong enabled:hover:bg-sunken enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:border-dashed disabled:bg-transparent motion-reduce:active:scale-100"
      >
        <span className="flex w-full items-baseline justify-between gap-2">
          <span className={`text-sm font-medium ${option.runnable ? "text-fg" : "text-muted"}`}>
            {starting ? "Starting…" : option.label}
          </span>
          <span className="tabular shrink-0 font-mono text-[11px] text-muted">
            {percent(option.signal)}% match
          </span>
        </span>
        <Meter value={option.signal} tone={option.runnable ? "bg-accent" : "bg-muted"} />
        {option.runnable ? null : (
          <span className="text-[11.5px] leading-snug text-muted">needs: {option.missing.join(", ")}</span>
        )}
      </button>
    </li>
  );
}

function GenericRow({ primary, choice }: { primary: boolean; choice: DomainChoice }) {
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-[12.5px] text-muted">
        Not sure? Generic checks fit any table: completeness, duplicates, error values, totals.
      </p>
      <Button
        variant={primary ? "primary" : "secondary"}
        className="shrink-0"
        disabled={choice.pending !== null}
        onClick={() => void choice.choose("generic")}
      >
        {choice.pending === "generic" ? "Starting…" : "Run generic checks"}
      </Button>
    </div>
  );
}

export function DomainChooser({ question: q, uploadId, reduce }: Props) {
  const choice = useDomainChoice(uploadId);
  const picked = q.options.find((o) => o.id === q.suggested);
  const others = q.options.filter((o) => o.id !== q.suggested && o.id !== "generic");
  const guessRunnable = q.suggested === "generic" || picked?.runnable === true;
  return (
    <motion.section
      aria-labelledby="domain-choice-title"
      className="space-y-4 rounded-md bg-sunken p-4 sm:p-5"
      initial={reduce ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
    >
      <header>
        <p className="text-[11px] font-medium tracking-wide text-muted uppercase">Paused · your choice</p>
        <h3 id="domain-choice-title" className="mt-1 font-heading text-xl leading-snug text-fg">
          Which kind of data is this?
        </h3>
        <p className="mt-1 text-sm text-muted">
          Nothing else has been spent yet —{" "}
          <span className="tabular font-mono text-fg">{usd(q.spentUsd)}</span> so far. Pick one and the audit
          carries on with its checks and metrics.
        </p>
      </header>
      <Guess q={q} picked={picked} choice={choice} />
      {others.length > 0 ? (
        <div>
          <h4 className="text-xs font-medium text-fg">
            Or pick another kind <span className="font-normal text-muted">· by column match</span>
          </h4>
          <ul className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {others.map((o) => (
              <OptionCard key={o.id} option={o} choice={choice} />
            ))}
          </ul>
        </div>
      ) : null}
      {q.suggested === "generic" ? null : <GenericRow primary={!guessRunnable} choice={choice} />}
      <Toast message={choice.error} tone="bad" />
    </motion.section>
  );
}
