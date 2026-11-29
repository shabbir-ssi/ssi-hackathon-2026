import type { S1Judgement } from "@/server/system1/types";
import { stepBand } from "./badges";
import { jobOf } from "./step-names";
import type { StepRow } from "./types";

/**
 * System 1's judgements (spec §5.10) read for the result screen: the steps they belong to, each column's reading,
 * the first pick, the injection screen and the claim check. Pure: everything is copied or counted from the
 * stored judgements; a probability is never shown as a figure in prose (§0), only as a band.
 */
type Judgement = Pick<S1Judgement, "job" | "subject" | "answer" | "probability" | "band" | "source" | "ms">;

/** `amount.measures` → `amount`; an injection or other subject stays as it is (§9 #49). */
export const columnOf = (j: Pick<Judgement, "job" | "subject">) =>
  j.job === "column" ? j.subject.slice(0, Math.max(0, j.subject.lastIndexOf("."))) : j.subject;

const readingOf = (subject: string) => subject.slice(subject.lastIndexOf(".") + 1);

/** The step (request) a judgement came from: the injection screen rides in the column request. */
const stepJob = (job: string) => (job === "injection" ? "column" : job);

interface Group {
  job: string;
  subject: string;
  ms: Set<number>;
  items: Judgement[];
}

/** Consecutive judgements of one request, in the order they were stored. */
export function requestGroups(judgements: readonly Judgement[]): Group[] {
  const groups: Group[] = [];
  for (const j of judgements) {
    const job = stepJob(j.job);
    const subject = columnOf(j);
    const last = groups.at(-1);
    if (last && last.job === job && last.subject === subject) {
      last.items.push(j);
      last.ms.add(j.ms);
    } else groups.push({ job, subject, ms: new Set([j.ms]), items: [j] });
  }
  return groups;
}

function claim(groups: Group[], used: Set<Group>, step: StepRow): Group | undefined {
  const job = jobOf(step.agent);
  const open = groups.filter((g) => g.job === job && !used.has(g));
  const pick = open.find((g) => (step.subject ? g.subject === step.subject : g.ms.has(step.ms))) ?? open[0];
  if (pick) used.add(pick);
  return pick;
}

/**
 * Each System 1 request step with its subject and band filled from the run's judgements, for results stored
 * before step rows carried a subject (the committed samples). Fallback rows and other steps pass through.
 */
export function withSubjects(steps: readonly StepRow[], judgements: readonly Judgement[]): StepRow[] {
  const groups = requestGroups(judgements);
  const used = new Set<Group>();
  return steps.map((step) => {
    if (step.type !== "system1.judged" || !jobOf(step.agent)) return step;
    const group = claim(groups, used, step);
    if (!group) return step;
    const byClaude = group.items.some((j) => j.source === "claude");
    const band = stepBand(
      group.items.map((j) => j.band),
      byClaude,
    );
    return { ...step, subject: step.subject ?? group.subject, byClaude, ...(band ? { band } : {}) };
  });
}

export interface ColumnReading {
  /** What the column holds (`measures`), e.g. "currency". */
  measures?: string;
  /** The pack role Jev or Claude named, e.g. "posting date". */
  role?: string;
  /** General roles read as yes: outcome, protected, entity id, ordinal scale, tenure. */
  general: string[];
  /** The least certain band among the column's readings. */
  band?: string;
  byClaude: boolean;
}

const GENERAL = ["outcome", "protected", "entity_id", "ordinal_scale", "tenure"];
const words = (s: string) => s.replaceAll("_", " ");

function readColumn(items: Judgement[]): ColumnReading {
  const latest = new Map(items.map((j) => [readingOf(j.subject), j]));
  const answer = (id: string) => latest.get(id)?.answer;
  const role = answer("role");
  const measures = answer("measures");
  const byClaude = items.some((j) => j.source === "claude");
  const band = stepBand(
    [...latest.values()].map((j) => j.band),
    byClaude,
  );
  return {
    ...(typeof measures === "string" ? { measures: words(measures) } : {}),
    ...(typeof role === "string" && answer("has_role") !== false ? { role: words(role) } : {}),
    general: GENERAL.filter((g) => answer(g) === true).map(words),
    ...(band ? { band } : {}),
    byClaude,
  };
}

/** Each column's latest reading (a stage 4 re-read replaces the first), keyed by column id. */
export function columnReadings(judgements: readonly Judgement[]): Map<string, ColumnReading> {
  const byColumn = new Map<string, Judgement[]>();
  for (const j of judgements) {
    if (j.job !== "column") continue;
    const id = columnOf(j);
    byColumn.set(id, [...(byColumn.get(id) ?? []), j]);
  }
  return new Map([...byColumn].map(([id, items]) => [id, readColumn(items)]));
}

/** The first pick (stage 2): the pack it named, its band and who answered. */
export function firstPick(judgements: readonly Judgement[]) {
  const j = judgements.find((x) => x.job === "domain");
  return j ? { pack: String(j.answer), band: j.band, source: j.source } : null;
}

/** The injection screen: columns read, and those whose samples were withheld (from 0.30, §5.10.5). */
export function injectionScreen(judgements: readonly Judgement[]) {
  const screened = judgements.filter((j) => j.job === "injection");
  return {
    screened: screened.length,
    withheld: screened.filter((j) => j.answer === true).map((j) => j.subject),
  };
}

/** One line under the summary on what the claim check did, or nothing for results made before it existed. */
export function claimCheckLine(judgements: readonly Judgement[], flagged: number): string | undefined {
  const c = claimCheck(judgements);
  if (c.sentences === 0) return undefined;
  const claude = c.byClaude > 0 ? ` · ${c.byClaude} answered by Claude` : "";
  const still = flagged > 0 ? `${flagged} still flagged` : "none flagged";
  return `Claim check (System 1): ${c.sentences} sentences read against code's facts${claude} · ${still}.`;
}

/** The claim check on the final report draft: the sentences of its last pass, and how many Claude answered. */
export function claimCheck(judgements: readonly Judgement[]) {
  const claims = judgements.filter((j) => j.job === "claim");
  const start = claims.map((j) => j.subject).lastIndexOf(claims[0]?.subject ?? "");
  const last = start < 0 ? [] : claims.slice(start);
  return {
    sentences: last.length,
    byClaude: last.filter((j) => j.source === "claude").length,
    handedOff: last.filter((j) => j.band === "hand_off").length,
  };
}
