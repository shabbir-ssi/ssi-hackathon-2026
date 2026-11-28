import "server-only";
import { cacheLife } from "next/cache";
import { log } from "@/lib/log";
import { getPack, PACK_IDS, type PackId } from "@/packs";
import { db } from "./db/client";
import { listRecentRuns } from "./db/queries/recent";

/** What the home page lists for each recent audit (no data, just the run's facts). */
export interface RecentAudit {
  runId: string;
  fileName: string;
  status: string;
  domain: string | null;
  costUsd: number;
  ago: string;
}

function ago(createdAt: Date, now: number): string {
  const minutes = Math.max(0, Math.round((now - createdAt.getTime()) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} h ago` : `${Math.round(hours / 24)} d ago`;
}

const domainLabel = (id: string | null) =>
  id && (PACK_IDS as readonly string[]).includes(id) ? getPack(id as PackId).label : null;

/** The latest audits by anyone, cached for 15 seconds; an empty list when the database can't be read. */
export async function recentAudits(): Promise<RecentAudit[]> {
  "use cache";
  cacheLife({ stale: 15, revalidate: 15, expire: 300 });
  try {
    const now = Date.now();
    return (await listRecentRuns(db(), 30)).map((r) => ({
      runId: r.runId,
      fileName: r.fileName,
      status: r.status,
      domain: domainLabel(r.domain),
      costUsd: r.costUsd,
      ago: ago(r.createdAt, now),
    }));
  } catch (error) {
    log("warn", "recent_audits.unavailable", { reason: error instanceof Error ? error.name : "unknown" });
    return [];
  }
}
