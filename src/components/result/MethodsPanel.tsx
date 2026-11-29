import { display } from "@/engine/grounding/grounding";
import { TOOLS } from "@/engine/tools/registry";
import type { ToolName } from "@/engine/tools/types";
import { Card } from "@/components/ui/Card";
import { Table } from "@/components/ui/Table";
import type { AuditResult } from "@/server/workflows/audit";
import { Tip } from "./Tip";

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

/** Every planned call counted per tool. Results stored before `byTool` list each call below instead. */
function ToolTotals({ totals }: { totals: NonNullable<AuditResult["plan"]["byTool"]> }) {
  return (
    <Card title="Checks by tool" tip={<Tip id="checksByTool" />}>
      <Table
        caption="Checks by tool"
        columns={[
          { key: "tool", label: "Tool" },
          { key: "planned", label: "Planned", numeric: true },
          { key: "flagged", label: "Flagged", numeric: true },
          { key: "notRun", label: "Not run", numeric: true },
        ]}
        rows={totals.map((t) => ({ ...t }))}
      />
    </Card>
  );
}

export function MethodsPanel({ audit }: { audit: AuditResult }) {
  const { byTool, calls } = audit.plan;
  const tools = [...new Set([...(byTool ?? []), ...calls].map((c) => c.tool))] as ToolName[];
  return (
    <div className="space-y-4">
      <Card title={`${audit.domain.label} metrics`} tip={<Tip id="packMetrics" />}>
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
      {byTool ? <ToolTotals totals={byTool} /> : null}
      <Card
        title={byTool ? "Checks that flagged, did not apply, or belong to the pack" : "Checks that ran"}
        tip={<Tip id="checksList" />}
      >
        <Table
          caption="Checks"
          columns={[
            { key: "title", label: "Check" },
            { key: "tool", label: "Tool" },
            { key: "hits", label: "Hits", numeric: true },
          ]}
          rows={calls.map((c) => ({
            title: c.title,
            tool: c.tool,
            hits: c.hits,
          }))}
        />
      </Card>
      <Card title="Rules and thresholds" tip={<Tip id="rules" />}>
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
