import type { OutputPreview } from "@/server/stream/output-preview";
import type { DomainQuestion } from "@/server/workflows/domain";
import { NODES, type GraphNode } from "@/server/workflows/graph";
import { shortLabel } from "./flow-data";

/**
 * The live audit, rebuilt from its streamed step events (pure: no React, no clock). Each event moves the
 * pipeline forward: it touches a node of the audit graph (graph.ts) and may complete it. The node after the
 * last completed one is the one running. Every number here is counted by code from event data.
 */
export interface LiveUsage {
  model: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  ms: number;
}

export interface LiveEvent {
  seq: number;
  type: string;
  emittedBy: string;
  timestamp: string;
  data: Record<string, unknown>;
  usage?: LiveUsage;
  /** A model call's validated output, capped by the server (step-event.ts). */
  output?: OutputPreview;
}

/**
 * "skipped": an agent the run did not need; "bypassed": an agent that gave up and the run went on without it;
 * "waiting": a stage on hold until the user picks the kind of data (the run paused, §9 #38).
 */
export type StageStatus =
  "pending" | "running" | "done" | "retried" | "failed" | "skipped" | "bypassed" | "waiting";

export interface Stage {
  id: string;
  label: string;
  kind: GraphNode["kind"];
  tier: GraphNode["model"] | null;
}

export const STAGES: Stage[] = NODES.filter((n) => n.flow === "audit").map((n) => ({
  id: n.id,
  label: shortLabel(n.label),
  kind: n.kind,
  tier: n.model ?? null,
}));

const INDEX = new Map(STAGES.map((s, i) => [s.id, i]));

export interface NodeTally {
  calls: number;
  done: boolean;
  retried: boolean;
  bypassed: boolean;
  model: string | null;
}

export interface Counters {
  calls: number;
  tokens: number;
  costUsd: number;
  proposed: number;
  verified: number;
  rejected: number;
  checks: number | null;
  specialists: number | null;
}

/** "paused": the run stopped after the domain classifier to ask which kind of data this is. */
export type Outcome =
  | { kind: "running" }
  | { kind: "done"; at: string }
  | { kind: "paused"; at: string }
  | { kind: "failed"; at: string; message: string };

export interface LiveState {
  lastSeq: number;
  /** The furthest stage any event has reached. */
  cursor: number;
  nodes: Record<string, NodeTally>;
  /** When the running stage started (the timestamp of the event that made it current). */
  activeSince: string | null;
  cubeRejects: number;
  counters: Counters;
  facts: Record<string, string>;
  outcome: Outcome;
  failedAt: number | null;
  /** What a paused run asks (from `domain.needs_choice`). */
  question: DomainQuestion | null;
}

const tally = (): NodeTally => ({ calls: 0, done: false, retried: false, bypassed: false, model: null });
const nodeOf = (s: LiveState, id: string): NodeTally => (s.nodes[id] ??= tally());

/** Before any event: the file was parsed in the browser, so the semantic typer is the first stage running. */
export function initialState(): LiveState {
  const nodes = Object.fromEntries(STAGES.map((s) => [s.id, tally()]));
  nodes.parse = { ...tally(), done: true };
  return {
    lastSeq: -1,
    cursor: 0,
    nodes,
    activeSince: null,
    cubeRejects: 0,
    counters: {
      calls: 0,
      tokens: 0,
      costUsd: 0,
      proposed: 0,
      verified: 0,
      rejected: 0,
      checks: null,
      specialists: null,
    },
    facts: {},
    outcome: { kind: "running" },
    failedAt: null,
    question: null,
  };
}

function clone(state: LiveState): LiveState {
  const nodes = Object.fromEntries(Object.entries(state.nodes).map(([k, v]) => [k, { ...v }]));
  return { ...state, nodes, counters: { ...state.counters }, facts: { ...state.facts } };
}

/** The stage running now, or -1 once the run has ended (or every stage is done and the result is saving). */
export function activeIndex(state: LiveState): number {
  if (state.outcome.kind !== "running") return -1;
  const at = STAGES[state.cursor];
  const next = at && state.nodes[at.id]?.done ? state.cursor + 1 : state.cursor;
  return next < STAGES.length ? next : -1;
}

/** Records that an event reached a stage, and optionally completed it. */
function touch(s: LiveState, id: string, at: string, complete: boolean): void {
  const index = INDEX.get(id);
  const node = s.nodes[id];
  if (index === undefined || !node) return;
  const before = activeIndex(s);
  if (index > s.cursor) s.cursor = index;
  if (complete) node.done = true;
  if (activeIndex(s) !== before) s.activeSince = at;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const plural = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

function onModelCall(s: LiveState, e: LiveEvent): void {
  const node = s.nodes[e.emittedBy];
  s.counters.calls += 1;
  if (e.usage) {
    s.counters.tokens += num(e.usage.tokensIn) + num(e.usage.tokensOut);
    s.counters.costUsd += num(e.usage.costUsd);
  }
  if (!node) return;
  node.calls += 1;
  node.model = e.usage?.model ?? node.model;
  const ok = e.data.ok !== false;
  if (!ok) node.retried = true;
  // Specialists run in parallel, so one reply does not finish the stage; their proposals do.
  touch(s, e.emittedBy, e.timestamp, ok && e.emittedBy !== "specialist");
}

function onCube(s: LiveState, e: LiveEvent): void {
  if (e.type === "cube.rejected") {
    s.cubeRejects += 1;
    nodeOf(s, "cube_architect").retried = true;
    nodeOf(s, "cube_builder").retried = true;
    touch(s, "cube_builder", e.timestamp, false);
    s.facts.cube_builder = `${s.cubeRejects} rejected`;
    return;
  }
  touch(s, "cube_builder", e.timestamp, true);
  s.facts.cube_builder = "Ties out";
}

function onPlanned(s: LiveState, e: LiveEvent): void {
  const specialists = Array.isArray(e.data.specialists) ? e.data.specialists.length : 0;
  s.counters.specialists = specialists;
  if (typeof e.data.checks === "number") s.counters.checks = e.data.checks;
  touch(s, "orchestrator", e.timestamp, true);
  touch(s, "tools", e.timestamp, true);
  if (s.counters.checks !== null) s.facts.tools = plural(s.counters.checks, "check");
}

function onFinding(s: LiveState, e: LiveEvent): void {
  if (e.type === "finding.proposed") {
    s.counters.proposed += 1;
    touch(s, "specialist", e.timestamp, true);
    s.facts.specialist = `${s.counters.proposed} proposed`;
    return;
  }
  if (e.type === "finding.verified") s.counters.verified += 1;
  else s.counters.rejected += 1;
  touch(s, "verifier", e.timestamp, true);
  s.facts.verifier = `${s.counters.verified} kept`;
}

/** A first draft with untraceable numbers sends the run back to the reporter for one rewrite. */
function onGrounded(s: LiveState, e: LiveEvent): void {
  const ok = e.data.ok === true;
  s.facts.grounding = `${num(e.data.traced)}/${num(e.data.numbers)} traced`;
  if (ok || num(e.data.round) >= 1) {
    if (!ok) nodeOf(s, "grounding").retried = true;
    touch(s, "grounding", e.timestamp, true);
    return;
  }
  nodeOf(s, "reporter").retried = true;
  nodeOf(s, "grounding").retried = true;
  nodeOf(s, "reporter").done = false;
  nodeOf(s, "grounding").done = false;
  s.cursor = INDEX.get("reporter") ?? s.cursor;
  s.activeSince = e.timestamp;
}

/** The question a paused run asks, from event data written by our own server (a light shape check). */
export function asQuestion(data: Record<string, unknown>): DomainQuestion | null {
  const ok = typeof data.suggested === "string" && Array.isArray(data.options) && Array.isArray(data.reasons);
  return ok ? (data as unknown as DomainQuestion) : null;
}

/** The run stopped after the domain classifier to ask: later stages wait, nothing more is spent. */
function onNeedsChoice(s: LiveState, e: LiveEvent): void {
  s.question = asQuestion(e.data);
  touch(s, "domain_classifier", e.timestamp, true);
  s.outcome = { kind: "paused", at: e.timestamp };
}

function onFinished(s: LiveState, e: LiveEvent): void {
  if (e.data.needsDomain === true) {
    s.outcome = { kind: "paused", at: e.timestamp };
    return;
  }
  if (e.data.ok === true) {
    s.cursor = STAGES.length;
    s.outcome = { kind: "done", at: e.timestamp };
    return;
  }
  const running = activeIndex(s);
  s.failedAt = running === -1 ? s.cursor : running;
  const message = typeof e.data.error === "string" && e.data.error ? e.data.error : "the audit failed";
  s.outcome = { kind: "failed", at: e.timestamp, message };
}

const HANDLERS: Record<string, (s: LiveState, e: LiveEvent) => void> = {
  "run.step.finished": onModelCall,
  "dataset.profiled": (s, e) => {
    s.facts.profile = plural(num(e.data.tables), "table");
    touch(s, "profile", e.timestamp, true);
  },
  "semantics.skipped": (s, e) => {
    nodeOf(s, "semantic_typer").bypassed = true;
    touch(s, "semantic_typer", e.timestamp, true);
  },
  "domain.classified": (s, e) => touch(s, "domain_classifier", e.timestamp, true),
  "domain.overridden": (s, e) => touch(s, "domain_classifier", e.timestamp, true),
  "domain.needs_choice": onNeedsChoice,
  "cube.built": onCube,
  "cube.rejected": onCube,
  "audit.planned": onPlanned,
  "finding.proposed": onFinding,
  "finding.verified": onFinding,
  "finding.rejected": onFinding,
  "report.grounded": onGrounded,
  "run.finished": onFinished,
};

/** The event types the live view listens for (EventSource needs each named event). */
export const LIVE_EVENT_TYPES = Object.keys(HANDLERS);

/** Applies one event. Replays (seq already seen, e.g. after a reconnect) and unknown types change nothing. */
export function applyEvent(state: LiveState, event: LiveEvent): LiveState {
  if (event.seq <= state.lastSeq) return state;
  const handler = HANDLERS[event.type];
  const next = clone(state);
  next.lastSeq = event.seq;
  if (next.activeSince === null) next.activeSince = event.timestamp;
  if (handler && next.outcome.kind === "running") handler(next, event);
  return next;
}

/**
 * The state as the page should show it when the server already knows the run failed (the page was reloaded
 * or refreshed after the failure): if the stream has not delivered run.finished, apply it from the server.
 */
export function withFailure(state: LiveState, message: string | undefined, at: string): LiveState {
  if (message === undefined || state.outcome.kind !== "running") return state;
  const end = { seq: state.lastSeq + 1, type: "run.finished", emittedBy: "workflow", timestamp: at };
  return applyEvent(state, { ...end, data: { ok: false, error: message } });
}

/** The same for a run the server already shows as paused for the user's choice of domain. */
export function withPause(state: LiveState, question: DomainQuestion | undefined, at: string): LiveState {
  if (question === undefined || state.outcome.kind !== "running") return state;
  const pause = { seq: state.lastSeq + 1, type: "domain.needs_choice", emittedBy: "workflow", timestamp: at };
  return applyEvent(state, { ...pause, data: { ...question } });
}

function pastStatus(state: LiveState, stage: Stage, node: NodeTally): StageStatus {
  if (node.bypassed) return "bypassed";
  if (stage.kind === "agent" && node.calls === 0) return "skipped";
  if (stage.id === "cube_builder" && !node.done && state.cubeRejects > 0) return "failed";
  return node.retried ? "retried" : "done";
}

/** Each stage's status, in pipeline order. */
export function stageStatuses(state: LiveState): StageStatus[] {
  const active = activeIndex(state);
  return STAGES.map((stage, i) => {
    const node = state.nodes[stage.id] ?? tally();
    if (state.failedAt === i) return "failed";
    if (node.done || i < state.cursor) return pastStatus(state, stage, node);
    if (state.outcome.kind === "paused") return "waiting";
    return i === active ? "running" : "pending";
  });
}
