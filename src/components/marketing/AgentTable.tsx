import { Badge } from "@/components/ui/Badge";
import { Table, type Column } from "@/components/ui/Table";
import { NODES, type GraphNode } from "@/server/workflows/graph";
import { AGENT_NOTES } from "./content";

type Row = { stage: string; agent: string; model: string; does: string; checkedBy: string };

const STAGE: Record<GraphNode["flow"], string> = { audit: "Audit", ask: "Ask" };

const COLUMNS: Column<Row>[] = [
  { key: "stage", label: "Stage" },
  { key: "agent", label: "Agent" },
  { key: "model", label: "Model", render: (r) => <Badge tone="model">{r.model}</Badge> },
  { key: "does", label: "What it does" },
  { key: "checkedBy", label: "Checked by code" },
];

/** Every AI agent in the workflow graph, with the code check that stands behind it. */
export function AgentTable() {
  const rows = NODES.filter((n) => n.kind === "agent").map((n) => ({
    stage: STAGE[n.flow],
    agent: n.label,
    model: n.model ?? "fast",
    does: AGENT_NOTES[n.id]?.does ?? "—",
    checkedBy: AGENT_NOTES[n.id]?.checkedBy ?? "—",
  }));
  return <Table columns={COLUMNS} rows={rows} caption="Agents by stage" wrap />;
}
