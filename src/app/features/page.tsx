import type { Metadata } from "next";
import { Card } from "@/components/ui/Card";

/** Features: what Two-Key does that a general AI assistant doesn't. */
export const metadata: Metadata = { title: "Features" };

const FEATURES = [
  {
    title: "Two keys on every answer",
    body: "A metric plan on the data cube and an independent SQL query in a sandbox answer each question. You see whether they agree; an arbiter steps in only when they don't, and no unverified number is ever shown.",
  },
  {
    title: "Findings that are proven, not guessed",
    body: "Agents propose findings by naming a check; code re-runs that exact check before anything is shown. Rejected proposals stay visible, struck through, with the reason.",
  },
  {
    title: "Numbers only from code",
    body: "Models write prose with placeholders; code fills every number and a grounding check blocks any number it can't trace.",
  },
  {
    title: "Eight business domains",
    body: "General ledger, payables, receivables, sales orders, sales pipeline, HR, projects and timesheets, and a generic pack: each with fixed formulas and the checks auditors use.",
  },
  {
    title: "A real data cube",
    body: "Kimball grain, facts and dimensions with correct additivity: headcount is never summed across months, ratios are rebuilt from their parts, and every total ties out to the raw data.",
  },
  {
    title: "Spreadsheet forensics",
    body: "Broken ranges, inconsistent and hard-coded formulas, error cells, IDs turned into dates, totals that don't tie out and files cut off at Excel's row limit.",
  },
  {
    title: "Statistics with honest limits",
    body: "Outliers, trends, change points, relationships and first-digit screening, each with the rule it uses and the cases where it doesn't apply. Patterns are observations, never causes.",
  },
  {
    title: "HR without exposing people",
    body: "Impact ratios and the UK gender pay gap measures, groups under 5 people hidden, special-category data never sent to a model, and questions about one person refused.",
  },
  {
    title: "Private by design",
    body: "Your file is parsed in your browser; only checked data is sent, personal values are masked before any model sees them, and everything is deleted after 24 hours.",
  },
  {
    title: "All the working on screen",
    body: "Agents and models used, every call's tokens and cost, formulas and thresholds, guardrails that fired, the eval suites behind the build, and a plain list of limits.",
  },
  {
    title: "Standard exports",
    body: "Findings as formula-safe CSV and each cube as an Apache Ossie semantic model that other analytics tools can read.",
  },
  {
    title: "Built to stay cheap",
    body: "Small models by default, the strong model only where reasoning matters, cached answers for repeat questions and a hard spending cap on every audit and question.",
  },
];

export default function Features() {
  return (
    <div className="space-y-6">
      <div className="max-w-2xl space-y-2">
        <h1 className="font-heading text-3xl font-bold">What Two-Key does differently</h1>
        <p className="text-muted">
          General AI assistants answer questions about your data confidently, without proving their numbers.
          Two-Key computes every number in code, twice, and shows its working.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((f) => (
          <Card key={f.title} title={f.title}>
            <p className="text-sm text-muted">{f.body}</p>
          </Card>
        ))}
      </div>
    </div>
  );
}
