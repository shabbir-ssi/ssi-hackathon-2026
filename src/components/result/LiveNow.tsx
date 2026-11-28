import type { ReactNode } from "react";
import { Bot, CircleCheck, CodeXml } from "lucide-react";
import { FailureMessage } from "./FailureMessage";
import { clock, nowSentence, stageModel } from "./live-feed";
import { STAGES, type LiveState } from "./live-state";

/**
 * The "now" panel: what is happening in one plain sentence (screen readers get it from the summary line in
 * LiveProgress), who is doing it, and how long this stage has taken.
 */
interface Props {
  state: LiveState;
  active: number;
  stageMs: number | null;
}

function Panel({ tone, eyebrow, children }: { tone: string; eyebrow: string; children: ReactNode }) {
  return (
    <div className={`rounded-md px-4 py-3 ${tone}`}>
      <p className="text-[11px] font-medium tracking-wide text-muted uppercase">{eyebrow}</p>
      {children}
    </div>
  );
}

function Headline({ children }: { children: ReactNode }) {
  return <p className="mt-1 font-heading text-lg leading-snug text-fg sm:text-xl">{children}</p>;
}

function Running({ state, active, stageMs }: Props) {
  const stage = STAGES[active];
  if (!stage)
    return (
      <Panel tone="bg-sunken" eyebrow="Now">
        <Headline>Saving the result…</Headline>
      </Panel>
    );
  const starting = state.lastSeq < 0;
  const model = stageModel(stage, state);
  const Icon = stage.kind === "agent" ? Bot : CodeXml;
  return (
    <Panel tone="bg-sunken" eyebrow={`Now · stage ${active + 1} of ${STAGES.length}`}>
      <Headline>
        {starting ? "Starting — parsing and profiling your file" : `${nowSentence(stage, state)}…`}
      </Headline>
      <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        <span className={`flex items-center gap-1 ${stage.kind === "agent" ? "text-model" : "text-accent"}`}>
          <Icon aria-hidden className="size-3.5" />
          {stage.kind === "agent" ? `AI agent${model ? ` · ${model}` : ""}` : "Tested code"}
        </span>
        {starting ? <span>{nowSentence(stage, state)}</span> : null}
        {stageMs !== null ? (
          <span className="tabular">
            <span aria-hidden>· </span>
            {clock(stageMs)} on this stage
          </span>
        ) : null}
      </p>
    </Panel>
  );
}

export function LiveNow(props: Props) {
  const { outcome } = props.state;
  if (outcome.kind === "done")
    return (
      <Panel tone="bg-accent-soft" eyebrow="Done">
        <Headline>
          <span className="inline-flex items-center gap-2">
            <CircleCheck aria-hidden className="size-5 text-accent" /> Every stage finished — opening the
            result
          </span>
        </Headline>
      </Panel>
    );
  if (outcome.kind === "paused")
    return (
      <Panel tone="bg-warn-soft" eyebrow="Paused">
        <Headline>Waiting for you to choose the kind of data — reload the page to see the options</Headline>
      </Panel>
    );
  if (outcome.kind === "failed") {
    const stage = STAGES[props.state.failedAt ?? -1];
    return (
      <Panel tone="bg-bad-soft" eyebrow={stage ? `Stopped at ${stage.label}` : "Stopped"}>
        <div className="mt-1">
          <FailureMessage error={outcome.message} spentUsd={props.state.counters.costUsd} />
        </div>
      </Panel>
    );
  }
  return <Running {...props} />;
}
