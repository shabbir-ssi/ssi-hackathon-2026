import { RangeChart } from "@/components/charts/RangeChart";
import { Card } from "@/components/ui/Card";
import { Stat } from "@/components/ui/Stat";
import { Table } from "@/components/ui/Table";
import { display } from "@/engine/grounding/grounding";
import type { Analysis } from "@/engine/profile/analysis";
import type { AuditResult } from "@/server/workflows/audit";
import { BandChip } from "./BandChip";
import { CubePanel } from "./CubePanel";
import { SuggestedQuestions } from "./SuggestedQuestions";
import { columnReadings, type ColumnReading } from "./system1-view";
import { Tip } from "./Tip";

/**
 * The Data Analysis panel (spec §5.6): built by code. The Reporter's analysis narrative, the overview, one line
 * per column with System 1's reading of it, the strongest relationships, the outcome breakdown as rates with
 * intervals ("associations, not causes"), the data cube, and the AI analyst's suggested questions.
 */
const num = (v: number | undefined) => (v === undefined ? "—" : display(v));

function Overview({ a }: { a: Analysis }) {
  const types = Object.entries(a.overview.byType)
    .map(([t, n]) => `${n} ${t}`)
    .join(" · ");
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <Stat label="Rows" value={a.overview.rows.toLocaleString("en-US")} tip={<Tip id="rows" />} />
      <Stat label="Columns" value={a.overview.columns} hint={types} tip={<Tip id="columnCount" />} />
      <Stat
        label="Empty cells"
        value={a.overview.emptyCells.toLocaleString("en-US")}
        tip={<Tip id="emptyCells" />}
      />
      <Stat
        label="Related pairs"
        value={a.relationships.length}
        hint="strongest shown"
        tip={<Tip id="relatedPairs" />}
      />
    </div>
  );
}

function readingText(r?: ColumnReading): string {
  if (!r) return "—";
  return [r.measures, r.role, ...r.general].filter(Boolean).join(" · ") || "—";
}

function Reading({ r }: { r?: ColumnReading }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span>{readingText(r)}</span>
      {r?.band && r.band !== "act" ? <BandChip band={r.band} /> : null}
      {r?.byClaude ? <span className="text-xs text-muted">by Claude</span> : null}
    </span>
  );
}

function Columns({ a, readings }: { a: Analysis; readings: Map<string, ColumnReading> }) {
  const shown = readings.size > 0;
  const rows = a.columns.map((c) => ({
    column: c.id,
    reading: readings.get(c.id),
    type: c.type,
    distinct: c.distinct,
    range: c.min === undefined ? "—" : `${num(c.min)} – ${num(c.max)}`,
    median: num(c.median),
    top: (c.top ?? [])
      .slice(0, 3)
      .map((t) => `${t.value} (${display(Math.round(t.share * 1000) / 10)}%)`)
      .join(", "),
  }));
  return (
    <Table
      caption="Columns"
      columns={[
        { key: "column", label: "Column" },
        ...(shown
          ? [
              {
                key: "reading",
                label: "System 1 reading",
                tip: <Tip id="columnReading" />,
                render: (row: { reading?: ColumnReading }) => <Reading r={row.reading} />,
              },
            ]
          : []),
        { key: "type", label: "Type" },
        { key: "distinct", label: "Distinct", numeric: true },
        { key: "range", label: "Range" },
        { key: "median", label: "Median", numeric: true },
        { key: "top", label: "Most common" },
      ]}
      rows={rows}
    />
  );
}

function Relationships({ a }: { a: Analysis }) {
  if (a.relationships.length === 0)
    return <p className="text-sm text-muted">No strong rank relationships between numeric columns.</p>;
  return (
    <Table
      caption="Strongest relationships (Spearman ρ)"
      columns={[
        { key: "pair", label: "Columns" },
        { key: "rho", label: "ρ", numeric: true },
      ]}
      rows={a.relationships.map((r) => ({ pair: `${r.a} · ${r.b}`, rho: display(r.rho) }))}
    />
  );
}

function Outcome({ outcome }: { outcome: NonNullable<Analysis["outcome"]> }) {
  return (
    <Card title={`Outcome: ${outcome.column}`} tip={<Tip id="outcomeRates" />}>
      <p className="text-sm text-muted">
        Rate of the outcome by group, with 95% intervals. These are associations, not causes; groups under 5
        people are hidden.
      </p>
      <div className="mt-3 space-y-4">
        {outcome.breakdowns.map((b) => (
          <div key={b.by}>
            <h4 className="text-sm font-medium">
              By {b.by}
              {b.q === null ? "" : ` · q ${display(b.q)}`}
            </h4>
            <RangeChart
              label={`Outcome rate by ${b.by}`}
              data={b.groups.map((g) => ({
                label: g.value,
                value: g.rate,
                low: g.low,
                high: g.high,
                n: g.n,
              }))}
            />
          </div>
        ))}
      </div>
    </Card>
  );
}

function Narrative({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <p className="text-sm">
      <span className="mr-1.5 text-xs font-medium text-muted">Reporter (Claude) · numbers from code:</span>
      {text} <Tip id="analysisNarrative" />
    </p>
  );
}

export function AnalysisPanel({ audit }: { audit: AuditResult }) {
  const a = audit.analysis;
  return (
    <div className="space-y-4">
      <Narrative text={audit.report.analysis} />
      {a ? (
        <>
          <Overview a={a} />
          <Card title="Columns" tip={<Tip id="columns" />}>
            <Columns a={a} readings={columnReadings(audit.system1 ?? [])} />
          </Card>
          <Card title="Relationships" tip={<Tip id="relationships" />}>
            <Relationships a={a} />
          </Card>
          {a.outcome ? <Outcome outcome={a.outcome} /> : null}
        </>
      ) : (
        <p className="text-sm text-muted">This result was stored before the analysis block existed.</p>
      )}
      <section aria-labelledby="cube-title" className="space-y-2">
        <div className="flex items-center gap-1.5">
          <h3 id="cube-title" className="font-heading text-base font-semibold">
            Data cubes
          </h3>
          <Tip id="dataCube" />
        </div>
        <CubePanel audit={audit} />
      </section>
      <SuggestedQuestions audit={audit} />
    </div>
  );
}
