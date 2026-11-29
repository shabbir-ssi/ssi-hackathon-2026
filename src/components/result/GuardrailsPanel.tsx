import { Badge } from "@/components/ui/Badge";
import { Table } from "@/components/ui/Table";
import type { AuditResult } from "@/server/workflows/audit";
import { injectionScreen } from "./system1-view";

/** Which guardrails applied to this run and what each one did. */
interface Guard extends Record<string, unknown> {
  name: string;
  status: "passed" | "triggered" | "applied";
  detail: string;
}

/** Guardrails on the data itself: file safety, masking, special categories, cell injection. */
function dataGuards(audit: AuditResult): Guard[] {
  const injection = audit.findings.filter((f) => f.tool === "injection_scan" && f.status === "proven");
  const withheld = (audit.card.match(/(\d+) special-category column/) ?? [])[1];
  return [
    {
      name: "File safety",
      status: "passed",
      detail:
        "CSV-only check (by name and contents), size, row and column limits checked in the browser and again on the server.",
    },
    {
      name: "Personal data masking",
      status: audit.card.includes("masked") ? "applied" : "passed",
      detail:
        "Names, emails, phones, card numbers (Luhn) and IBANs are masked before any model sees a sample.",
    },
    {
      name: "Special-category data (GDPR Art. 9)",
      status: withheld ? "applied" : "passed",
      detail: withheld
        ? `${withheld} column(s) withheld from every model input.`
        : "No special-category columns found.",
    },
    {
      name: "Instruction-like text in cells",
      status: injection.length ? "triggered" : "passed",
      detail: injection.length ? "Reported as a Security finding; no agent followed it." : "None found.",
    },
  ];
}

/** System 1's injection screen on each column brief (§5.10.2): samples withheld from 0.30. */
function screenGuard(audit: AuditResult): Guard[] {
  const { screened, withheld } = injectionScreen(audit.system1 ?? []);
  if (screened === 0) return [];
  return [
    {
      name: "Instruction-like text in headers and samples (System 1)",
      status: withheld.length ? "applied" : "passed",
      detail: withheld.length
        ? `Jev flagged ${withheld.join(", ")}: samples withheld from every later prompt; code still audits the rows.`
        : `Jev screened ${screened} column(s); none read as an instruction.`,
    },
  ];
}

/** Guardrails on the work: verification, grounding, small groups, spending. */
function processGuards(audit: AuditResult): Guard[] {
  const samples = audit.cubes?.built.flatMap((c) => c.sample) ?? audit.cube.sample;
  const suppressed = samples.filter((c) => c.suppressed).length;
  const rejected = audit.findings.filter((f) => f.status === "rejected").length;
  const { report } = audit;
  return [
    {
      name: "Every finding re-run by code",
      status: "applied",
      detail: `${rejected} proposal(s) rejected by the verifier or the skeptic.`,
    },
    {
      name: "Grounding of the report",
      status: report.ok ? "passed" : "triggered",
      detail: report.ok
        ? `${report.traced} of ${report.numbers} numbers traced to computed values.`
        : `Withheld: untraced ${report.untraced.join(", ")}.`,
    },
    {
      name: "Small groups hidden (k = 5)",
      status: suppressed ? "applied" : "passed",
      detail: suppressed
        ? `${suppressed} cell(s) hidden in the cube samples.`
        : "No group under 5 people shown.",
    },
    {
      name: "Spending cap",
      status: "applied",
      detail: "Each audit is capped at $1.00 and stops before a call that could exceed it.",
    },
  ];
}

const guards = (audit: AuditResult) => [...dataGuards(audit), ...screenGuard(audit), ...processGuards(audit)];

const TONE = { passed: "code", applied: "model", triggered: "warn" } as const;

export function GuardrailsPanel({ audit }: { audit: AuditResult }) {
  return (
    <Table
      caption="Guardrails"
      columns={[
        { key: "name", label: "Guardrail" },
        {
          key: "status",
          label: "Status",
          render: (g: Guard) => <Badge tone={TONE[g.status]}>{g.status}</Badge>,
        },
        { key: "detail", label: "What happened" },
      ]}
      rows={guards(audit)}
    />
  );
}
