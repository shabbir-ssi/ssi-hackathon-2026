"use client";

import { RotateCcw, TriangleAlert } from "lucide-react";
import { motion } from "motion/react";
import type { FlowNode } from "./flow-data";
import { KIND_FILL, KIND_SHAPE } from "./kind-look";

/** One node of the audit flow: shape and colour say who did the work (agent ● model, code ■ accent). */
export const STEP_SECONDS = 0.09;

interface StepProps {
  node: FlowNode;
  index: number;
  reduce: boolean;
  describedBy: string | undefined;
  onOpen: (index: number, el: HTMLElement) => void;
  onClose: () => void;
}

function markerClass(node: FlowNode) {
  const shape = KIND_SHAPE[node.kind];
  if (node.state === "skipped") return `${shape} border border-line bg-surface`;
  const fill = KIND_FILL[node.kind];
  const flag = {
    ok: "",
    retried: "outline-2 outline-offset-1 outline-warn",
    failed: "outline-2 outline-offset-1 outline-bad",
  };
  return `${shape} ${fill} ${flag[node.state]}`;
}

function Connector({ index, reduce }: { index: number; reduce: boolean }) {
  return (
    <span aria-hidden className="absolute top-[11px] right-1/2 h-px w-full bg-line">
      <motion.span
        className="block h-full origin-left bg-muted"
        initial={reduce ? false : { scaleX: 0 }}
        animate={{ scaleX: 1 }}
        transition={{ delay: (index - 1) * STEP_SECONDS + 0.15, duration: STEP_SECONDS, ease: "linear" }}
      />
    </span>
  );
}

function StateIcon({ state }: { state: FlowNode["state"] }) {
  if (state === "retried") return <RotateCcw aria-hidden className="size-2.5 shrink-0 text-warn" />;
  if (state === "failed") return <TriangleAlert aria-hidden className="size-2.5 shrink-0 text-bad" />;
  return null;
}

export function AuditFlowStep({ node, index, reduce, describedBy, onOpen, onClose }: StepProps) {
  const muted = node.state === "skipped";
  return (
    <li className="relative flex min-w-[4.75rem] flex-1 basis-0 justify-center">
      {index > 0 ? <Connector index={index} reduce={reduce} /> : null}
      <button
        type="button"
        aria-describedby={describedBy}
        onFocus={(e) => onOpen(index, e.currentTarget)}
        onBlur={onClose}
        onClick={(e) => onOpen(index, e.currentTarget)}
        onPointerEnter={(e) => e.pointerType === "mouse" && onOpen(index, e.currentTarget)}
        onPointerLeave={(e) => e.pointerType === "mouse" && onClose()}
        className="relative z-10 flex w-full flex-col items-center gap-1 rounded px-0.5 pt-1 pb-0.5 text-center hover:bg-sunken"
      >
        <motion.span
          aria-hidden
          className={`block size-3.5 ring-2 ring-surface ${markerClass(node)}`}
          initial={reduce ? false : { scale: 0.4, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: index * STEP_SECONDS + 0.15, duration: 0.2, ease: "easeOut" }}
        />
        <span
          className={`line-clamp-2 text-[11px] leading-tight font-medium ${muted ? "text-muted" : "text-fg"}`}
        >
          {node.label}
        </span>
        <span className="tabular flex max-w-full items-center gap-0.5 text-[10.5px] leading-tight text-muted">
          <StateIcon state={node.state} />
          <span className="truncate">{node.fact}</span>
        </span>
        <span className="sr-only">
          , {node.kind === "agent" ? "AI agent" : node.kind === "system1" ? "System 1 (Jev)" : "tested code"}
          {node.state === "ok" ? "" : `, ${node.state}`}
        </span>
      </button>
    </li>
  );
}
