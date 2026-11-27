"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Toast } from "@/components/ui/Toast";

/** Asks for the passcode once; the server sets an httpOnly cookie for 7 days. */
export function PasscodeForm({ onDone }: { onDone: () => void }) {
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ passcode }),
    });
    setBusy(false);
    if (res.ok) return onDone();
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    setError(body?.error?.message ?? "That passcode didn't work.");
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <label htmlFor="passcode" className="block text-sm font-medium">
        Passcode
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          id="passcode"
          type="password"
          autoComplete="current-password"
          required
          value={passcode}
          onChange={(e) => setPasscode(e.target.value)}
          className="min-h-10 flex-1 rounded-md border border-line bg-surface px-3 text-sm"
        />
        <Button type="submit" disabled={busy || !passcode}>
          {busy ? "Checking…" : "Continue"}
        </Button>
      </div>
      <Toast message={error} tone="bad" />
    </form>
  );
}
