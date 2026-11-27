"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** While an audit runs: the live step events (SSE), then a refresh to the finished result. */
interface LiveEvent {
  seq: number;
  type: string;
  emittedBy: string;
}

const LABELS: Record<string, string> = {
  "dataset.profiled": "Profiled the data",
  "domain.classified": "Chose the domain",
  "domain.overridden": "Using your chosen domain",
  "cube.built": "Built the cube",
  "cube.rejected": "Rejected a cube design",
  "audit.planned": "Planned the audit",
  "finding.proposed": "Proposed a finding",
  "finding.verified": "Verified a finding",
  "finding.rejected": "Rejected a proposal",
  "report.grounded": "Checked the report's numbers",
  "run.step.finished": "Model call finished",
  "run.finished": "Finished",
};

export function LiveProgress({ runId }: { runId: string }) {
  const router = useRouter();
  const [events, setEvents] = useState<LiveEvent[]>([]);
  useEffect(() => {
    const source = new EventSource(`/api/runs/${runId}/stream`);
    const onEvent = (e: MessageEvent<string>) => {
      const event = JSON.parse(e.data) as LiveEvent;
      setEvents((list) => [...list, event]);
      if (event.type === "run.finished") {
        source.close();
        router.refresh();
      }
    };
    for (const type of Object.keys(LABELS)) source.addEventListener(type, onEvent);
    return () => source.close();
  }, [runId, router]);
  const shown = events.filter((e) => e.type !== "run.step.finished");
  const calls = events.length - shown.length;
  return (
    <div className="space-y-2 rounded-lg border border-line bg-surface p-4" aria-live="polite">
      <p className="font-medium">
        Auditing…{" "}
        {calls > 0 ? <span className="tabular text-sm text-muted">{calls} model calls so far</span> : null}
      </p>
      <ol className="space-y-1 text-sm text-muted">
        {shown.slice(-8).map((e) => (
          <li key={e.seq}>{LABELS[e.type] ?? e.type}</li>
        ))}
      </ol>
    </div>
  );
}
