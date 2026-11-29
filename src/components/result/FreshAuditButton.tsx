"use client";

import { RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { freshAuditBody, freshAuditError, freshRunId } from "./fresh-audit";
import { Tip } from "./Tip";

/**
 * Runs a new audit of the same stored file and opens its live view (uploads only; samples are pre-run). The
 * stored upload is kept 72 hours; it uses one of the visitor's daily audits like any other.
 */
export function FreshAuditButton({ uploadId }: { uploadId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(freshAuditBody(uploadId)),
      });
      const body: unknown = await res.json().catch(() => null);
      const runId = res.ok ? freshRunId(body) : null;
      if (runId) return router.push(`/runs/${runId}`);
      setError(freshAuditError(res.status, body));
    } catch {
      setError("The app could not be reached. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <span className="inline-flex items-center gap-1">
        <Button variant="secondary" onClick={() => void start()} disabled={busy}>
          <RotateCcw aria-hidden className="size-4" />
          {busy ? "Starting…" : "Run a fresh audit"}
        </Button>
        <Tip id="freshAudit" />
      </span>
      {error ? (
        <p role="alert" className="max-w-sm text-right text-xs text-bad">
          {error}
        </p>
      ) : null}
    </div>
  );
}
