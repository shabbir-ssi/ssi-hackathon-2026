import type { ReactNode } from "react";
import { AI_DESIGN } from "@/components/marketing/ai-design";
import { Card } from "@/components/ui/Card";
import type { AuditResult } from "@/server/workflows/audit";
import { EvalsPanel } from "./EvalsPanel";
import { GuardrailsPanel } from "./GuardrailsPanel";
import { MethodsPanel } from "./MethodsPanel";
import { RisksPanel } from "./RisksPanel";
import { Tip } from "./Tip";
import type { TipId } from "./tooltips";
import type { EvalSummary } from "./types";

/**
 * The Trust panel (spec §5.6, AC-60): methods and thresholds, the guardrails that fired on this run, the eval
 * results, what each outside processor receives, and the limits of this result.
 */
const count = (all: { band: string }[], band: string) => all.filter((j) => j.band === band).length;

/** Each processor card's tooltip, in the order of `AI_DESIGN.processors` (Claude, then Jev). */
const PROCESSOR_TIPS: readonly { tip: TipId }[] = [{ tip: "processorClaude" }, { tip: "processorJev" }];

/** Who answered this run's typed questions: Jev, or Claude when Jev was unsure, unavailable or switched off. */
export function whoAnswered(audit: Pick<AuditResult, "system1">): string {
  const all = audit.system1 ?? [];
  if (all.length === 0) return "This result was made before System 1's typed questions were used.";
  const jev = all.filter((j) => j.source === "jev").length;
  const claude = all.length - jev;
  const withheld = all.filter((j) => j.job === "injection" && j.answer === true).length;
  const samples =
    withheld > 0 ? ` Samples of ${withheld} column(s) were withheld for possible instruction-like text.` : "";
  const bands = `act ${count(all, "act")} · review ${count(all, "review")} · hand off ${count(all, "hand_off")}`;
  return `On this run System 1 gave ${all.length} typed answers: ${jev} by Jev and ${claude} by Claude (the typed judge); bands ${bands}.${samples}`;
}

interface SectionProps {
  id: string;
  title: string;
  tip: TipId;
  children: ReactNode;
}

function Section({ id, title, tip, children }: SectionProps) {
  return (
    <section aria-labelledby={`${id}-title`} className="space-y-2">
      <div className="flex items-center gap-1.5">
        <h3 id={`${id}-title`} className="font-heading text-base font-semibold">
          {title}
        </h3>
        <Tip id={tip} />
      </div>
      {children}
    </section>
  );
}

export function TrustPanel({ audit, evals }: { audit: AuditResult; evals: EvalSummary[] }) {
  return (
    <div className="space-y-6">
      <Section id="processors" title="What Claude and TypeSafe receive" tip="trustProcessors">
        <div className="grid gap-3 sm:grid-cols-2">
          {AI_DESIGN.processors.map((p, i) => (
            <Card key={p.name} title={p.name} tip={<Tip id={PROCESSOR_TIPS[i]?.tip ?? "trustProcessors"} />}>
              <p className="text-sm text-muted">{p.receives}</p>
            </Card>
          ))}
        </div>
        <p className="text-sm text-muted">{whoAnswered(audit)}</p>
      </Section>
      <Section id="methods" title="Methods and thresholds" tip="trustMethods">
        <MethodsPanel audit={audit} />
      </Section>
      <Section id="guardrails" title="Guardrails on this run" tip="trustGuardrails">
        <GuardrailsPanel audit={audit} />
      </Section>
      <Section id="evals" title="Eval results" tip="trustEvals">
        <EvalsPanel evals={evals} />
      </Section>
      <Section id="limits" title="Limits" tip="trustLimits">
        <RisksPanel audit={audit} />
      </Section>
    </div>
  );
}
