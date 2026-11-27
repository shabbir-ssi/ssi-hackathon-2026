import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { UploadPanel } from "@/components/upload/UploadPanel";
import { availableSamples } from "@/server/cache/samples";
import { Suspense } from "react";
import { KeyBudget } from "@/components/result/KeyBudget";
import { PRODUCT } from "@/lib/product";

/** Home: what Two-Key Data Auditor does, the upload, and pre-run samples that open instantly. */
const STEPS = [
  {
    title: "Audit",
    body: "Quality dimensions, spreadsheet checks, statistics and the rules of your domain, each re-run by code before it is shown.",
  },
  {
    title: "Model",
    body: "A data cube with the right grain and additivity, so totals tie out and ratios are rebuilt from their parts.",
  },
  {
    title: "Ask",
    body: "Two independent methods answer every question; you see whether they agree, and the working.",
  },
];

async function Samples() {
  const samples = await availableSamples();
  if (samples.length === 0)
    return <p className="text-sm text-muted">Pre-run samples appear here once they are built.</p>;
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {samples.map((s) => {
        const proven = s.audit.findings.filter((f) => f.status === "proven").length;
        return (
          <li key={s.id}>
            <Link
              href={`/runs/${s.id}`}
              className="block h-full rounded-lg border border-line bg-surface p-4 hover:border-accent"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-heading font-semibold">{s.title}</span>
                <Badge tone="model">{s.audit.domain.label}</Badge>
              </div>
              <p className="mt-1 text-sm text-muted">{s.description}</p>
              <p className="tabular mt-2 text-xs text-muted">
                {proven} findings · {s.source.licence}
              </p>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export default function Home() {
  return (
    <div className="space-y-10">
      <section className="grid gap-6 lg:grid-cols-[1.1fr_1fr] lg:items-start">
        <div className="space-y-3">
          <h1 className="font-heading text-3xl leading-tight font-bold sm:text-4xl">
            Find what’s wrong with a business file, and ask it questions you can trust.
          </h1>
          <p className="max-w-xl text-muted">
            {PRODUCT.description[0]} {PRODUCT.description[1]}
          </p>
        </div>
        <Card title="Audit a file">
          <div className="space-y-4">
            <UploadPanel />
            <Suspense fallback={null}>
              <KeyBudget />
            </Suspense>
          </div>
        </Card>
      </section>
      <section aria-labelledby="how" className="space-y-3">
        <h2 id="how" className="font-heading text-xl font-semibold">
          How it works
        </h2>
        <ol className="grid gap-3 sm:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="rounded-lg border border-line bg-surface p-4">
              <div className="tabular text-xs text-muted">Step {i + 1}</div>
              <div className="font-heading font-semibold">{s.title}</div>
              <p className="mt-1 text-sm text-muted">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>
      <section aria-labelledby="samples" className="space-y-3">
        <h2 id="samples" className="font-heading text-xl font-semibold">
          Try a sample
        </h2>
        <p className="text-sm text-muted">
          Each sample is a real audit, run once and saved. Opening one costs nothing.
        </p>
        <Samples />
      </section>
    </div>
  );
}
