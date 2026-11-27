import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ResultView } from "@/components/result/ResultView";
import { isSampleId, sampleResult } from "@/server/cache/samples";
import { db } from "@/server/db/client";
import { loadRunResult } from "@/server/db/queries/result-view";

/**
 * The result screen. A sample id reads only its committed file (no model, no database, AC-17); a run id
 * reads the run from the database. The route's loading.tsx is the Suspense boundary for both.
 */
export const metadata: Metadata = { title: "Audit result" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function RunPage({ params }: PageProps<"/runs/[id]">) {
  const { id } = await params;
  if (isSampleId(id)) return <ResultView data={await sampleResult(id)} />;
  if (!UUID.test(id)) notFound();
  return <ResultView data={await loadRunResult(db(), id)} />;
}
