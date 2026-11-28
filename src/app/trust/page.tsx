import type { Metadata } from "next";
import { AiDesign } from "@/components/marketing/AiDesign";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { Table } from "@/components/ui/Table";
import { loadEvalSuites, type EvalCase } from "@/server/cache/evals";

/** Why trust this: how the AI works and is checked, then the eval suites that gate every deploy, case by case. */
export const metadata: Metadata = { title: "Why trust this" };

const ABOUT: Record<string, string> = {
  math: "The statistics engine against NIST's certified reference results.",
  detectors: "Every integrity detector on 40 seeded cases with planted defects and their clean twins.",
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
          Jev makes the quick typed decisions, Claude&apos;s agents do the reasoning and writing, and tested
          code verifies every result and computes every number. The eval suites below run on every build; a
          failing suite stops the deploy.
        </p>
      </div>
      <AiDesign />
      <h2 className="font-heading text-xl font-semibold">Evals that gate every deploy</h2>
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
