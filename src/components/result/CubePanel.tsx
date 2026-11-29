import type { CubeCell } from "@/engine/cube/build";
import type { CubeDefinition } from "@/engine/cube/definition";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { Table } from "@/components/ui/Table";
import { display } from "@/engine/grounding/grounding";
import type { AuditResult } from "@/server/workflows/audit";
import { Tip } from "./Tip";

/** The cube: type, grain, dimensions, measures with additivity and an example slice. */
const ADDITIVITY_TONE = { additive: "code", semi_additive: "warn", non_additive: "model" } as const;

function sliceRows(def: CubeDefinition, cells: CubeCell[]) {
  return cells.map((c) => ({
    ...c.key,
    ...Object.fromEntries(
      Object.entries({ ...c.measures, ...c.metrics }).map(([k, v]) => [
        k,
        c.suppressed ? "hidden (< 5)" : typeof v === "number" ? display(v) : v,
      ]),
    ),
  }));
}

function Definition({ def, cells }: { def: CubeDefinition; cells: CubeCell[] }) {
  const set = cells[0]?.set ?? [];
  const valueColumns = [...def.measures.map((m) => m.name), ...def.metrics.map((m) => m.name)];
  return (
    <Card title={def.table} tip={<Tip id="cubeTable" />}>
      <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
        <dt className="text-muted">Type</dt>
        <dd>{def.factType.replace("_", " ")}</dd>
        <dt className="text-muted">Grain</dt>
        <dd className="font-mono text-xs">{def.grain}</dd>
        <dt className="text-muted">Dimensions</dt>
        <dd>{def.dimensions.map((d) => d.name).join(", ") || "—"}</dd>
        <dt className="text-muted">Measures</dt>
        <dd className="flex flex-wrap gap-1.5">
          {def.measures.map((m) => (
            <Badge key={m.name} tone={ADDITIVITY_TONE[m.additivity]}>
              {m.agg}({m.name}) · {m.additivity.replace("_", "-")}
            </Badge>
          ))}
        </dd>
        {def.metrics.length > 0 ? (
          <>
            <dt className="text-muted">Ratios</dt>
            <dd className="font-mono text-xs">
              {def.metrics.map((m) => `${m.name} = ${m.formula}`).join(" · ")}
            </dd>
          </>
        ) : null}
      </dl>
      <h4 className="mt-4 mb-2 text-sm font-medium">
        Example slice {set.length ? `by ${set.join(", ")}` : ""}
      </h4>
      <Table
        caption="Cube slice"
        columns={[
          ...set.map((k) => ({ key: k, label: k })),
          ...valueColumns.map((k) => ({ key: k, label: k, numeric: true })),
        ]}
        rows={sliceRows(def, cells)}
      />
    </Card>
  );
}

export function CubePanel({ cube }: { cube: AuditResult["cube"] }) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        A Kimball-style cube designed by the cube architect and checked by code: unique grain, correct
        additivity, and every total tied out to the raw data.
      </p>
      {cube.definition ? (
        <Definition def={cube.definition} cells={cube.sample} />
      ) : (
        <p className="rounded-md bg-warn-soft p-3 text-sm text-warn">The cube was not built: {cube.reason}</p>
      )}
      {cube.derived?.definition ? (
        <Definition def={cube.derived.definition} cells={cube.derived.sample} />
      ) : null}
      {cube.attempts.some((a) => a.problems.length > 0) ? (
        <Card title="Rejected designs" tip={<Tip id="cubeRejected" />}>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {cube.attempts.flatMap((a) =>
              a.problems.map((p) => (
                <li key={`${a.attempt}-${p}`}>
                  Attempt {a.attempt}: {p}
                </li>
              )),
            )}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
