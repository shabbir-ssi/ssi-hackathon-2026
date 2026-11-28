import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { Table } from "@/components/ui/Table";
import { Tip } from "./Tip";
import type { EvalSummary } from "./types";

/** The eval suites that gate every build, and the severity rubric findings are held to. */
const RUBRIC = [
  { severity: "Critical", rule: "Proven; moves a key metric by 1% or more, or makes the data unusable" },
  {
    severity: "High",
    rule: "Proven; affects 5% or more of rows or a key column, or a regulatory screening flag",
  },
  { severity: "Medium", rule: "Proven; limited reach" },
  { severity: "Low", rule: "Practice issue" },
  { severity: "Observation", rule: "Statistical pattern; never stated as a cause" },
  { severity: "Security", rule: "Possible attack content" },
];

export function EvalsPanel({ evals }: { evals: EvalSummary[] }) {
  return (
    <div className="space-y-4">
      <Card
        title="Evals that gate every deploy"
        tip={<Tip id="evalsGate" />}
        aside={
          <Link className="text-sm text-accent hover:underline" href="/trust">
            Details
          </Link>
        }
      >
        {evals.length === 0 ? (
          <p className="text-sm text-muted">Eval results appear after the build runs them.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {evals.map((e) => (
              <li key={e.suite} className="flex flex-wrap items-start gap-2">
                <Badge tone={e.passed ? "code" : "bad"}>{e.passed ? "pass" : "fail"}</Badge>
                <span className="font-medium">{e.suite}</span>
                <span className="text-muted">{e.summary}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Severity rubric" tip={<Tip id="severityRubric" />}>
        <Table
          caption="Severity rubric"
          columns={[
            { key: "severity", label: "Severity" },
            { key: "rule", label: "Rule" },
          ]}
          rows={RUBRIC}
        />
      </Card>
    </div>
  );
}
