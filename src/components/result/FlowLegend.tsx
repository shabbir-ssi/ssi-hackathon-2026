/** Who does the work in the audit flow: System 1 amber, agents model-coloured dots, tested code accent squares. */
export function FlowLegend() {
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted" aria-hidden>
      <span className="flex items-center gap-1">
        <span className="size-2 rounded-md bg-warn" /> System 1 (Jev)
      </span>
      <span className="flex items-center gap-1">
        <span className="size-2 rounded-full bg-model" /> AI agent
      </span>
      <span className="flex items-center gap-1">
        <span className="size-2 rounded-[2px] bg-accent" /> Code
      </span>
    </span>
  );
}
