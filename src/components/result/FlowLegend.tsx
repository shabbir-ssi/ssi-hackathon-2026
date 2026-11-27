/** Who does the work in the audit flow: agents are model-coloured dots, tested code accent squares. */
export function FlowLegend() {
  return (
    <span className="flex items-center gap-3 text-[11px] text-muted" aria-hidden>
      <span className="flex items-center gap-1">
        <span className="size-2 rounded-full bg-model" /> AI agent
      </span>
      <span className="flex items-center gap-1">
        <span className="size-2 rounded-[2px] bg-accent" /> Code
      </span>
    </span>
  );
}
