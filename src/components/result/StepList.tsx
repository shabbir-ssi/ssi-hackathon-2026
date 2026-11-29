import { ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { escalated, WHO_LABEL, WHO_TONE, whoDid } from "./badges";
import { BandChip } from "./BandChip";
import { DetailRow } from "./DetailRow";
import { callDetail, modelName } from "./feed-detail";
import { bandCounts, usageOf, type StepItem } from "./step-groups";
import { jobName, stepName, triggerText } from "./step-names";
import { seconds, usd, type StepRow } from "./types";

/**
 * The steps of a run (spec §5.6, AC-58): each call with who did it, a friendly name, its band, model, tokens,
 * cost and time, opening to the same detail as the live view. A run of System 1 requests of one kind is one
 * line with its band counts that opens to the requests.
 */
function WhoBadge({ step }: { step: Pick<StepRow, "agent" | "model" | "tier"> }) {
  const who = whoDid(step);
  return <Badge tone={WHO_TONE[who]}>{WHO_LABEL[who]}</Badge>;
}

function System1Chips({ step }: { step: StepRow }) {
  if (whoDid(step) !== "system1") return null;
  const why = triggerText(step.trigger);
  return (
    <>
      {step.band ? <BandChip band={step.band} /> : null}
      {step.byClaude ? (
        <span className="text-xs text-muted">answered by Claude{why ? ` (${why})` : ""}</span>
      ) : null}
    </>
  );
}

function Figures({ tokens, costUsd, ms }: { tokens: number; costUsd: number; ms: number }) {
  return (
    <span className="tabular font-mono text-xs text-muted">
      {tokens.toLocaleString("en-US")} tok · {usd(costUsd)} · {seconds(ms)}
    </span>
  );
}

function CallSummary({ step }: { step: StepRow }) {
  const retry = step.attempt !== undefined && step.attempt > 1 ? ` · attempt ${step.attempt}` : "";
  const model = step.model ? modelName(step.model) : "";
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
      <span className="flex min-w-0 flex-1 basis-40 flex-wrap items-center gap-1.5">
        <WhoBadge step={step} />
        <span className="break-words">{stepName(step.agent, step.subject)}</span>
        <span className={`text-xs text-muted ${whoDid(step) === "system1" ? "max-sm:hidden" : ""}`}>
          {model}
          {retry}
          {escalated(step) ? " · escalated to Sonnet" : ""}
        </span>
        <System1Chips step={step} />
      </span>
      <Figures tokens={step.tokensIn + step.tokensOut} costUsd={step.costUsd} ms={step.ms} />
      {step.ok ? null : <Badge tone="warn">failed attempt</Badge>}
    </span>
  );
}

function Line({ step }: { step: StepRow }) {
  return <DetailRow summary={<CallSummary step={step} />} detail={callDetail(step)} />;
}

function Group({ item }: { item: Extract<StepItem, { kind: "group" }> }) {
  const usage = usageOf(item.steps);
  return (
    <details className="group/grp">
      <summary className="flex cursor-pointer list-none items-start gap-1.5 rounded-md px-1 py-1 select-none hover:bg-sunken [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
          <span className="flex min-w-0 flex-1 basis-40 flex-wrap items-center gap-1.5">
            <WhoBadge step={item.steps[0] ?? { agent: item.agent, model: null, tier: null }} />
            <span>
              Jev · {jobName(item.job)} × {item.steps.length}
            </span>
            {bandCounts(item.steps).map(([band, n]) => (
              <BandChip key={band} band={band} count={n} />
            ))}
          </span>
          <Figures {...usage} />
        </span>
        <ChevronRight
          aria-hidden
          className="mt-0.5 size-3.5 shrink-0 text-muted group-open/grp:rotate-90 motion-safe:transition-transform"
        />
      </summary>
      <ol className="ml-3 border-l border-line pl-2">
        {item.steps.map((step, i) => (
          <li key={i}>
            <Line step={step} />
          </li>
        ))}
      </ol>
    </details>
  );
}

export function StepList({ items }: { items: StepItem[] }) {
  return (
    <ol aria-label="Model calls" className="-mx-1 divide-y divide-line">
      {items.map((item, i) => (
        <li key={i} className="py-0.5">
          {item.kind === "group" ? <Group item={item} /> : <Line step={item.step} />}
        </li>
      ))}
    </ol>
  );
}
