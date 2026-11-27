import { Badge, type Tone } from "@/components/ui/Badge";
import { Table, type Column } from "@/components/ui/Table";
import { COMPARISON, type Support } from "./content";

const TONE: Record<Support, Tone> = { yes: "code", partly: "warn", no: "neutral" };

type Row = (typeof COMPARISON)[number];

const cell = ([support, text]: [Support, string]) => <Badge tone={TONE[support]}>{text}</Badge>;

const COLUMNS: Column<Row>[] = [
  { key: "capability", label: "Capability" },
  { key: "twoKey", label: "Two-Key", render: (r) => <Badge tone="code">{r.twoKey}</Badge> },
  { key: "assistant", label: "General AI assistant", render: (r) => cell(r.assistant) },
  { key: "copilot", label: "Spreadsheet copilot", render: (r) => cell(r.copilot) },
];

/** How the app compares with general assistants and spreadsheet copilots. */
export function Comparison() {
  return <Table columns={COLUMNS} rows={COMPARISON} caption="Comparison with general AI tools" />;
}
