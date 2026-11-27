import { Table, type Column } from "@/components/ui/Table";
import { PACKS, type Pack } from "@/packs";

type Row = { domain: string; rowType: string; checks: string; metrics: string };

const COLUMNS: Column<Row>[] = [
  { key: "domain", label: "Domain" },
  { key: "rowType", label: "Row type" },
  { key: "checks", label: "Standard checks" },
  { key: "metrics", label: "Fixed-formula metrics" },
];

const toRow = (p: Pack): Row => ({
  domain: p.label,
  rowType: p.rowType,
  checks: p.checks.map((c) => c.title).join(" · ") || "Integrity and statistics checks only",
  metrics: p.metrics.map((m) => m.label).join(" · ") || "—",
});

/** The domain packs, generated from src/packs so the page lists exactly what runs. */
export function PackTable() {
  return <Table columns={COLUMNS} rows={[...PACKS.values()].map(toRow)} caption="Domain packs" wrap />;
}
