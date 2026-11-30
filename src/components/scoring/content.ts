import { CLAUDE_AGENT_COUNT } from "@/server/workflows/graph";

/**
 * Scoring page content: how the app meets each judging criterion, with the evidence for each claim.
 * Evidence points at the app page or document that shows it (the public repo, an app page or a document);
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
const AGENT_COUNT = CLAUDE_AGENT_COUNT;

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
      {
        text: "Audit: upload, the AI reads the file, code checks and marks every result.",
        link: page("/#how"),
      },
      {
        text: "Ask: two independent keys answer each question.",
        link: page("/runs/sales-orders", "Ask panel"),
      },
      { text: "Three pre-run samples open with no upload.", link: page("/#samples") },
      { text: "Playwright opens every sample and every result panel." },
    ],
  },
  {
    title: "No client or internal data",
    state: "passed",
    badge: "Passed",
    evidence: [
      {
        text: "The three samples are fictional, made by a seeded script.",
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
      {
        text: "Global stop: spend can never pass the stop line; System 1 has its own $2.00 stop and a kill switch.",
      },
      {
        text: "5 audits and 30 questions a day per visitor.",
      },
      { text: "Token limit, timeout and effort per agent role." },
      {
        text: "Code checks every question's size before any model sees it; Ask's SQL runs read-only in a separate process, killed after 10 s.",
      },
      { text: "Personal data is masked before a model sees it." },
      {
        text: "Two processors, each sent only what it needs: Claude gets the data card, profile, masked samples and cube slices; Jev gets headers, fill and distinct counts in words, masked samples and code's facts. Neither gets a raw row.",
        link: page("/trust", "Why trust this"),
      },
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
        text: `System 1: TypeSafe's Jev makes 5 kinds of quick typed decision, each with a band; Claude's typed judge answers whenever Jev is unsure.`,
        link: page("/runs/gl-journal", "Agents panel"),
      },
      {
        text: `System 2: ${AGENT_COUNT} Claude agents (the three interpreters share one template): the AI analyst on Sonnet, the rest on Haiku with a Sonnet redo when code rejects their work, each with its own prompt, model and limits.`,
      },
      {
        text: "Agents hand work on through two flows; code verifies every result and computes every number.",
      },
      {
        text: "Code checks the work between agents.",
        link: page("/artifacts/technical.html", "Technical Artifact"),
      },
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
    state: "passed",
    badge: "Passed",
    evidence: [
      {
        text: "The repo is public and holds the deployed code, the spec and both design documents.",
        link: page("https://github.com/shabbir-ssi/ssi-hackathon-2026", "GitHub repo"),
      },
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
    where: page("/artifacts/technical.html", "Technical Artifact"),
    evidence: [
      {
        text: "Audit: System 1 (first pick, column readings, injection screen, applicability labels, claim check; Jev first, the typed judge when it is unsure), AI analyst, cube architect, three interpreters, skeptic, reporter.",
      },
      {
        text: "Bands route the work: act uses Jev's answer, review sends the same question to Claude, hand off passes it to the AI analyst.",
        link: page("/runs/gl-journal", "Agents panel"),
      },
      {
        text: "Ask: code's size check, one AI key (one SQL query or outside the file), code runs it on every row with one fix on error, the answer writer words the result.",
        link: page("/runs/sales-orders", "Ask panel"),
      },
      {
        text: "The cube architect gets code's problems back and fixes its design.",
      },
      {
        text: "Code tests each AI claim and marks it; the skeptic challenges what code found on its own, weighing Jev's applicability labels; Jev claim-checks every sentence of the report.",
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
    where: page("/#standout", "Why it stands out"),
    evidence: [
      {
        text: "Ask answers anything the file holds: the AI writes the query, code runs it on every row and states the numbers.",
        link: page("/#standout"),
      },
      {
        text: "Every AI result is shown with the mark code gave it: verified, no support found, or not checkable.",
      },
      {
        text: "Numbers come only from code; model text uses placeholders.",
      },
      { text: "Each file becomes a Kimball-style cube whose totals tie out.", link: page("/#standout") },
    ],
  },
  {
    title: "Business value",
    covers: "Who uses it and what it saves",
    where: page("/#standout", "Domain packs"),
    evidence: [
      {
        text: "Finance and audit: general ledger journals, e.g. unbalanced entries and post-closing entries.",
      },
      { text: "HR: headcount lists, duplicate IDs, reporting loops." },
      {
        text: "Sales: order lines, e.g. negative quantities, price outliers and weekend orders.",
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
        text: "Home page: what it does, how it compares, samples and recent audits.",
        link: page("/"),
      },
      {
        text: "Live progress streams while an audit runs.",
      },
      {
        text: "Five result panels: Audit, Data Analysis, Ask, Agents, Trust.",
        link: page("/runs/gl-journal"),
      },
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
        text: "Skeptic challenges code's findings; the Ask key fixes its own query from code's error.",
        link: page("/artifacts/technical.html", "Technical Artifact"),
      },
    ],
  },
  {
    title: "Each agent's steps shown, plus an architecture diagram",
    evidence: [
      {
        text: "Agents panel: the agent graph, and each Claude call and Jev request with its badge, band, tokens, cost and time.",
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
        link: page("/"),
      },
    ],
  },
  {
    title: "Kept live with budget saved",
    evidence: [
      { text: "Gateway key budget shown: spent, budget and what is left.", link: page("/") },
      { text: "Per-run caps and a global stop." },
    ],
  },
];
