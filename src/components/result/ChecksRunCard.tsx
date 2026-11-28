import { Card } from "@/components/ui/Card";
import type { AuditResult } from "@/server/workflows/audit";
import { checksRun, planCounts } from "./summary-data";
import { Tip } from "./Tip";

/**
 * The "checks run" card (spec §5.6, AC-57): every planned check ends passed, flagged or not run, and the not-run
 * list with each reason is one tap away. Results stored before coverage existed show their plan's counts.
 */
function Count({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="tabular font-mono text-lg font-semibold">{value.toLocaleString("en-US")}</dd>
    </div>
  );
}

export function ChecksRunCard({ audit }: { audit: AuditResult }) {
  const legacy = planCounts(audit.plan);
  const c = audit.coverage
    ? checksRun(audit.coverage)
    : { total: legacy.run, passed: legacy.run - legacy.flagged, flagged: legacy.flagged, notRun: [] };
  return (
    <Card title="Checks run" tip={<Tip id="checksRun" />}>
      <dl aria-label="Checks run" className="grid grid-cols-3 gap-3">
        <Count label="Passed" value={c.passed} />
        <Count label="Flagged" value={c.flagged} />
        <Count label="Not run" value={c.notRun.length} />
      </dl>
      <p className="mt-2 text-xs text-muted">
        Code ran every check on every eligible column: {c.total.toLocaleString("en-US")} planned in all.
      </p>
      {c.notRun.length > 0 ? (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-medium">Why some checks did not run</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            {c.notRun.map((n, i) => (
              <li key={`${n.title}-${i}`}>
                {n.title}: <span className="text-muted">{n.reason}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </Card>
  );
}
