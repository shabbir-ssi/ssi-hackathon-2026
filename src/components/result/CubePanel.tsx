import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { Table } from "@/components/ui/Table";
import type { DroppedCube } from "@/engine/cube/design-loop";
import type { AuditResult } from "@/server/workflows/audit";
import { cubeCards, type CubeCard } from "./cube-cards";
import { Tip } from "./Tip";

/** The file's cube set: one card per cube (what a row is, groupings, measures, a sample) and the dropped designs. */
function Facts({ card }: { card: CubeCard }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
      <dt className="text-muted">One row</dt>
      <dd className="min-w-0 break-words">
        {card.rowMeans} <span className="text-muted">· {card.factType}</span>
      </dd>
      <dt className="flex items-center gap-1 text-muted">
        Groupings <Tip id="cubeGroupings" />
      </dt>
      <dd className="flex min-w-0 flex-wrap gap-1">
        {card.groupings.map((g) => (
          <Badge key={g}>{g}</Badge>
        ))}
      </dd>
      {card.time.length > 0 ? (
        <>
          <dt className="text-muted">Time levels</dt>
          <dd className="min-w-0 break-words">{card.time.join(" · ")}</dd>
        </>
      ) : null}
      <dt className="flex items-center gap-1 text-muted">
        Measures <Tip id="cubeMeasures" />
      </dt>
      <dd className="flex min-w-0 flex-wrap gap-1">
        {card.measures.map((m) => (
          <Badge key={m.label} tone={m.tone}>
            {m.label}
          </Badge>
        ))}
      </dd>
      {card.ratios.length > 0 ? (
        <>
          <dt className="text-muted">Ratios</dt>
          <dd className="min-w-0 font-mono text-xs break-words">{card.ratios.join(" · ")}</dd>
        </>
      ) : null}
      {card.privacy ? (
        <>
          <dt className="text-muted">Privacy</dt>
          <dd>Groups under {card.privacy} people hidden</dd>
        </>
      ) : null}
    </dl>
  );
}

function Sample({ card }: { card: CubeCard }) {
  const { by, columns, rows } = card.sample;
  if (rows.length === 0) return null;
  const of = card.cellCount ? ` of ${card.cellCount.toLocaleString("en-US")} cells` : "";
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-muted">
        Sample {by.length ? `by ${by.join(", ")}` : "total"} ({rows.length}
        {of})
      </summary>
      <div className="mt-2">
        <Table
          caption={`Sample cells of ${card.name}`}
          columns={columns.map((k) => ({ key: k, label: k, numeric: !by.includes(k) }))}
          rows={rows}
        />
      </div>
    </details>
  );
}

function CubeCardView({ card }: { card: CubeCard }) {
  return (
    <li className="min-w-0">
      <Card
        title={card.title}
        tip={<Tip id="cubeTable" />}
        aside={card.badge ? <Badge tone="model">{card.badge}</Badge> : null}
        className="h-full"
      >
        <p className="-mt-2 mb-3 font-mono text-xs break-all text-muted">{card.name}</p>
        <Facts card={card} />
        <Sample card={card} />
      </Card>
    </li>
  );
}

function Dropped({ dropped }: { dropped: DroppedCube[] }) {
  return (
    <Card title="Dropped designs" tip={<Tip id="cubeRejected" />}>
      <ul aria-label="Dropped cube designs" className="list-disc space-y-1 pl-5 text-sm">
        {dropped.map((d) => (
          <li key={d.name} className="break-words">
            <span className="font-mono text-xs">{d.name}</span>
            {d.subject ? ` (${d.subject})` : ""}: {d.reason}
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function CubePanel({ audit }: { audit: Pick<AuditResult, "cube" | "cubes"> }) {
  const { cards, dropped } = cubeCards(audit);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Kimball-style cubes designed by the cube architect, each on its own subject, and checked by code:
        unique grain, correct additivity, small groups hidden, and every total tied out to the raw data. Ask
        picks the cube that fits each question.
      </p>
      {cards.length > 0 ? (
        <ul aria-label="Data cubes" className="grid gap-4 xl:grid-cols-2">
          {cards.map((card) => (
            <CubeCardView key={card.key} card={card} />
          ))}
        </ul>
      ) : (
        <p className="rounded-md bg-warn-soft p-3 text-sm text-warn">No cube passed code&apos;s checks.</p>
      )}
      {dropped.length > 0 ? <Dropped dropped={dropped} /> : null}
    </div>
  );
}
