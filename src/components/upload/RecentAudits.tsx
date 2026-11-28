import { FileText } from "lucide-react";
import Link from "next/link";
import { Badge, type Tone } from "@/components/ui/Badge";
import { recentAudits } from "@/server/recent-audits";

/** "Recent audits": the latest audits by anyone (no sign-in), newest first, each linking to its result. */
const STATUS: Record<string, { label: string; tone: Tone }> = {
  done: { label: "Done", tone: "code" },
  running: { label: "Running", tone: "model" },
  queued: { label: "Starting", tone: "model" },
  needs_domain: { label: "Needs a choice", tone: "warn" },
  failed: { label: "Stopped", tone: "bad" },
};

export async function RecentAudits() {
  const runs = await recentAudits();
  if (runs.length === 0) return null;
  return (
    <section aria-labelledby="recent" className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="recent" className="font-heading text-xl font-bold tracking-tight">
          Recent audits
        </h2>
        <span className="text-xs text-muted">Last 72 hours · everyone&apos;s uploads</span>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {runs.map((r) => {
          const status = STATUS[r.status] ?? { label: r.status, tone: "neutral" as Tone };
          return (
            <li key={r.runId}>
              <Link
                href={`/runs/${r.runId}`}
                className="flex items-center gap-3 rounded-lg border border-line bg-surface px-3 py-2.5 text-sm hover:border-line-strong"
              >
                <FileText aria-hidden className="size-4 shrink-0 text-accent" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{r.fileName}</span>
                  <span className="block truncate text-xs text-muted">
                    {[r.domain, r.ago, r.costUsd > 0 ? `$${r.costUsd.toFixed(4)}` : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <Badge tone={status.tone}>{status.label}</Badge>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
