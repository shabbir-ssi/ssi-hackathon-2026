/**
 * Home-page copy, limited to what the app actually does (spec §2). Packs and agents are not listed here:
 * those come from the code (src/packs, src/server/workflows/graph.ts).
 */
export const STANDOUT = [
  {
    title: "The AI reads, code verifies",
    body: "An AI analyst reads the file and says what it is and what looks wrong. Code runs a check for each claim it can test and marks every result: verified, no support found, or not checkable.",
  },
  {
    title: "Every check on every column",
    body: "Quality, integrity, structure, relationship, outlier and outcome checks run on every eligible column of every file. A “checks run” card counts what passed, what was flagged and what could not run, with the reason.",
  },
  {
    title: "Three business domains in depth",
    body: "General ledger, sales orders and HR, each with its standard checks and fixed metric formulas. The AI decides the domain; any other file gets the basic checks.",
  },
  {
    title: "Two keys on every answer",
    body: "A metric plan on the data cube and an independent SQL query answer each question. You see whether they agree; an arbiter steps in only when they don't.",
  },
  {
    title: "Modelled like a data warehouse",
    body: "Grain, facts, dimensions and additivity (Kimball). Totals are never added where adding is wrong, such as headcount across months.",
  },
  {
    title: "Honest when it can't answer",
    body: '"Not answerable from this file", "did you mean…", "refused: about one person". Never a confident guess, and no number a model made up.',
  },
  {
    title: "HR without exposing people",
    body: "Impact ratios and the UK gender pay gap measures, groups under 5 people hidden, special-category data never sent to a model, and questions about one person refused.",
  },
  {
    title: "Cents per audit",
    body: "About $0.08 per audit and well under a cent per question, with real costs read from the AI gateway. Samples and repeat questions cost nothing.",
  },
] as const;

export type Support = "yes" | "partly" | "no";

export const COMPARISON: {
  capability: string;
  twoKey: string;
  assistant: [Support, string];
  copilot: [Support, string];
}[] = [
  {
    capability: "Every number computed by code",
    twoKey: "Always, enforced",
    assistant: ["partly", "When it chooses to"],
    copilot: ["partly", "Partly"],
  },
  {
    capability: "Each answer computed two independent ways",
    twoKey: "Yes",
    assistant: ["no", "No"],
    copilot: ["no", "No"],
  },
  {
    capability: "Each AI claim shown with the mark code gave it",
    twoKey: "Yes",
    assistant: ["no", "No"],
    copilot: ["no", "No"],
  },
  {
    capability: "Domain-standard checks (balanced journals, negative quantities, impact ratio)",
    twoKey: "Built in",
    assistant: ["partly", "Ad hoc"],
    copilot: ["no", "No"],
  },
  {
    capability: "Additivity enforced (no summing headcount over time)",
    twoKey: "Yes",
    assistant: ["no", "No"],
    copilot: ["no", "No"],
  },
  {
    capability: "Line- and column-level provenance for every finding",
    twoKey: "Yes",
    assistant: ["partly", "If asked"],
    copilot: ["partly", "Partly"],
  },
  {
    capability: "Personal data masked before any model sees it",
    twoKey: "Yes",
    assistant: ["no", "No"],
    copilot: ["no", "No"],
  },
];

export const STANDARDS = [
  "NIST StRD certified datasets (statistics accuracy)",
  "Kimball dimensional modelling · SQL GROUPING SETS",
  "ISO 30414 human-capital metrics · 29 CFR 1607.4 four-fifths rule",
  "UK Gender Pay Gap regulations (six measures)",
  "GDPR Article 9 special-category data · ICO small-group suppression (k = 5)",
  "OWASP: file upload, CSV injection, prompt injection (LLM01)",
  "Methods: modified z-score, Tukey fences, Mann-Kendall, Theil–Sen, Pettitt, OLS (QR), Spearman with Benjamini–Hochberg, Fisher's exact, Benford",
];
