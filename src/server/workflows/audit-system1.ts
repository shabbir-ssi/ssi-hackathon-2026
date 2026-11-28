import "server-only";
import type { Dataset, SemanticType, Table } from "@/engine/dataset/types";
import { SEMANTIC_TYPES } from "@/engine/dataset/types";
import type { FactSheet, TableProfile } from "@/engine/profile/fact-sheet";
import type { Finding } from "@/engine/verify/findings";
import { JEV_DEFAULT_MODEL } from "@/lib/env";
import type { PackId } from "@/packs";
import type { RoleClaim } from "@/packs/role-readings";
import { CAPS, RunBudget } from "../budget/run-budget";
import { splitSubject } from "../system1/bands";
import { createSystem1, type System1 } from "../system1/judge";
import {
  judgeColumns,
  judgeDomain,
  judgeOutcome,
  raisesSecurityItem,
  screenInjection,
  type ColumnInput,
} from "../system1/jobs";
import { isS1Pack, type FirstPick as S1Pick } from "../system1/pack-roles";
import type { S1Judgement } from "../system1/types";
import type { AuditDeps } from "./audit-prepare";
import type { FirstPick } from "./domain";

/**
 * Audit stage 2 on System 1 (spec §5.3, §5.10.2): the domain first pick from headers and types, then one typed
 * request per column (what it measures, its roles, instruction-like text). Jev answers first; the typed judge
 * answers whatever Jev left unsure or unanswered. Nothing here stops the run: an unsure or failed first pick
 * still starts the work and is handed to the AI analyst, who gives the verdict.
 */
export type StagedDeps = AuditDeps & { s1: System1 };

/** The run's System 1, or for a pipeline given none (evals, the sample builder) the typed judge alone. */
export function withSystem1(deps: AuditDeps): StagedDeps {
  if (deps.s1) return { ...deps, s1: deps.s1 };
  const s1 = createSystem1({
    call: deps.call,
    budget: new RunBudget(CAPS.audit),
    gate: { open: async () => true, add: async () => true },
    sink: (row) => deps.emit(row.type, row.agent, row.data),
    config: { apiKey: null, model: JEV_DEFAULT_MODEL, disabled: "missing_key" },
  });
  return { ...deps, s1 };
}

/** One column's typed readings as the AI analyst and the cube architect see them. */
export interface ColumnReading {
  column: string;
  measures?: string;
  packRole?: string;
  roles?: string[];
  /** Readings still unsure after both answerers: the AI analyst settles them. */
  unsure?: string[];
  samplesWithheld?: true;
  by: "jev" | "claude";
}

export interface FileReading {
  first: FirstPick;
  /** Every stage 2 judgement, in order: the domain, then the columns. */
  judgements: S1Judgement[];
  /** Columns whose samples are withheld from every later prompt (instruction_like ≥ 0.30). */
  withheld: Set<string>;
  readings: ColumnReading[];
  /** The pack the pack-role readings were asked about, and role id → column id. */
  packRoles: { pack: PackId; map: Record<string, string> };
}

/** Never a digit: the reasons are grounded when they stand in for the analyst's (AC-29). */
const FIRST_PICK_REASON = "The first pick from the column headers and types, by the typed questions.";

function firstPickOf(j: S1Judgement | undefined): FirstPick {
  const answered = j && j.probability > 0 && typeof j.answer === "string";
  const pack = (answered ? j.answer : "generic") as PackId;
  return { pack, confidence: j?.probability ?? 0, reasons: [FIRST_PICK_REASON] };
}

const profileOf = (sheet: FactSheet, table: Table): TableProfile | undefined =>
  sheet.tables.find((t) => t.table === table.id);

function columnInputs(sheet: FactSheet, table: Table): ColumnInput[] {
  const profiles = profileOf(sheet, table)?.columns ?? [];
  return profiles.map((profile, i) => ({ id: profile.column, profile, values: table.values[i] ?? [] }));
}

const yes = (j: S1Judgement) => j.band === "act" && j.answer === true;
const reading = (j: S1Judgement) => splitSubject(j.subject).reading;

/** The outcome follow-up: the first column read as an outcome that has exactly two values and is not masked. */
async function outcomeFollowUp(deps: StagedDeps, inputs: ColumnInput[], column: S1Judgement[]) {
  const outcome = column.find((j) => j.job === "column" && reading(j) === "outcome" && yes(j));
  const input = inputs.find((c) => outcome && c.id === splitSubject(outcome.subject).column);
  if (!input || input.profile.masked || input.profile.distinct !== 2) return [];
  const values = input.profile.top.slice(0, 2).map((t) => String(t.value));
  const [a, b] = values;
  if (a === undefined || b === undefined) return [];
  return judgeOutcome(deps.s1, input.id, input.profile.header, [a, b]);
}

function packRoleMap(judgements: readonly S1Judgement[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const j of judgements) {
    if (reading(j) !== "role" || j.band !== "act" || typeof j.answer !== "string") continue;
    map[j.answer] ??= splitSubject(j.subject).column;
  }
  return map;
}

/** Stage 2: the first pick, then every column; the outcome follow-up when a column reads as an outcome. */
export async function readFile(deps: StagedDeps, sheet: FactSheet, table: Table): Promise<FileReading> {
  const visible = table.columns.filter((c) => !c.specialCategory);
  const domain = await judgeDomain(deps.s1, table.id, visible);
  const first = firstPickOf(domain[0]);
  const inputs = columnInputs(sheet, table);
  const columns = await judgeColumns(deps.s1, first.pack as S1Pick, inputs);
  const outcome = await outcomeFollowUp(deps, inputs, columns);
  const judgements = [...domain, ...columns, ...outcome];
  const withheld = new Set(screenInjection(judgements).map((j) => j.subject));
  return {
    first,
    judgements,
    withheld,
    readings: columnReadings(judgements, withheld),
    packRoles: { pack: first.pack, map: isS1Pack(first.pack) ? packRoleMap(columns) : {} },
  };
}

/** Stage 4: when the verdict's pack differs from the first pick, its pack roles are read again once. */
export async function rereadPackRoles(
  deps: StagedDeps,
  ctx: { sheet: FactSheet; table: Table },
  pack: PackId,
): Promise<FileReading["packRoles"]> {
  if (!isS1Pack(pack)) return { pack, map: {} };
  const judged = await judgeColumns(deps.s1, pack, columnInputs(ctx.sheet, ctx.table));
  return { pack, map: packRoleMap(judged) };
}

function addReading(r: ColumnReading, j: S1Judgement): void {
  const name = reading(j);
  if (!name) return;
  // An unsure `measures` takes no further call: code's physical type is used (§5.10.5).
  if (name === "measures") {
    if (j.band === "act") r.measures = String(j.answer);
  } else if (j.band !== "act") (r.unsure ??= []).push(name);
  else if (name === "role" && typeof j.answer === "string") r.packRole = j.answer;
  else if (j.answer === true) (r.roles ??= []).push(name);
}

const said = (r: ColumnReading) =>
  Boolean(r.measures ?? r.packRole ?? r.roles ?? r.unsure ?? r.samplesWithheld);

/** One line per column that has something to say; columns read as "no" on everything are left out. */
export function columnReadings(judgements: readonly S1Judgement[], withheld: Set<string>): ColumnReading[] {
  const byColumn = new Map<string, ColumnReading>();
  for (const j of judgements) {
    if (j.job !== "column") continue;
    const column = splitSubject(j.subject).column;
    const r = byColumn.get(column) ?? { column, by: j.source };
    if (j.source === "claude") r.by = "claude";
    addReading(r, j);
    byColumn.set(column, r);
  }
  for (const column of withheld)
    byColumn.set(column, { ...(byColumn.get(column) ?? { column, by: "claude" }), samplesWithheld: true });
  return [...byColumn.values()].filter(said);
}

const isSemantic = (v: string): v is SemanticType => (SEMANTIC_TYPES as readonly string[]).includes(v);

/** What each column measures, where the reading acts, on columns that are neither masked nor special. */
export function applyMeasures(
  dataset: Dataset,
  tableId: string,
  judgements: readonly S1Judgement[],
): Dataset {
  const chosen = new Map(
    judgements
      .filter((j) => j.job === "column" && reading(j) === "measures" && j.band === "act")
      .map((j) => [splitSubject(j.subject).column, String(j.answer)]),
  );
  return {
    ...dataset,
    tables: dataset.tables.map((t) =>
      t.id !== tableId
        ? t
        : {
            ...t,
            columns: t.columns.map((c) => {
              const semantic = chosen.get(c.id);
              return semantic && isSemantic(semantic) && !c.masked && !c.specialCategory
                ? { ...c, semantic }
                : c;
            }),
          },
    ),
  };
}

/** The fact sheet the data card is built from, with no example values for withheld columns. */
export function withoutSamples(sheet: FactSheet, withheld: ReadonlySet<string>): FactSheet {
  if (withheld.size === 0) return sheet;
  return {
    ...sheet,
    tables: sheet.tables.map((t) => ({
      ...t,
      columns: t.columns.map((c) => (withheld.has(c.column) ? { ...c, top: [] } : c)),
    })),
  };
}

/** The general roles System 1 read (yes, in the act band), as claims the fit tests check like the analyst's. */
export function roleClaims(judgements: readonly S1Judgement[]): RoleClaim[] {
  const general = new Set(["outcome", "protected", "entity_id", "ordinal_scale", "tenure"]);
  const positive = judgements.find((j) => reading(j) === "positive_value" && j.band === "act");
  const favourable = judgements.find((j) => reading(j) === "favourable" && j.band === "act");
  return judgements.flatMap((j): RoleClaim[] => {
    const name = reading(j);
    if (j.job !== "column" || !name || !general.has(name) || !yes(j)) return [];
    const claim: RoleClaim = {
      role: name as RoleClaim["role"],
      column: splitSubject(j.subject).column,
      reason: `Read by the typed questions (${j.source === "jev" ? "Jev" : "Claude"}).`,
    };
    if (name !== "outcome" || !positive) return [claim];
    const polarity = favourable ? (favourable.answer === true ? "favourable" : "adverse") : null;
    return [{ ...claim, positive: String(positive.answer), polarity }];
  });
}

/** From 0.70 a Security item marked "AI judgement" is raised for the column (AC-32). It carries no severity. */
export function securityItems(judgements: readonly S1Judgement[], table: Table): Finding[] {
  return judgements.filter(raisesSecurityItem).map((j, i) => {
    const header = table.columns.find((c) => c.id === j.subject)?.header ?? j.subject;
    return {
      id: `s${i + 1}`,
      callId: `system1:${j.subject}`,
      tool: "none",
      title: "Possible instruction-like text (AI judgement)",
      claim: `The typed questions judged that ${header} may hold text giving orders to an AI; its samples were withheld from every model prompt.`,
      kind: "security",
      status: "rejected",
      reason: "an AI judgement; code's own injection scan reads every cell",
      proposedBy: "System 1",
      hits: 0,
      where: [j.subject],
      origin: "ai",
      mark: "not_checkable",
    };
  });
}

/** Marks hand-offs the AI analyst settled: the domain always, a column when the analyst named a role on it. */
export function resolveHandOffs(
  judgements: readonly S1Judgement[],
  analyst: { available: boolean; columns: ReadonlySet<string> },
): S1Judgement[] {
  if (!analyst.available) return [...judgements];
  return judgements.map((j) => {
    if (j.band !== "hand_off") return j;
    const settled = j.job === "domain" || analyst.columns.has(splitSubject(j.subject).column);
    return settled ? { ...j, resolvedBy: "ai_analyst" as const } : j;
  });
}
