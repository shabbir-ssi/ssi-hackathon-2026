import { Stat } from "@/components/ui/Stat";
import { seconds, usd, type ResultData } from "./types";

/** The six numbers at the top of a result (spec §5.6). */
export function SummaryStrip({ data }: { data: ResultData }) {
  const findings = data.audit?.findings.filter((f) => f.status === "proven") ?? [];
  const count = (...severities: string[]) => findings.filter((f) => severities.includes(f.severity)).length;
  const report = data.audit?.report;
  const tokens = data.steps.reduce((n, s) => n + s.tokensIn + s.tokensOut, 0);
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      <Stat label="High severity" value={count("critical", "high", "security")} />
      <Stat label="Medium / low" value={`${count("medium")} / ${count("low")}`} />
      <Stat label="Observations" value={count("observation")} />
      <Stat label="Numbers traced to code" value={report ? `${report.traced}/${report.numbers}` : "—"} />
      <Stat label="Time end to end" value={seconds(data.elapsedMs)} />
      <Stat label="AI cost" value={usd(data.costUsd)} hint={`${tokens.toLocaleString("en-US")} tokens`} />
    </div>
  );
}
