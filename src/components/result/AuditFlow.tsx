"use client";

import { useReducedMotion } from "motion/react";
import { useEffect, useId, useState } from "react";
import { AuditFlowPopover } from "./AuditFlowPopover";
import { AuditFlowStep } from "./AuditFlowStep";
import type { FlowNode } from "./flow-data";
import { seconds, usd } from "./types";

/**
 * How this audit ran, start to end, in one compact row (spec §5.3 graph joined to the run's steps).
 * Connectors draw in execution order on first view; hover, focus or tap a node for its details.
 */
interface Props {
  nodes: FlowNode[];
  summary: string;
  elapsedMs: number;
  costUsd: number;
  tokens: number;
}

function useActiveNode() {
  const [active, setActive] = useState<{ index: number; rect: DOMRect } | null>(null);
  const open = active !== null;
  useEffect(() => {
    if (!open) return;
    const close = () => setActive(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return {
    active,
    show: (index: number, el: HTMLElement) => setActive({ index, rect: el.getBoundingClientRect() }),
    hide: () => setActive(null),
  };
}

function Legend() {
  return (
    <span className="flex items-center gap-3 text-[11px] text-muted" aria-hidden>
      <span className="flex items-center gap-1">
        <span className="size-2 rounded-full bg-model" /> AI agent
      </span>
      <span className="flex items-center gap-1">
        <span className="size-2 rounded-[2px] bg-accent" /> Code
      </span>
    </span>
  );
}

function RunFacts({ elapsedMs, costUsd, tokens }: Omit<Props, "nodes" | "summary">) {
  return (
    <p className="tabular text-[11px] text-muted">
      Time end to end <span className="font-medium text-fg">{seconds(elapsedMs)}</span>
      <span aria-hidden> · </span>
      AI cost <span className="font-medium text-fg">{usd(costUsd)}</span>
      <span aria-hidden> · </span>
      {tokens.toLocaleString("en-US")} tokens
    </p>
  );
}

export function AuditFlow({ nodes, summary, ...facts }: Props) {
  const reduce = useReducedMotion() ?? false;
  const { active, show, hide } = useActiveNode();
  const tipId = useId();
  const current = active ? nodes[active.index] : undefined;
  return (
    <section
      aria-labelledby={`${tipId}-title`}
      className="min-w-0 rounded-md border border-line bg-surface px-3 py-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex items-center gap-3">
          <h3 id={`${tipId}-title`} className="text-xs font-medium text-fg">
            How this audit ran
          </h3>
          <Legend />
        </div>
        <RunFacts {...facts} />
      </div>
      <ol aria-label={summary} className="-mx-3 mt-1.5 flex overflow-x-auto px-3 lg:overflow-visible">
        {nodes.map((node, i) => (
          <AuditFlowStep
            key={node.id}
            node={node}
            index={i}
            reduce={reduce}
            describedBy={active?.index === i ? tipId : undefined}
            onOpen={show}
            onClose={hide}
          />
        ))}
      </ol>
      {current && active ? <AuditFlowPopover id={tipId} node={current} rect={active.rect} /> : null}
    </section>
  );
}
