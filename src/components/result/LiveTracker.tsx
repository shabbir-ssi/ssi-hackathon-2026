"use client";

import { Check, RotateCcw, TriangleAlert, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useRef } from "react";
import { FlowLegend } from "./FlowLegend";
import { stageModel } from "./live-feed";
import { STAGES, type LiveState, type Stage, type StageStatus } from "./live-state";
import { KIND_FILL, KIND_SHAPE } from "./kind-look";
import { Tip } from "./Tip";

/**
 * The audit pipeline as it runs: one marker per stage of graph.ts (agents ● model colour, code ■ accent),
 * hollow until reached, pulsing while running, filled with a tick when done. Connectors fill as the run
 * reaches each stage. On narrow screens the row scrolls in its own box and keeps the running stage in view.
 */
interface Props {
  state: LiveState;
  statuses: StageStatus[];
  /** The stage to keep in view: the running one, else where the run stopped. */
  focus: number;
  reduce: boolean;
}

const STATUS_WORD: Record<StageStatus, string> = {
  pending: "waiting",
  running: "running now",
  done: "done",
  retried: "done after a retry",
  failed: "failed",
  skipped: "not needed",
  bypassed: "skipped, the audit went on without it",
  waiting: "waiting for your choice",
};

function markerClass(stage: Stage, status: StageStatus) {
  const shape = KIND_SHAPE[stage.kind];
  const fill = `${KIND_FILL[stage.kind]} text-surface`;
  const look: Record<StageStatus, string> = {
    pending: "border border-line-strong bg-surface",
    skipped: "border border-dashed border-line-strong bg-surface",
    bypassed: "border-[1.5px] border-dashed border-warn bg-warn-soft",
    failed: "border-[1.5px] border-bad bg-bad-soft text-bad",
    running: `${fill} outline-2 outline-offset-2 outline-line-strong motion-safe:outline-0`,
    done: fill,
    retried: `${fill} outline-2 outline-offset-1 outline-warn`,
    waiting: "border-[1.5px] border-dotted border-muted bg-sunken",
  };
  return `${shape} ${look[status]}`;
}

function Pulse({ stage, reduce }: { stage: Stage; reduce: boolean }) {
  const tone = KIND_FILL[stage.kind];
  const shape = KIND_SHAPE[stage.kind];
  if (reduce) return null;
  return (
    <motion.span
      aria-hidden
      className={`absolute inset-0 ${shape} ${tone}`}
      initial={{ scale: 1, opacity: 0.45 }}
      animate={{ scale: 2.4, opacity: 0 }}
      transition={{ duration: 1.6, repeat: Infinity, ease: "easeOut" }}
    />
  );
}

function Connector({ reached, reduce }: { reached: boolean; reduce: boolean }) {
  return (
    <span aria-hidden className="absolute top-[13.5px] right-1/2 h-px w-full bg-line">
      <motion.span
        className="block h-full origin-left bg-muted"
        initial={false}
        animate={{ scaleX: reached ? 1 : 0 }}
        transition={{ duration: reduce ? 0 : 0.5, ease: [0.22, 1, 0.36, 1] }}
      />
    </span>
  );
}

function meta(stage: Stage, state: LiveState, status: StageStatus): string {
  if (status === "skipped") return "not needed";
  if (status === "bypassed") return "skipped";
  if (status === "failed") return "stopped";
  if (status === "waiting") return "waiting";
  if (stage.kind === "agent") return (stageModel(stage, state) ?? "").replace(/^Claude /, "");
  return state.facts[stage.id] ?? "code";
}

function StageIcon({ status }: { status: StageStatus }) {
  if (status === "bypassed") return <TriangleAlert aria-hidden className="size-2.5 shrink-0 text-warn" />;
  if (status === "retried") return <RotateCcw aria-hidden className="size-2.5 shrink-0 text-warn" />;
  if (status === "failed") return <TriangleAlert aria-hidden className="size-2.5 shrink-0 text-bad" />;
  return null;
}

function Marker({ stage, status, reduce }: { stage: Stage; status: StageStatus; reduce: boolean }) {
  const done = status === "done" || status === "retried";
  return (
    <span className="relative z-10 mt-1.5 grid size-4 place-items-center ring-4 ring-surface">
      {status === "running" ? <Pulse stage={stage} reduce={reduce} /> : null}
      <span className={`relative grid size-4 place-items-center ${markerClass(stage, status)}`}>
        {done ? <Check aria-hidden strokeWidth={3.5} className="size-2.5" /> : null}
        {status === "failed" ? <X aria-hidden strokeWidth={3.5} className="size-2.5" /> : null}
      </span>
    </span>
  );
}

function StageItem({ stage, index, ...p }: { stage: Stage; index: number } & Omit<Props, "focus">) {
  const status = p.statuses[index] ?? "pending";
  const running = status === "running";
  const ahead = status === "pending" || status === "waiting";
  const ink = ahead || status === "skipped" ? "text-muted" : "text-fg";
  return (
    <li
      data-stage={stage.id}
      className="relative flex min-w-[5rem] flex-1 basis-0 flex-col items-center gap-1 px-0.5"
    >
      {index > 0 ? <Connector reached={!ahead} reduce={p.reduce} /> : null}
      <Marker stage={stage} status={status} reduce={p.reduce} />
      <span
        className={`line-clamp-2 text-center text-[11px] leading-tight ${running ? "font-semibold" : "font-medium"} ${ink}`}
      >
        {stage.label}
      </span>
      <span className="tabular flex max-w-full items-center gap-0.5 text-[10.5px] leading-tight text-muted">
        <StageIcon status={status} />
        <span className="truncate">{meta(stage, p.state, status)}</span>
      </span>
      <span className="sr-only">
        , {stage.kind === "agent" ? "AI agent" : "tested code"}, {STATUS_WORD[status]}
      </span>
    </li>
  );
}

/** Keeps the running stage centred in the scroll box, without moving the page. */
function useFollow(focus: number, reduce: boolean) {
  const box = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = box.current;
    const item = el?.children[focus] as HTMLElement | undefined;
    if (!el || !item || el.scrollWidth <= el.clientWidth) return;
    const left = item.offsetLeft - el.clientWidth / 2 + item.clientWidth / 2;
    el.scrollTo({ left, behavior: reduce ? "auto" : "smooth" });
  }, [focus, reduce]);
  return box;
}

export function LiveTracker({ state, statuses, focus, reduce }: Props) {
  const box = useFollow(focus, reduce);
  const done = statuses.filter((s) => s !== "pending" && s !== "running" && s !== "waiting").length;
  return (
    <section aria-label="Audit pipeline" className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span className="flex items-center gap-1">
          <h3 className="text-xs font-medium text-fg">Pipeline</h3>
          <Tip id="liveTracker" />
        </span>
        <div className="flex items-center gap-3">
          <FlowLegend />
          <span className="tabular text-[11px] text-muted">
            {done} of {STAGES.length} stages
          </span>
        </div>
      </div>
      <ol
        ref={box}
        className="-mx-4 mt-1 flex overflow-x-auto px-4 pt-1.5 pb-1 [mask-image:linear-gradient(to_right,transparent,black_1rem,black_calc(100%-1rem),transparent)] sm:-mx-5 sm:px-5"
      >
        {STAGES.map((stage, i) => (
          <StageItem
            key={stage.id}
            stage={stage}
            index={i}
            state={state}
            statuses={statuses}
            reduce={reduce}
          />
        ))}
      </ol>
    </section>
  );
}
