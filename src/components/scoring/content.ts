import { NODES } from "@/server/workflows/graph";

/**
 * Scoring page content: how the app meets each judging criterion, with the evidence for each claim.
 * Every line points at the page or file that proves it; nothing here is a self-assigned score.
 */
export interface EvidenceLink {
  label: string;
  href: string;
}

export interface Evidence {
  text: string;
  link: EvidenceLink;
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

export const REPO_URL = "https://github.com/shabbir-ssi/ssi-hackathon-2026";

/** A file in the public repo, on main. */
const gh = (path: string): EvidenceLink => ({ label: path, href: `${REPO_URL}/blob/main/${path}` });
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
        link: gh("docs/specs/SPEC-S-0001-two-key-app.md"),
      },
      {
        text: "Every change is in the public commit history.",
        link: page(`${REPO_URL}/commits/main`, "commits"),
      },
    ],
  },
  {
    title: "Live on Vercel",
    state: "pending",
    badge: "Deploying",
    evidence: [
      {
        text: "Deploy steps: Node 24, env vars, migrate, then check the health route.",
        link: gh("README.md"),
      },
      { text: "Daily cron for expiry and keep-alive is configured.", link: gh("vercel.json") },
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
      { text: "Playwright opens every sample and every result tab.", link: gh("tests/e2e/samples.spec.ts") },
    ],
  },
  {
    title: "No client or internal data",
    state: "passed",
    badge: "Passed",
    evidence: [
      {
        text: "The four samples are fictional, made by a seeded script.",
        link: gh("samples/sources/build.py"),
      },
      {
        text: "Eval fixtures are generated, with answers worked out by plain arithmetic.",
        link: gh("evals/fixtures/domains/build_fixtures.py"),
      },
      { text: "NIST reference datasets are public domain.", link: gh("evals/fixtures/nist") },
    ],
  },
  {
    title: "Safe AI agent settings",
    state: "passed",
    badge: "Passed",
    evidence: [
      { text: "Caps: $0.50 per audit, $0.05 per question.", link: gh("src/server/budget/run-budget.ts") },
      { text: "Global stop: spend can never pass the stop line.", link: gh("src/server/budget/budget.ts") },
      {
        text: "Passcode, then 5 audits and 30 questions a day per visitor.",
        link: gh("src/server/guards/quotas.ts"),
      },
      { text: "Token limit, timeout and temperature per agent role.", link: gh("src/server/ai/models.ts") },
      {
        text: "Question guard runs before any model sees a question.",
        link: gh("src/server/guards/question.ts"),
      },
      { text: "Personal data is masked before a model sees it.", link: gh("src/engine/mask/mask.ts") },
    ],
  },
  {
    title: "No API key in the code",
    state: "passed",
    badge: "Passed",
    evidence: [
      { text: "Secrets are read only through env(), a server-only module.", link: gh("src/lib/env.ts") },
      {
        text: "No NEXT_PUBLIC_ secrets; CI fails on committed keys.",
        link: gh(".github/workflows/ci.yml"),
      },
      { text: "The browser never calls the AI gateway or the database.", link: gh("AGENTS.md") },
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
      { text: "Agents hand work on through two flows.", link: gh("src/server/workflows/graph.ts") },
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
        link: gh("src/app/runs/[id]/error.tsx"),
      },
      { text: "Every API error returns a code and a plain message.", link: gh("src/lib/errors.ts") },
      { text: "Health route for smoke tests.", link: gh("src/app/api/health/route.ts") },
      {
        text: "Gateway rate limits are retried; at most 4 calls at once per run.",
        link: gh("src/server/ai/throttle.ts"),
      },
    ],
  },
  {
    title: "Public GitHub repo that matches the app",
    state: "pending",
    badge: "Not public yet",
    evidence: [
      {
        text: "The repo the app is built from.",
        link: page(REPO_URL, "GitHub repo"),
      },
      { text: "The agent diagrams are generated from the code that runs.", link: gh("README.md") },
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
        text: "Audit: typer, classifier, cube architect, orchestrator, specialists, skeptic, reporter.",
        link: gh("README.md"),
      },
      {
        text: "Ask: question guard, two keys, comparator, arbiter only when the keys disagree.",
        link: page("/features#ask"),
      },
      {
        text: "The cube architect gets code's problems back and fixes its design.",
        link: gh("src/server/agents/cube-architect.ts"),
      },
      {
        text: "The verifier re-runs each finding; the skeptic then challenges it.",
        link: gh("src/engine/verify/verifier.ts"),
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
        link: gh(".github/workflows/ci.yml"),
      },
      {
        text: "Lint limits: complexity 10, 60 lines per function, 400 per file.",
        link: gh("eslint.config.mjs"),
      },
      { text: "Duplicate-code threshold is 0.", link: gh(".jscpd.json") },
      {
        text: "Eval suites gate the build: NIST maths, detectors, domains, golden questions.",
        link: page("/trust"),
      },
      { text: "Playwright at 375 px in light and dark, and on desktop.", link: gh("playwright.config.ts") },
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
        link: gh("src/engine/verify/verifier.ts"),
      },
      {
        text: "Numbers come only from code; model text uses placeholders.",
        link: gh("src/engine/grounding/grounding.ts"),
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
        link: gh("src/packs/payables/index.ts"),
      },
      { text: "HR: headcount lists, duplicate IDs, reporting loops.", link: gh("src/packs/hr/index.ts") },
      {
        text: "Operations: timesheets, hours, utilization and margin.",
        link: gh("src/packs/projects/index.ts"),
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
        link: gh("src/components/result/LiveProgress.tsx"),
      },
      { text: "Result tabs: findings, cube, agents, guardrails, risks.", link: page("/runs/gl-journal") },
      {
        text: "Light and dark themes with a System / Light / Dark switch that remembers your choice.",
        link: gh("src/components/shell/ThemeToggle.tsx"),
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
        link: gh("docs/specs/SPEC-S-0001-two-key-app.md"),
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
      { text: "Agent diagrams generated from graph.ts; a test fails if they drift.", link: gh("README.md") },
      { text: "System diagram.", link: gh("docs/architecture.md") },
    ],
  },
  {
    title: "Solves a specific problem",
    evidence: [
      { text: "Checks business files for errors and answers questions with proof.", link: page("/features") },
    ],
  },
  {
    title: "Kept live with budget saved",
    evidence: [
      { text: "Gateway key budget shown: spent, budget and what is left.", link: page("/features#cost") },
      { text: "Per-run caps and a global stop.", link: gh("src/server/budget/run-budget.ts") },
    ],
  },
];
