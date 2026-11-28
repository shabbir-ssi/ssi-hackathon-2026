"use client";

import type { FlowNode } from "./flow-data";
import { seconds, usd } from "./types";
import { KIND_NAME } from "./kind-look";

/** The detail card for one flow node: model, time, tokens and cost for agents; the code fact for both. */
const WIDTH = 248;

const STATE_NOTE: Record<FlowNode["state"], string | null> = {
  ok: null,
  skipped: "Not called on this run.",
  retried: "Needed another attempt before it succeeded.",
  failed: "Did not succeed on this run.",
};

const NOTE_INK: Record<FlowNode["state"], string> = {
  ok: "text-warn",
  skipped: "text-muted",
  retried: "text-warn",
  failed: "text-bad",
};

function agentRows(node: FlowNode): [string, string][] {
  return [
    ["Model", node.models.join(", ") || "—"],
    ["Tier", `${node.tier ?? "—"}${node.escalated ? " (escalated)" : ""}`],
    ["Time", seconds(node.ms)],
    ["Tokens", node.tokens.toLocaleString("en-US")],
    ["Cost", usd(node.costUsd)],
    ["Calls", `${node.calls}${node.failures ? ` (${node.failures} failed)` : ""}`],
  ];
}

export function AuditFlowPopover({ id, node, rect }: { id: string; node: FlowNode; rect: DOMRect }) {
  const left = Math.min(Math.max(8, rect.left + rect.width / 2 - WIDTH / 2), window.innerWidth - WIDTH - 8);
  const rows: [string, string][] = [
    ...(node.kind === "agent"
      ? agentRows(node)
      : [
          [
            "Runs",
            node.kind === "system1"
              ? "Typed questions: Jev first, the typed judge when unsure"
              : "Tested code, no model call",
          ] as [string, string],
        ]),
    ["Result", node.detail],
  ];
  const note =
    node.escalated && node.state === "ok" ? "Escalated to the stronger model." : STATE_NOTE[node.state];
  return (
    <div
      role="tooltip"
      id={id}
      style={{ position: "fixed", top: rect.bottom + 6, left, width: WIDTH }}
      className="pointer-events-none z-50 rounded-md border border-line bg-surface p-3 text-xs shadow-lg"
    >
      <p className="font-medium text-fg">{node.fullLabel}</p>
      <p className="text-muted">{KIND_NAME[node.kind]}</p>
      <dl className="tabular mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="min-w-0 break-words text-fg">{value}</dd>
          </div>
        ))}
      </dl>
      {note ? <p className={`mt-2 ${NOTE_INK[node.state]}`}>{note}</p> : null}
    </div>
  );
}
