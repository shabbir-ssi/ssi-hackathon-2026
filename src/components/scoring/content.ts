import { NODES } from "@/server/workflows/graph";

/**
 * Scoring page content: how the app meets each judging criterion, with the evidence for each claim.
 * Evidence points at the app page or document that shows it (the repo is private, so no code links);
 * nothing here is a self-assigned score.
 */
export interface EvidenceLink {
  label: string;
  href: string;
}

export interface Evidence {
  text: string;
  /** The app page or hosted document that shows it; plain text when there is none. */
  link?: EvidenceLink;
}

export type CheckState = "passed" | "pending";

export interface FilterCheck {
  title: string;
  state: CheckState;
  /** Badge text; "Passed" unless the check is still pending. */
  badge: string;
  evidence: Evidence[];
}

export interface Criterion {
  title: string;
  covers: string;
  evidence: Evidence[];
  where: EvidenceLink;
}

export interface WinningMove {
  title: string;
  evidence: Evidence[];
}

/** A page or section of this app. */
const page = (href: string, label = href): EvidenceLink => ({ label, href });

/** Counted from the workflow graph, so it always matches what runs. */
const AGENT_COUNT = NODES.filter((n) => n.kind === "agent").length;

export const FILTER: FilterCheck[] = [
  {
    title: "Your own individual work",
    state: "passed",
    badge: "Passed",
    evidence: [
      {
        text: "Built by one owner from one written spec.",
        link: page("/spec", "Spec"),
      },
      {
        text: "Every change went through a pull request in the repo history.",
      },
    ],
  },
  {
    title: "Live on Vercel",
    state: "passed",
    badge: "Passed",
    evidence: [
      {
        text: "Live at twokey-auditor.vercel.app, with no sign-in.",
        link: page("https://twokey-auditor.vercel.app/", "Open the app"),
      },
      { text: "Deployed 2026-11-27; the health check answers at /api/health." },
      { text: "Daily cron for expiry and keep-alive; Vercel Speed Insights on." },
    ],
  },
  {
    title: "Works end to end",
    state: "passed",
    badge: "Passed",
    evidence: [
      { text: "Audit: upload, agents plan, code checks, findings with proof.", link: page("/#how") },
      { text: "Ask: two independent keys answer each question.", link: page("/features#ask") },
      { text: "Four pre-run samples open with no upload.", link: page("/#samples") },
      { text: "Playwright opens every sample and every result tab." },
    ],
  },
  {
    title: "No client or internal data",
    state: "passed",
    badge: "Passed",
    evidence: [
      {
        text: "The four samples are fictional, made by a seeded script.",
      },
      {
        text: "Eval fixtures are generated, with answers worked out by plain arithmetic.",
      },
      { text: "NIST reference datasets are public domain." },
    ],
  },
  {
    title: "Safe AI agent settings",
    state: "passed",
    badge: "Passed",
    evidence: [
      { text: "Caps: $1.00 per audit, $0.60 per question; at most 20,000 tokens in and out per agent call." },
      { text: "Global stop: spend can never pass the stop line." },
      {
        text: "5 audits and 30 questions a day per visitor.",
      },
      { text: "Token limit, timeout and temperature per agent role." },
      {
        text: "Question guard runs before any model sees a question.",
      },
      { text: "Personal data is masked before a model sees it." },
    ],
  },
  {
    title: "No API key in the code",
    state: "passed",
    badge: "Passed",
    evidence: [
      { text: "Secrets are read only through env(), a server-only module." },
      {
        text: "No NEXT_PUBLIC_ secrets; CI fails on committed keys.",
      },
      { text: "The browser never calls the AI gateway or the database." },
    ],
  },
  {
    title: "Agentic, not a single prompt",
    state: "passed",
    badge: "Passed",
    evidence: [
      {
        text: `${AGENT_COUNT} agent roles, each with its own prompt, model and limits.`,
        link: page("/features#agents"),
      },
      { text: "Agents hand work on through two flows." },
      { text: "Code checks the work between agents.", link: page("/features#agents") },
    ],
  },
  {
    title: "App stays up, no crashes",
    state: "passed",
    badge: "Passed",
    evidence: [
      {
        text: "Error boundary and loading state on the result page.",
      },
      { text: "Every API error returns a code and a plain message." },
      { text: "Health route for smoke tests." },
      {
        text: "Gateway rate limits are retried; at most 4 calls at once per run.",
      },
    ],
  },
  {
    title: "Public GitHub repo that matches the app",
    state: "pending",
    badge: "Private repo",
    evidence: [
      { text: "The repo is private; the spec is published in the app.", link: page("/spec", "Spec") },
      {
        text: "The technical design, with diagrams matching the code that runs.",
        link: page("/artifacts/technical.html", "Technical Artifact"),
      },
      {
        text: "The business design: problem, domains, agents and judging criteria.",
        link: page("/artifacts/design.html", "Design Artifact"),
      },
    ],
  },
];

export const CRITERIA: Criterion[] = [
  {
    title: "Completeness",
    covers: "Including multi-agent orchestration",
    where: page("/features#agents", "Agents"),
    evidence: [
      {
        text: "Audit: typer, classifier, cube architect, AI analyst, specialists, skeptic, reporter.",
      },
      {
        text: "Ask: question guard, two keys, comparator, arbiter only when the keys disagree.",
        link: page("/features#ask"),
      },
      {
        text: "The cube architect gets code's problems back and fixes its design.",
      },
      {
        text: "The verifier re-runs each finding; the skeptic then challenges it.",
      },
    ],
  },
  {
    title: "Technical execution",
    covers: "Clean build, gates, keys kept out of code",
    where: page("/trust", "Why trust this"),
    evidence: [
      {
        text: "CI: typecheck, lint, format, unit tests, evals, duplicate code.",
      },
      {
        text: "Lint limits: complexity 10, 60 lines per function, 400 per file.",
      },
      { text: "Duplicate-code threshold is 0." },
      {
        text: "Eval suites gate the build: NIST maths, detectors, domains, golden questions.",
        link: page("/trust"),
      },
      { text: "Playwright at 375 px in light and dark, and on desktop." },
    ],
  },
  {
    title: "Creativity & uniqueness",
    covers: "What no general AI tool does",
    where: page("/features#standout", "Why it stands out"),
    evidence: [
      {
        text: "Two independent keys per answer: a metric plan and a SQL query.",
        link: page("/features#ask"),
      },
      {
        text: "Findings are re-run by code; a finding that doesn't reproduce is rejected.",
      },
      {
        text: "Numbers come only from code; model text uses placeholders.",
      },
      { text: "Each file becomes a Kimball-style cube whose totals tie out.", link: page("/features#cube") },
    ],
  },
  {
    title: "Business value",
    covers: "Who uses it and what it saves",
    where: page("/features#domains", "Domain packs"),
    evidence: [
      {
        text: "Finance and audit: ledgers and payables, e.g. duplicate payments and vendors.",
      },
      { text: "HR: headcount lists, duplicate IDs, reporting loops." },
      {
        text: "Operations: timesheets, hours, utilization and margin.",
      },
      {
        text: "A first pass before manual review: each result shows its working, so it can be checked, not redone.",
        link: page("/runs/gl-journal", "sample result"),
      },
    ],
  },
  {
    title: "Presentation & live product",
    covers: "What a visitor sees",
    where: page("/runs/gl-journal", "Sample result"),
    evidence: [
      {
        text: "Features page; its agent and pack tables are generated from the code.",
        link: page("/features"),
      },
      {
        text: "Live progress streams while an audit runs.",
      },
      { text: "Result tabs: findings, cube, agents, guardrails, risks.", link: page("/runs/gl-journal") },
      {
        text: "Light and dark themes with a System / Light / Dark switch that remembers your choice.",
      },
      { text: "Samples open with no upload.", link: page("/#samples") },
    ],
  },
];

export const MOVES: WinningMove[] = [
  {
    title: "One agent flow working end to end first",
    evidence: [
      {
        text: "The build plan finished the audit flow before starting Ask.",
        link: page("/spec", "Spec"),
      },
    ],
  },
  {
    title: "Distinct roles that hand work on and check each other",
    evidence: [
      {
        text: "Skeptic challenges specialists; arbiter settles the two keys.",
        link: page("/features#agents"),
      },
    ],
  },
  {
    title: "Each agent's steps shown, plus an architecture diagram",
    evidence: [
      {
        text: "Agents tab: the pipeline, and each model call with tokens, cost and time.",
        link: page("/runs/gl-journal"),
      },
      {
        text: "Animated flow of each audit, step by step, with the model, time, cost and retries for every step.",
        link: page("/runs/gl-journal"),
      },
      {
        text: "Agent diagrams generated from the code; a test fails if they drift.",
        link: page("/artifacts/technical.html", "Technical Artifact"),
      },
      { text: "System diagram.", link: page("/artifacts/technical.html", "Technical Artifact") },
    ],
  },
  {
    title: "Solves a specific problem",
    evidence: [
      {
        text: "Checks business CSV files for errors and answers questions with proof.",
        link: page("/features"),
      },
    ],
  },
  {
    title: "Kept live with budget saved",
    evidence: [
      { text: "Gateway key budget shown: spent, budget and what is left.", link: page("/features#cost") },
      { text: "Per-run caps and a global stop." },
    ],
  },
];
