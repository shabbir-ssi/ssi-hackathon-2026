import type { Metadata } from "next";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { Table } from "@/components/ui/Table";
import { loadEvalSuites, type EvalCase } from "@/server/cache/evals";

/** Why trust this: the eval suites that gate every deploy, with every case and its result. */
export const metadata: Metadata = { title: "Why trust this" };

const ABOUT: Record<string, string> = {
  math: "The statistics engine against NIST's certified reference results.",
  detectors:
    "Every spreadsheet and integrity detector on 40 seeded files with planted defects and their clean twins.",
  domains:
    "Every domain pack on a labelled file: each check fires on its planted defect, each metric matches an independent answer.",
  qa: "Golden questions where both keys must agree with an answer computed independently.",
  determinism: "The same file audited five times gives identical results.",
  ai: "Live agent evals: domain detection, refusals, injection and report quality.",
};

export default async function Trust() {
  const suites = await loadEvalSuites();
  return (
    <div className="space-y-6">
      <div className="max-w-2xl space-y-2">
        <h1 className="font-heading text-3xl font-bold">Why trust this</h1>
        <p className="text-muted">
          These suites run on every build. A failing suite stops the deploy, so what you use has passed all of
          them.
        </p>
      </div>
      {suites.length === 0 ? (
        <p className="text-sm text-muted">Eval results appear after the build runs them.</p>
      ) : null}
      {suites.map((s) => (
        <Card
          key={s.suite}
          title={s.suite}
          aside={<Badge tone={s.passed ? "code" : "bad"}>{s.passed ? "pass" : "fail"}</Badge>}
        >
          <p className="text-sm text-muted">{ABOUT[s.suite] ?? ""}</p>
          <p className="mt-1 text-sm">{s.summary}</p>
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-accent">All {s.cases.length} cases</summary>
            <div className="mt-2">
              <Table<EvalCase & Record<string, unknown>>
                caption={`${s.suite} cases`}
                columns={[
                  { key: "name", label: "Case" },
                  {
                    key: "passed",
                    label: "Result",
                    render: (c) => (
                      <Badge tone={c.passed ? "code" : "bad"}>{c.passed ? "pass" : "fail"}</Badge>
                    ),
                  },
                  { key: "detail", label: "Detail" },
                ]}
                rows={s.cases.map((c) => ({ ...c }))}
              />
            </div>
          </details>
          <p className="mt-2 text-xs text-muted">Ran {new Date(s.ranAt).toUTCString()}</p>
        </Card>
      ))}
    </div>
  );
}
