"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Toast } from "@/components/ui/Toast";

/**
 * "Detected: Accounts payable · 0.91" with a change menu (spec §5.6, AC-21). Below 0.6 the menu opens on
 * its own. Choosing another pack starts a new audit with it; missing columns come back as a message.
 */
interface Props {
  label: string;
  confidence: number;
  askUser: boolean;
  uploadId: string | null;
  packs: { id: string; label: string }[];
}

function DomainMenu({
  uploadId,
  packs,
  askUser,
  onClose,
}: Pick<Props, "packs" | "askUser"> & { uploadId: string; onClose: () => void }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  async function choose(domain: string) {
    setError(null);
    const res = await fetch("/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ uploadId, domain }),
    });
    const body = (await res.json()) as { runId?: string; error?: { message: string } };
    if (body.runId) return router.push(`/runs/${body.runId}`);
    setError(body.error?.message ?? "That domain couldn't be used.");
  }

  return (
    <>
      <p className="text-sm text-muted">
        {askUser
          ? "Two-Key Data Auditor isn't sure, so it ran the generic checks. Pick the domain to run its checks and metrics."
          : "Pick a domain to re-run the audit with its checks and metrics."}
      </p>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {packs.map((p) => (
          <Button key={p.id} variant="secondary" onClick={() => void choose(p.id)}>
            {p.label}
          </Button>
        ))}
      </div>
      <div className="mt-3 space-y-2">
        <Toast message={error} tone="bad" />
        <Button variant="quiet" onClick={onClose}>
          Keep the current result
        </Button>
      </div>
    </>
  );
}

export function DomainChip({ label, confidence, askUser, uploadId, packs }: Props) {
  const [open, setOpen] = useState(askUser && uploadId !== null);
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted">Detected:</span>
      <Badge tone="model">
        {label} · {confidence.toFixed(2)}
      </Badge>
      {uploadId ? (
        <>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="min-h-6 rounded px-1 text-xs font-medium text-accent hover:underline"
          >
            Change
          </button>
          <Dialog open={open} onClose={() => setOpen(false)} title="Which kind of data is this?">
            <DomainMenu uploadId={uploadId} packs={packs} askUser={askUser} onClose={() => setOpen(false)} />
          </Dialog>
        </>
      ) : null}
    </div>
  );
}
