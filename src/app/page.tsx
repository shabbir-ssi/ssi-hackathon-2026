import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { Card, INTERACTIVE_SURFACE } from "@/components/ui/Card";
import { RevealGroup, RevealItem } from "@/components/shell/Reveal";
import { UploadPanel } from "@/components/upload/UploadPanel";
import { availableSamples } from "@/server/cache/samples";
import { Suspense } from "react";
import { KeyBudget } from "@/components/result/KeyBudget";
import { Comparison } from "@/components/marketing/Comparison";
import { STANDOUT } from "@/components/marketing/content";
import { DatasetList } from "@/components/marketing/DatasetList";
import { DatasetsJump } from "@/components/marketing/DatasetsJump";
import { KeyPoints } from "@/components/marketing/KeyPoints";
import { RecentAudits } from "@/components/upload/RecentAudits";
import { PRODUCT } from "@/lib/product";

/** Home: what Two-Key Data Auditor does, the upload, and pre-run samples that open instantly. */
const STEPS = [
  {
    title: "Read",
    body: "An AI analyst reads the column profile and a few masked values: the domain, the role of each column, what looks wrong.",
  },
  {
    title: "Check",
    body: "Code runs every check on every eligible column, tests each AI claim it can, and builds a data cube whose totals tie out.",
  },
  {
    title: "Report",
    body: "A Reporter writes the summary from code's numbers; every number is traced and each sentence is fact-checked.",
  },
];

async function Samples() {
  const samples = await availableSamples();
  if (samples.length === 0)
    return <p className="text-sm text-muted">Pre-run samples appear here once they are built.</p>;
  return (
    <RevealGroup as="ul" className="grid gap-3 sm:grid-cols-2">
      {samples.map((s) => {
        const proven = s.audit.findings.filter((f) => f.status === "proven").length;
        return (
          <RevealItem as="li" key={s.id}>
            <Link
              href={`/runs/${s.id}`}
              className={`block h-full rounded-lg border border-line bg-surface p-4 ${INTERACTIVE_SURFACE}`}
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
          </RevealItem>
        );
      })}
    </RevealGroup>
  );
}

function Hero() {
  return (
    <section className="relative isolate grid gap-8 lg:grid-cols-[1.15fr_1fr] lg:items-start lg:gap-12">
      <div
        aria-hidden
        className="grid-paper pointer-events-none absolute -inset-x-4 -top-12 -bottom-8 -z-10"
      />
      <div className="rise-in space-y-5 lg:pt-4">
        <p className="flex items-center gap-2 font-mono text-xs tracking-wide text-muted uppercase">
          <span aria-hidden className="h-px w-6 bg-accent" />
          Two keys on every number
        </p>
        <h1 className="font-heading text-4xl leading-[1.05] font-extrabold tracking-tight sm:text-5xl lg:text-[3.25rem]">
          Find what’s wrong with a business CSV file, with every number checked by code.
        </h1>
        <p className="max-w-xl text-base leading-relaxed text-muted sm:text-lg">
          {PRODUCT.description[0]} {PRODUCT.description[1]}
        </p>
        <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
          <li className="flex items-center gap-2">
            <span aria-hidden className="size-2 rounded-sm bg-accent" />
            Computed by code
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden className="size-2 rounded-sm bg-model" />
            Read by AI, marked by code
          </li>
        </ul>
      </div>
      <div className="rise-in space-y-3 [animation-delay:80ms]">
        <Card title="Audit a CSV file" className="shadow-lift">
          <div className="space-y-4">
            <UploadPanel />
            <DatasetsJump />
            <Suspense fallback={null}>
              <KeyBudget />
            </Suspense>
          </div>
        </Card>
        <KeyPoints />
      </div>
    </section>
  );
}

function StandOut() {
  return (
    <section aria-labelledby="standout" className="space-y-4">
      <h2 id="standout" className="font-heading text-2xl font-bold tracking-tight">
        Why it stands out
      </h2>
      <RevealGroup as="ul" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {STANDOUT.map((f) => (
          <RevealItem as="li" key={f.title}>
            <Card title={f.title} className="h-full">
              <p className="text-sm text-muted">{f.body}</p>
            </Card>
          </RevealItem>
        ))}
      </RevealGroup>
      <div className="space-y-2 pt-2">
        <h3 className="font-heading text-lg font-semibold">Compared with general AI tools</h3>
        <p className="text-sm text-muted">
          General assistants and spreadsheet copilots are good at many things. Verified numbers aren&rsquo;t
          one of them.
        </p>
        <Comparison />
      </div>
    </section>
  );
}

function HowItWorks() {
  return (
    <section aria-labelledby="how" className="space-y-4">
      <h2 id="how" className="font-heading text-2xl font-bold tracking-tight">
        How it works
      </h2>
      <RevealGroup
        as="ol"
        className="grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-3"
      >
        {STEPS.map((s, i) => (
          <RevealItem as="li" key={s.title} className="bg-surface p-5">
            <div className="tabular font-mono text-xs text-muted">0{i + 1}</div>
            <div className="mt-3 font-heading text-lg font-semibold tracking-tight">{s.title}</div>
            <p className="mt-1.5 text-sm leading-relaxed text-muted">{s.body}</p>
          </RevealItem>
        ))}
      </RevealGroup>
    </section>
  );
}

export default function Home() {
  return (
    <div className="space-y-16 sm:space-y-20">
      <Hero />
      <Suspense fallback={null}>
        <RecentAudits />
      </Suspense>
      <HowItWorks />
      <StandOut />
      <section aria-labelledby="samples" className="space-y-4">
        <div className="space-y-1">
          <h2 id="samples" className="font-heading text-2xl font-bold tracking-tight">
            Try a sample
          </h2>
          <p className="text-sm text-muted">
            Each sample is a real audit, run once and saved. Opening one costs nothing.
          </p>
        </div>
        <Samples />
        <DatasetList />
      </section>
    </div>
  );
}
