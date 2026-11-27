import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { AgentTable } from "@/components/marketing/AgentTable";
import { AskFlow } from "@/components/marketing/AskFlow";
import { Comparison } from "@/components/marketing/Comparison";
import {
  ANSWER_TYPES,
  COSTS,
  CUBE_STANDARDS,
  ROW_TYPES,
  SAFETY,
  SAVINGS,
  STANDARDS,
  STANDOUT,
} from "@/components/marketing/content";
import { PackTable } from "@/components/marketing/PackTable";
import { Section, SectionNav, TextTable } from "@/components/marketing/Section";
import { KeyBudget } from "@/components/result/KeyBudget";
import { RevealGroup, RevealItem } from "@/components/shell/Reveal";
import { Card } from "@/components/ui/Card";
import { PRODUCT } from "@/lib/product";

/** Features: what Two-Key Data Auditor does, and how, limited to what the app actually runs. */
export const metadata: Metadata = { title: "Features" };

const SECTIONS: { id: string; title: string; intro?: string; body: ReactNode }[] = [
  {
    id: "standout",
    title: "Why it stands out",
    body: (
      <RevealGroup className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {STANDOUT.map((f) => (
          <RevealItem key={f.title}>
            <Card title={f.title} className="h-full">
              <p className="text-sm text-muted">{f.body}</p>
            </Card>
          </RevealItem>
        ))}
      </RevealGroup>
    ),
  },
  {
    id: "compare",
    title: "Compared with general AI tools",
    intro:
      "General assistants and spreadsheet copilots are good at many things. Verified numbers aren't one of them.",
    body: <Comparison />,
  },
  {
    id: "domains",
    title: "Domain packs",
    intro:
      "The classifier picks a pack; it can never add a check or change a formula. This table is generated from the packs that run.",
    body: <PackTable />,
  },
  {
    id: "cube",
    title: "A real data cube",
    intro: "Each file becomes a small warehouse model, built on public standards.",
    body: (
      <div className="space-y-3">
        <TextTable
          rows={CUBE_STANDARDS}
          columns={{ standard: "Standard", gives: "What it gives you" }}
          caption="Cube standards"
        />
        <TextTable
          rows={ROW_TYPES}
          columns={{
            means: "A row means",
            type: "Row type",
            rollup: "How it rolls up",
            examples: "Examples",
          }}
          caption="Row types"
        />
      </div>
    ),
  },
  {
    id: "ask",
    title: "Ask: two keys on every answer",
    intro: "Two independent methods answer each question, and code compares them.",
    body: (
      <div className="space-y-3">
        <AskFlow />
        <TextTable
          rows={ANSWER_TYPES}
          columns={{ type: "Answer type", example: "Example", behaviour: "What you get" }}
          caption="Answer types"
        />
      </div>
    ),
  },
  {
    id: "agents",
    title: "Agents, and the code behind each",
    intro:
      "Every agent's output is checked by code before it reaches you. Generated from the workflow graph.",
    body: <AgentTable />,
  },
  {
    id: "safety",
    title: "File and question safety",
    body: (
      <TextTable
        rows={SAFETY}
        columns={{ format: "Where", threat: "Threat", control: "Control" }}
        caption="Safety controls"
      />
    ),
  },
  {
    id: "cost",
    title: "Cost",
    intro: "Costs are read from the AI gateway on every call, not estimated.",
    body: (
      <div className="space-y-3">
        <Suspense fallback={null}>
          <KeyBudget />
        </Suspense>
        <TextTable
          rows={COSTS}
          columns={{ action: "Action", calls: "Model calls", cost: "Typical cost" }}
          caption="Typical costs"
        />
        <TextTable
          rows={SAVINGS}
          columns={{ technique: "Technique", how: "How" }}
          caption="Cost-saving techniques"
        />
      </div>
    ),
  },
  {
    id: "standards",
    title: "Standards it follows",
    body: (
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
        {STANDARDS.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
    ),
  },
];

export default function Features() {
  return (
    <div className="space-y-14">
      <div className="rise-in max-w-3xl space-y-4">
        <h1 className="font-heading text-4xl leading-[1.08] font-extrabold tracking-tight sm:text-5xl">
          What {PRODUCT.name} does differently
        </h1>
        <p className="leading-relaxed text-muted">{PRODUCT.description.join(" ")}</p>
        <SectionNav items={SECTIONS} />
      </div>
      {SECTIONS.map((s) => (
        <Section key={s.id} id={s.id} title={s.title} {...(s.intro ? { intro: s.intro } : {})}>
          {s.body}
        </Section>
      ))}
    </div>
  );
}
