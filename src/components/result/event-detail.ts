import type { DomainOption } from "@/server/workflows/domain";
import { callDetail, parseCallError, type FeedDetail } from "./feed-detail";
import { asQuestion, type LiveEvent } from "./live-state";
import { usd } from "./types";

/**
 * The detail behind each activity row (feed-detail.ts has the shape): model calls show their reply or error;
 * other events show the facts they carry, where those add something to the one-line text.
 */
type Labels = Record<string, string>;

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const n = (v: unknown) => num(v).toLocaleString("en-US");
const strings = (v: unknown) => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
const tier = (v: unknown) => (v === "fast" || v === "strong" ? v : null);

/** Lists that have items, so an empty list never renders a lonely heading. */
const lists = (...entries: [string, unknown][]) =>
  entries.map(([label, v]) => ({ label, items: strings(v) })).filter((l) => l.items.length > 0);

function modelCall(e: LiveEvent): FeedDetail {
  const u = e.usage;
  return callDetail({
    agent: e.emittedBy,
    model: u?.model ?? null,
    tier: tier(e.data.tier),
    ...(typeof e.data.attempt === "number" ? { attempt: e.data.attempt } : {}),
    tokensIn: num(u?.tokensIn),
    tokensOut: num(u?.tokensOut),
    costUsd: num(u?.costUsd),
    ms: num(u?.ms),
    ok: e.data.ok !== false,
    ...(str(e.data.error) ? { error: str(e.data.error) } : {}),
    ...(e.output ? { output: e.output } : {}),
  });
}

function cube(e: LiveEvent): FeedDetail {
  const built = e.type === "cube.built";
  const facts: [string, string][] = [["Design attempt", n(e.data.attempt)]];
  if (built) facts.push(["Dimensions", n(e.data.dimensions)], ["Measures", n(e.data.measures)]);
  const label = built ? "Notes" : "Why the builder rejected it";
  return { tone: built ? "good" : "warn", facts, lists: lists([label, e.data.problems]) };
}

function finding(e: LiveEvent): FeedDetail {
  const facts: [string, string][] = [];
  if (str(e.data.tool)) facts.push(["Check", str(e.data.tool)]);
  if (e.type === "finding.proposed") {
    facts.push(["Proposed by", e.emittedBy], ["Kind", str(e.data.kind) || "—"]);
    return { tone: "neutral", facts };
  }
  facts.push(["Hits when re-run", n(e.data.hits)]);
  if (str(e.data.reason)) facts.push(["Reason", str(e.data.reason)]);
  return { tone: e.type === "finding.verified" ? "good" : "neutral", facts };
}

const percent = (v: number) => `${Math.round(v * 100)}%`;

/** "Payables — 82% column match" or "HR — 40% column match · needs Employee ID, Hire date". */
export function optionLine(o: DomainOption): string {
  if (o.id === "generic") return `${o.label} — fits any table`;
  const needs = o.runnable ? "" : ` · needs ${o.missing.join(", ")}`;
  return `${o.label} — ${percent(o.signal)} column match${needs}`;
}

/** The paused run's question: the classifier's guess and why, and every domain ranked by column match. */
function needsChoice(e: LiveEvent): FeedDetail | null {
  const q = asQuestion(e.data);
  if (!q) return null;
  return {
    tone: "warn",
    facts: [
      ["Best guess", q.suggestedLabel],
      ["Confidence", percent(q.confidence)],
      ["Spent so far", usd(q.spentUsd)],
    ],
    lists: lists(
      ["Why", q.reasons],
      ["Expected columns not found", q.missing],
      ["Domains by column match", q.options.map(optionLine)],
    ),
  };
}

function finished(e: LiveEvent): FeedDetail | null {
  if (e.data.ok === true) return null;
  const error = parseCallError(str(e.data.error) || "the audit failed");
  return { tone: "bad", facts: [], error, next: "Stopped the audit — the unused budget was released" };
}

const DETAILS: Record<string, (e: LiveEvent, labels: Labels) => FeedDetail | null> = {
  "run.step.finished": modelCall,
  "dataset.profiled": (e) => ({
    tone: "neutral",
    facts: [
      ["Tables", n(e.data.tables)],
      ["Data card", `${n(e.data.cardTokens)} tokens`],
      ["Columns withheld", n(e.data.withheld)],
    ],
  }),
  "semantics.skipped": (e) => ({
    tone: "warn",
    facts: [],
    error: parseCallError(str(e.data.reason) || "no usable reply"),
    next: "The audit goes on with the column types only",
  }),
  "domain.classified": (e, labels) => ({
    tone: "neutral",
    facts: [
      e.data.askUser === true
        ? ["Best guess", labels[str(e.data.suggested)] ?? str(e.data.suggested)]
        : ["Domain", labels[str(e.data.pack)] ?? str(e.data.pack)],
      ["Confidence", num(e.data.confidence).toFixed(2)],
      ["Asks you to confirm", e.data.askUser === true ? "yes" : "no"],
    ],
    lists: lists(["Why", e.data.reasons], ["Expected columns not found", e.data.missing]),
  }),
  "domain.needs_choice": needsChoice,
  "cube.built": cube,
  "cube.rejected": cube,
  "audit.planned": (e) => ({
    tone: "neutral",
    facts: [
      ["Checks", typeof e.data.checks === "number" ? n(e.data.checks) : "—"],
      ["Flagged", typeof e.data.flagged === "number" ? n(e.data.flagged) : "—"],
      ["Extra checks asked for", n(e.data.extraCalls)],
    ],
    lists: lists(["Specialists", e.data.specialists]),
  }),
  "finding.proposed": finding,
  "finding.verified": finding,
  "finding.rejected": finding,
  "report.grounded": (e) => ({
    tone: e.data.ok === true ? "good" : "warn",
    facts: [
      ["Numbers in the summary", n(e.data.numbers)],
      ["Traced to code", n(e.data.traced)],
      ["Draft", num(e.data.round) >= 1 ? "rewrite" : "first"],
    ],
  }),
  "run.finished": finished,
};

/** The detail for an event, or null when the one-line text already says everything. */
export function eventDetail(e: LiveEvent, labels: Labels = {}): FeedDetail | null {
  return DETAILS[e.type]?.(e, labels) ?? null;
}
