import { BarChart } from "@/components/charts/BarChart";
import { Card } from "@/components/ui/Card";
import { Stat } from "@/components/ui/Stat";
import { usd, type ResultData } from "./types";
import { Suspense } from "react";
import { KeyBudget } from "./KeyBudget";

/** AI usage: calls, tokens and cost by agent and model, and what is left of the app's budget. */
export function UsagePanel({ data }: { data: ResultData }) {
  const calls = data.steps.filter((s) => s.model);
  const byAgent = new Map<string, number>();
  for (const s of calls) byAgent.set(s.agent, (byAgent.get(s.agent) ?? 0) + s.costUsd);
  const strong = calls.filter((s) => s.tier === "strong").length;
  const tokensIn = calls.reduce((n, s) => n + s.tokensIn, 0);
  const tokensOut = calls.reduce((n, s) => n + s.tokensOut, 0);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Model calls" value={calls.length} hint={`${strong} on the strong model`} />
        <Stat label="Input tokens" value={tokensIn.toLocaleString("en-US")} />
        <Stat label="Output tokens" value={tokensOut.toLocaleString("en-US")} />
        <Stat label="Cost of this audit" value={usd(data.costUsd)} hint="cap $0.50" />
      </div>
      <Card title="Cost by agent">
        <BarChart
          label="Cost by agent in US dollars"
          data={[...byAgent].map(([label, value]) => ({ label: label.replaceAll("_", " "), value }))}
        />
      </Card>
      <Suspense fallback={null}>
        <KeyBudget />
      </Suspense>
      {data.budget ? (
        <p className="text-sm text-muted">
          This app has used {usd(data.budget.spent)} of its {usd(data.budget.stopAt)} stop limit. Prices come
          from the price table in the code; every call is saved with its tokens and cost.
        </p>
      ) : null}
    </div>
  );
}
