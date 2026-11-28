import type { ReactNode } from "react";
import { Card } from "@/components/ui/Card";
import type { AuditResult } from "@/server/workflows/audit";
import { EvalsPanel } from "./EvalsPanel";
import { GuardrailsPanel } from "./GuardrailsPanel";
import { MethodsPanel } from "./MethodsPanel";
import { RisksPanel } from "./RisksPanel";
import type { EvalSummary } from "./types";

/**
 * The Trust panel (spec §5.6, AC-60): methods and thresholds, the guardrails that fired on this run, the eval
 * results, what each outside processor receives, and the limits of this result.
 */
export const PROCESSORS = [
  {
    name: "Claude (Anthropic), through the LiteLLM gateway",
    receives:
      "The data card (column types, ranges, masked top values), the column profile, at most 5 masked sample values per column and at most 50 rows of cube slices. Never a raw row, never a special-category column.",
  },
  {
    name: "TypeSafe's Jev (System 1)",
    receives:
      "Column headers and types, filled share and distinct count in words, at most 5 masked samples per unmasked column (none for a masked column), at most 20 lines of computed facts, and your question after code's screen. Never a row or a cube slice.",
  },
] as const;

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-title`} className="space-y-2">
      <h3 id={`${id}-title`} className="font-heading text-base font-semibold">
        {title}
      </h3>
      {children}
    </section>
  );
}

export function TrustPanel({ audit, evals }: { audit: AuditResult; evals: EvalSummary[] }) {
  return (
    <div className="space-y-6">
      <Section id="processors" title="What Claude and TypeSafe receive">
        <div className="grid gap-3 sm:grid-cols-2">
          {PROCESSORS.map((p) => (
            <Card key={p.name} title={p.name}>
              <p className="text-sm text-muted">{p.receives}</p>
            </Card>
          ))}
        </div>
      </Section>
      <Section id="methods" title="Methods and thresholds">
        <MethodsPanel audit={audit} />
      </Section>
      <Section id="guardrails" title="Guardrails on this run">
        <GuardrailsPanel audit={audit} />
      </Section>
      <Section id="evals" title="Eval results">
        <EvalsPanel evals={evals} />
      </Section>
      <Section id="limits" title="Limits">
        <RisksPanel audit={audit} />
      </Section>
    </div>
  );
}
