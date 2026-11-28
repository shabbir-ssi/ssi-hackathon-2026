"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * Starts a new audit of the same upload with the domain the user picked (POST /api/runs { uploadId, domain })
 * and opens it. A domain whose required columns are missing comes back as a message (422, AC-21).
 * Shared by the paused run's chooser and the finished result's "Change" menu.
 */
export interface DomainChoice {
  choose: (domain: string) => Promise<void>;
  /** The domain being started, while its request is in flight (and while the page moves to the new run). */
  pending: string | null;
  error: string | null;
}

export function useDomainChoice(uploadId: string): DomainChoice {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function choose(domain: string) {
    setError(null);
    setPending(domain);
    try {
      const res = await fetch("/api/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ uploadId, domain }),
      });
      const body = (await res.json()) as { runId?: string; error?: { message: string } };
      if (body.runId) return router.push(`/runs/${body.runId}`);
      setError(body.error?.message ?? "That domain couldn't be used.");
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    }
    setPending(null);
  }

  return { choose, pending, error };
}
