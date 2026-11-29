import { eventDetail } from "./event-detail";
import { BAND_LABEL, escalated, stepOfEvent, system1Facts, whoOfEvent, type Who } from "./badges";
import { failureText } from "./failure-text";
import { failedShort, modelName, TIER_MODEL, type FeedDetail } from "./feed-detail";
import { STAGES, type LiveEvent, type LiveState, type Stage } from "./live-state";
import { stepName, triggerText } from "./step-names";
import { seconds, usd } from "./types";

export { modelName };

/**
 * Plain-language text for the live view: one feed line per event and the "now" sentence for the running
 * stage. Numbers are copied or counted from event data; nothing is estimated.
 */
export type FeedTone = "neutral" | "model" | "good" | "warn" | "bad";
export type FeedIcon =
  "call" | "data" | "cube" | "plan" | "finding" | "check" | "cross" | "flag" | "done" | "pause";

export interface FeedItem {
  seq: number;
  timestamp: string;
  icon: FeedIcon;
  tone: FeedTone;
  text: string;
  /** Who did the step (AC-58): System 1, Haiku, Sonnet or code. */
  who: Who;
  /** What the row shows when opened (null: the line says it all). */
  detail: FeedDetail | null;
}

/** The model a stage runs on: the one it last called, else its tier's default family. */
export function stageModel(stage: Stage, state: LiveState): string | null {
  const used = state.nodes[stage.id]?.model;
  if (used) return modelName(used);
  return stage.tier ? TIER_MODEL[stage.tier] : null;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const count = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
const humanize = (id: string) => {
  const words = id.replaceAll("_", " ").trim();
  return words ? `${words[0]?.toUpperCase()}${words.slice(1)}` : "a check";
};
const titleOf = (data: Record<string, unknown>) =>
  str(data.title) || humanize(str(data.tool) || str(data.kind));

type Line = Omit<FeedItem, "seq" | "timestamp" | "detail" | "who">;
type Labels = Record<string, string>;
const packName = (id: unknown, labels: Labels) => labels[str(id)] ?? humanize(str(id));

/** Usage figures for a call line: failed attempts cost money too, so they show them the same way. */
function usageParts(e: LiveEvent): string[] {
  const u = e.usage;
  if (!u) return [];
  return [modelName(u.model), count(u.tokensIn + u.tokensOut, "token"), usd(u.costUsd), seconds(u.ms)];
}

function callLine(e: LiveEvent): Line {
  const who = stepName(e.emittedBy);
  const parts = [who, ...usageParts(e)].join(" · ");
  if (e.data.ok === false) {
    const attempt = typeof e.data.attempt === "number" ? { attempt: e.data.attempt } : {};
    const tier = e.data.tier === "fast" || e.data.tier === "strong" ? e.data.tier : null;
    const failed = failedShort({ agent: e.emittedBy, tier, error: str(e.data.error), ...attempt });
    return { icon: "flag", tone: "warn", text: `${parts} · ${failed}` };
  }
  if (!e.usage) return { icon: "call", tone: "model", text: `${who} replied` };
  const step = stepOfEvent(e);
  if (step && escalated(step)) return { icon: "call", tone: "warn", text: `${parts} · escalated to Sonnet` };
  return { icon: "call", tone: "model", text: parts };
}

/** A System 1 judgement: its job, band, and whether Claude answered the typed question instead of Jev. */
function system1Line(e: LiveEvent): Line {
  const job = str(e.data.job) || e.emittedBy.replace(/^system1:?/, "");
  const { band, byClaude, subject, trigger } = system1Facts(e.data);
  const name = stepName(job ? `system1:${job}` : "system1", subject);
  if (e.type === "system1.fallback") {
    const why = triggerText(trigger);
    return { icon: "flag", tone: "warn", text: `${name} · ${why ? `${why}, so ` : ""}Claude answers` };
  }
  const bandText = band ? ` · ${BAND_LABEL[band] ?? band}` : "";
  return {
    icon: "data",
    tone: "neutral",
    text: `${name}${bandText}${byClaude ? " · answered by Claude" : ""}`,
  };
}

function cubeLine(e: LiveEvent): Line {
  const name = str(e.data.name);
  if (e.type === "cube.built") {
    const dims = num(e.data.dimensions);
    const shape = dims ? ` — ${count(dims, "dimension")}, ${count(num(e.data.measures), "measure")}` : "";
    return { icon: "cube", tone: "good", text: `Cube ${name ? `${name} ` : ""}built and tied out${shape}` };
  }
  const problems = Array.isArray(e.data.problems) ? e.data.problems.map(String) : [];
  const more = problems.length > 1 ? ` (+${problems.length - 1} more)` : "";
  const why = problems[0] ? ` — ${problems[0]}${more}` : "";
  const which = name ? ` (${name})` : "";
  return { icon: "cross", tone: "warn", text: `Cube design ${num(e.data.attempt)}${which} rejected${why}` };
}

function plannedLine(e: LiveEvent): Line {
  const specialists = Array.isArray(e.data.specialists) ? e.data.specialists.length : 0;
  const crew = count(specialists, "specialist");
  if (typeof e.data.checks !== "number")
    return { icon: "plan", tone: "neutral", text: `Plan ready for ${crew}` };
  const flagged = typeof e.data.flagged === "number" ? ` · ${e.data.flagged} flagged` : "";
  return {
    icon: "plan",
    tone: "neutral",
    text: `Planned and ran ${count(e.data.checks, "check")} for ${crew}${flagged}`,
  };
}

function findingLine(e: LiveEvent): Line {
  const title = titleOf(e.data);
  if (e.type === "finding.proposed")
    return { icon: "finding", tone: "neutral", text: `Proposed by the ${e.emittedBy}: ${title}` };
  if (e.type === "finding.verified")
    return { icon: "check", tone: "good", text: `Verified: ${title} (${count(num(e.data.hits), "hit")})` };
  const reason = str(e.data.reason);
  return { icon: "cross", tone: "neutral", text: `Rejected: ${title}${reason ? ` — ${reason}` : ""}` };
}

function groundedLine(e: LiveEvent): Line {
  const numbers = num(e.data.numbers);
  const traced = num(e.data.traced);
  if (e.data.ok === true)
    return {
      icon: "check",
      tone: "good",
      text: `Summary checked — ${traced} of ${count(numbers, "number")} traced to code`,
    };
  return {
    icon: "flag",
    tone: "warn",
    text: `${count(numbers - traced, "number")} in the summary could not be traced — ${num(e.data.round) >= 1 ? "summary withheld" : "asking for a rewrite"}`,
  };
}

function finishedLine(e: LiveEvent): Line {
  if (e.data.ok === true) return { icon: "done", tone: "good", text: "Audit finished" };
  return {
    icon: "flag",
    tone: "bad",
    text: `Audit stopped: ${failureText(str(e.data.error) || "the audit failed").summary}`,
  };
}

const LINES: Record<string, (e: LiveEvent, labels: Labels) => Line> = {
  "run.step.finished": callLine,
  "system1.judged": system1Line,
  "system1.fallback": system1Line,
  "dataset.profiled": (e) => ({
    icon: "data",
    tone: "neutral",
    text: `Profiled ${count(num(e.data.tables), "table")} — data card ${count(num(e.data.cardTokens), "token")}${num(e.data.withheld) ? `, ${count(num(e.data.withheld), "column")} withheld` : ""}`,
  }),
  "semantics.skipped": () => ({
    icon: "flag",
    tone: "warn",
    text: "Column meanings skipped — the audit continues on the column types",
  }),
  "domain.classified": (e, labels) => ({
    icon: "data",
    tone: "neutral",
    text: `First pick: ${packName(e.data.pack, labels)} (${num(e.data.confidence).toFixed(2)}); the AI analyst decides`,
  }),
  "cube.built": cubeLine,
  "cube.rejected": cubeLine,
  "audit.planned": plannedLine,
  "finding.proposed": findingLine,
  "finding.verified": findingLine,
  "finding.rejected": findingLine,
  "report.grounded": groundedLine,
  "run.finished": finishedLine,
};

/** One feed line for an event, or null for a type the live view does not show. */
export function feedItem(event: LiveEvent, packLabels: Labels = {}): FeedItem | null {
  const line = LINES[event.type];
  if (!line) return null;
  const detail = eventDetail(event, packLabels);
  const who = whoOfEvent(event);
  return { seq: event.seq, timestamp: event.timestamp, ...line(event, packLabels), who, detail };
}

const DOING: Record<string, string> = {
  parse: "is reading your file",
  semantic_typer: "is working out what each column means",
  profile: "is profiling every column and writing the data card",
  domain_classifier: "is deciding what kind of data this is",
  cube_architect: "is designing the data cube",
  cube_builder: "is building the cube and tying it out to the source",
  tools: "are running every check",
  ai_analyst: "is reading the data and saying what looks wrong",
  verifier: "is re-running each proposed finding to verify it",
  specialist: "are explaining the verified findings",
  skeptic: "is challenging the verified findings",
  reporter: "is writing the summary",
  grounding: "is tracing every number in the summary back to code",
};

/** "Cube architect (Claude Sonnet) is designing the data cube". */
export function nowSentence(stage: Stage, state: LiveState): string {
  const model = stageModel(stage, state);
  const who = model ? `${stage.label} (${model})` : stage.label;
  return `${who} ${DOING[stage.id] ?? "is working"}`;
}

/** The one line screen readers hear: it changes only when the stage or the outcome changes. */
export function liveSummary(state: LiveState, active: number): string {
  if (state.outcome.kind === "done") return "Audit complete. Opening the result.";
  if (state.outcome.kind === "failed") return `Audit stopped: ${failureText(state.outcome.message).summary}`;
  const stage = STAGES[active];
  if (!stage) return "All stages done. Saving the result.";
  return `Stage ${active + 1} of ${STAGES.length}: ${nowSentence(stage, state)}.`;
}

/** m:ss for the live clocks. */
export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
