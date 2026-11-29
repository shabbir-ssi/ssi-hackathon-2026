/**
 * Every tooltip on the result screen and the live audit view, in one place. Keyed by a stable id, never by the
 * visible label, so a heading can be renamed without touching its tooltip. Each text is one line of plain
 * English that says what the user is looking at. `TIP_TOPICS` names each one for the trigger's accessible
 * name ("About …").
 */
export const TIPS = {
  // Heading and summary strip
  resultHeading: "The main result of this audit in one line, written by the AI from numbers code computed.",
  domainChip:
    "The kind of data the AI decided this file holds, with its reasons and the columns it recognised.",
  domainFirstPick: "The quick first guess at the domain, how sure it was, and whether the AI analyst agreed.",
  writtenSummary:
    "The AI's written summary of this audit. Every number in it comes from code, and sentences are fact-checked.",
  highSeverity: "How many confirmed problems are high severity, out of every problem code confirmed.",
  topFindings: "The most serious problems code confirmed, with how many rows each one touches.",
  aiUnticked:
    "Things the AI noticed that code could not confirm. They are shown, but never counted as problems.",
  numbersTraced: "How many numbers in the written summary match a value that code computed.",
  timeAndCost: "How long the whole audit took, what the AI calls cost, and how much text they used.",

  // Tabs
  tabAudit: "Audit: what the AI read in the file, what code confirmed or turned down, and every check run.",
  tabDataAnalysis: "Data Analysis: a picture of the file built by code, from its columns to a summary table.",
  tabAsk: "Ask: ask a question in plain words and get an answer worked out two separate ways.",
  tabAgents: "Agents: which AI agents and code steps ran, in what order, and what each one cost.",
  tabTrust:
    "Trust: the methods, safety rules, tests and limits behind this result, and what each AI receives.",

  // Audit tab
  aiReading:
    "Everything the AI said about this file, in its own words, each marked with what code could confirm.",
  verifiedFindings:
    "Problems code re-ran and confirmed, with where they are, what they mean and a suggested fix.",
  skepticVotes: "How the Skeptic's quick votes went on each problem, and when a stronger model broke a tie.",
  rejectedFindings:
    "Problems code found that the Skeptic, a second AI reviewer, turned down as expected for this data, with the reason.",
  checksRun: "Every check code ran on this file: what passed, what it flagged, and what it could not run.",
  aiAnalysisPoints: "What the AI analyst reads in this file. Every number in it is a fact code computed.",
  aiInsights:
    "What the AI analyst thinks matters most here, each resting on facts code computed from the file.",
  aiTrends: "How values move month by month, or patterns when the file has no dates. Facts computed by code.",

  // Data Analysis tab
  rows: "How many data rows the file has, not counting the header row.",
  columnCount: "How many columns the file has, grouped by the kind of value each one holds.",
  emptyCells: "How many cells in the whole file are blank.",
  relatedPairs: "How many pairs of number columns tend to rise or fall together.",
  analysisNarrative: "A short written reading of the file by the AI, using only numbers that code computed.",
  columns:
    "One line per column: its type, how many different values, its range, middle value and most common values.",
  columnReading: "What System 1 decided each column holds and its role, with a chip when it was unsure.",
  relationships:
    "Pairs of number columns that move together most strongly. Nearer 1 or -1 means a stronger link.",
  outcomeRates:
    "How often the outcome happens in each group, with its likely range. This shows links, not causes.",
  dataCube:
    "Summary tables the AI designed and code checked, each on its own subject, so totals by any grouping add up.",
  cubeTable: "One summary table: what a row stands for, how it groups, what it totals, and a sample.",
  cubeGroupings:
    "The groupings code worked out ahead; Ask can also group this cube by any of its dimensions.",
  cubeMeasures:
    "What the cube totals. Sums and counts add up across groups; averages and distinct counts are rebuilt per group.",
  cubeRejected: "Designs that still failed code's checks after one redo, and why. The other cubes stand.",

  // Ask tab
  askInput:
    "Type a question about this file. Code works out the answer; the AI only helps read the question.",
  askSuggestions:
    "Three questions the AI analyst wrote for this file, answerable from its own columns. Tap one to ask it.",
  askFailed: "This question got no answer. The reason is shown; you can ask it again or reword it.",
  freshAudit: "Audit the same stored file again from scratch. It uses one of today's five audits.",
  answerCard: "One answer with its proof: how it was checked, the result, and how it was worked out.",
  askVerdict:
    "Whether two separate methods reached the same answer. Two agreeing methods give the strongest answer.",
  bothKeys: "The two separate ways the answer was worked out, side by side, and whether they agree.",
  routeChip:
    "How the question was first sorted: sent straight to both methods, or checked again before answering.",
  answerDecision:
    "Who settled this answer when the two methods did not simply agree, and the reason they gave.",
  askWorking:
    "The fixed formula used, how many rows it read, and what the answer cost in AI calls, money and time.",

  // Agents tab
  auditFlow: "Every step of this audit from start to end. Hover over or tap a step to see its details.",
  steps: "Each AI call in this run with who answered, its size, cost and time. Open one for the full detail.",
  bandLegend: "What each System 1 chip means: act when Jev was sure, review or hand off when it was not.",
  claudeCalls: "How many times this audit asked a Claude model something.",
  jevRequests: "How many quick typed questions Jev answered for this audit, and what they cost in total.",
  inputTokens: "How much text was sent to the AI models, counted in tokens, which are word pieces.",
  outputTokens: "How much text the AI models wrote back, counted in tokens, which are word pieces.",
  auditCost: "What the AI calls for this audit cost in US dollars. Every audit has a firm spending limit.",
  costByAgent: "Each agent's share of this audit's AI cost as a bar, with Jev's requests summed as one line.",
  aiBudget: "How much of this app's shared AI budget has been spent so far, and how much is left.",

  // Trust tab
  trustProcessors: "Exactly what each outside AI service is sent about your file. Your rows are never sent.",
  processorClaude:
    "What Claude receives: a summary of the file, a few masked values per column and small summary tables.",
  processorJev:
    "What Jev receives: column names and types, a few masked values, computed facts and your question.",
  trustMethods: "The formulas, checks and limits code used, so you can see how each result was reached.",
  packMetrics: "Fixed formulas for this kind of data, with the values code computed from your file.",
  checksByTool:
    "For each kind of check: how many were planned, how many flagged something, and how many could not run.",
  checksList: "The individual checks shown here, and how many rows each one flagged.",
  rules: "The rule each kind of check follows, including the limit it uses to flag a value.",
  trustGuardrails: "The safety rules that applied to this audit, and what each one did.",
  trustEvals: "The automatic tests that must pass before every release, and the scale used to rate problems.",
  evalsGate: "Test suites that run before every release. A release is blocked if any one of them fails.",
  severityRubric: "How a confirmed problem gets its severity, from critical down to a simple observation.",
  trustLimits: "What this result cannot tell you, stated plainly.",

  // Live audit view
  liveNow: "What the audit is doing right now, who is doing it, and how long this stage has taken.",
  liveTracker:
    "The audit's stages in order: which are finished, which is running, and which are still to come.",
  liveUsage: "The AI calls, tokens and cost this audit has used so far, counted as they happen.",
  liveReview:
    "How the review is going: checks run so far, and problems suggested, confirmed and turned down.",
  liveActivity: "Every event of this audit as it happens, newest first. Open a row to see its detail.",
} as const satisfies Record<string, string>;

export type TipId = keyof typeof TIPS;

export const TIP_TOPICS: Record<TipId, string> = {
  resultHeading: "the result",
  domainChip: "the domain",
  domainFirstPick: "the first pick",
  writtenSummary: "the written summary",
  highSeverity: "high severity",
  topFindings: "top findings",
  aiUnticked: "AI results without a tick",
  numbersTraced: "numbers traced to code",
  timeAndCost: "time and AI cost",
  tabAudit: "the Audit tab",
  tabDataAnalysis: "the Data Analysis tab",
  tabAsk: "the Ask tab",
  tabAgents: "the Agents tab",
  tabTrust: "the Trust tab",
  aiReading: "the AI's reading",
  verifiedFindings: "verified findings",
  skepticVotes: "the Skeptic's votes",
  rejectedFindings: "rejected findings",
  checksRun: "checks run",
  aiAnalysisPoints: "the AI's analysis",
  aiInsights: "the AI's insights",
  aiTrends: "the data trends",
  rows: "rows",
  columnCount: "column count",
  emptyCells: "empty cells",
  relatedPairs: "related pairs",
  analysisNarrative: "the analysis narrative",
  columns: "the column table",
  columnReading: "the System 1 reading",
  relationships: "relationships",
  outcomeRates: "outcome rates",
  dataCube: "the data cubes",
  cubeTable: "this cube",
  cubeGroupings: "the cube's groupings",
  cubeMeasures: "the cube's measures",
  cubeRejected: "dropped cube designs",
  askInput: "asking a question",
  askSuggestions: "the suggested questions",
  askFailed: "an unanswered question",
  freshAudit: "running a fresh audit",
  answerCard: "this answer",
  askVerdict: "the verdict",
  bothKeys: "the two keys",
  routeChip: "the route",
  answerDecision: "who decided",
  askWorking: "how it was worked out",
  auditFlow: "how this audit ran",
  steps: "steps in this run",
  bandLegend: "the System 1 chips",
  claudeCalls: "Claude calls",
  jevRequests: "Jev requests",
  inputTokens: "input tokens",
  outputTokens: "output tokens",
  auditCost: "the cost of this audit",
  costByAgent: "cost by agent",
  aiBudget: "the AI budget",
  trustProcessors: "what each AI receives",
  processorClaude: "what Claude receives",
  processorJev: "what Jev receives",
  trustMethods: "methods and thresholds",
  packMetrics: "the metrics",
  checksByTool: "checks by tool",
  checksList: "the check list",
  rules: "rules and thresholds",
  trustGuardrails: "guardrails",
  trustEvals: "eval results",
  evalsGate: "the release tests",
  severityRubric: "the severity rubric",
  trustLimits: "limits",
  liveNow: "what is happening now",
  liveTracker: "the pipeline",
  liveUsage: "AI usage so far",
  liveReview: "the review so far",
  liveActivity: "the activity feed",
};

/** The result tabs' tooltips, keyed by the tab's stable id (not its label). */
export const TAB_TIPS: Record<string, TipId> = {
  findings: "tabAudit",
  audit: "tabAudit",
  analysis: "tabDataAnalysis",
  ask: "tabAsk",
  agents: "tabAgents",
  trust: "tabTrust",
};
