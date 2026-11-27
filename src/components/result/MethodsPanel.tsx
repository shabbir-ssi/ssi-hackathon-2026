import { display } from "@/engine/grounding/grounding";
import { TOOLS } from "@/engine/tools/registry";
import type { ToolName } from "@/engine/tools/types";
import { Card } from "@/components/ui/Card";
import { Table } from "@/components/ui/Table";
import type { AuditResult } from "@/server/workflows/audit";

/** Formulas & methods: the pack's fixed metric formulas with values, and every check with its rule. */
const valueText = (v: AuditResult["metrics"][number]["value"]) =>
  v === null
    ? "—"
    : typeof v === "number"
      ? display(v)
      : Object.entries(v)
          .slice(0, 4)
          .map(([k, n]) => `${k}: ${display(n)}`)
          .join(" · ");

export function MethodsPanel({ audit }: { audit: AuditResult }) {
  const tools = [...new Set(audit.plan.calls.map((c) => c.tool))] as ToolName[];
  return (
    <div className="space-y-4">
      <Card title={`${audit.domain.label} metrics`}>
        <Table
          caption="Pack metrics"
          columns={[
            { key: "label", label: "Metric" },
            { key: "formula", label: "Formula" },
            { key: "value", label: "Value", numeric: true },
          ]}
          rows={audit.metrics.map((m) => ({ label: m.label, formula: m.formula, value: valueText(m.value) }))}
          empty="This pack has no metrics for this file."
        />
      </Card>
      <Card title="Checks that ran">
        <Table
          caption="Checks"
          columns={[
            { key: "title", label: "Check" },
            { key: "tool", label: "Tool" },
            { key: "hits", label: "Hits", numeric: true },
            { key: "kind", label: "Chosen by" },
          ]}
          rows={audit.plan.calls.map((c) => ({
            title: c.title,
            tool: c.tool,
            hits: c.hits,
            kind: c.mandatory ? "always" : "orchestrator",
          }))}
        />
      </Card>
      <Card title="Rules and thresholds">
        <ul className="space-y-1.5 text-sm">
          {tools.map((t) => (
            <li key={t}>
              <span className="font-mono text-xs">{t}</span> — {TOOLS.get(t)?.rule}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
