"use client";

import { useRouter } from "next/navigation";
import { useState, type ChangeEvent, type DragEvent } from "react";
import { encodeDataset } from "@/engine/dataset/codec";
import { parseFile } from "@/engine/parse";
import { Toast } from "@/components/ui/Toast";
import { PasscodeForm } from "./PasscodeForm";

/**
 * Upload: the file is parsed, checked and compressed in this browser (the original never leaves the
 * device), then the canonical dataset is sent. A repeat of the same data opens its stored audit.
 */
type Stage = "idle" | "reading" | "sending" | "passcode";

const post = (url: string, body: unknown) =>
  fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const errorOf = async (res: Response) =>
  ((await res.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ??
  "Something went wrong.";

function useUpload() {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>("idle");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<File | null>(null);

  async function startRun(uploadId: string) {
    const run = await post("/api/runs", { uploadId });
    if (!run.ok) throw new Error(await errorOf(run));
    router.push(`/runs/${((await run.json()) as { runId: string }).runId}`);
  }

  async function send(file: File) {
    setError(null);
    setStage("reading");
    try {
      const dataset = await parseFile(new Uint8Array(await file.arrayBuffer()), file.name);
      const { base64 } = await encodeDataset(dataset);
      setStage("sending");
      const upload = await post("/api/uploads", {
        fileName: file.name,
        format: dataset.format,
        datasetGz: base64,
      });
      if (upload.status === 401) return (setPending(file), setStage("passcode"));
      if (!upload.ok) throw new Error(await errorOf(upload));
      const { uploadId, runId } = (await upload.json()) as { uploadId: string; runId?: string };
      if (runId) return router.push(`/runs/${runId}`);
      await startRun(uploadId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That file couldn't be read.");
      setStage("idle");
    }
  }

  return { stage, error, send, retry: () => pending && void send(pending) };
}

function DropZone({ busy, label, onFile }: { busy: boolean; label: string; onFile: (file: File) => void }) {
  const pick = (e: ChangeEvent<HTMLInputElement>) => e.target.files?.[0] && onFile(e.target.files[0]);
  const drop = (e: DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files[0]) onFile(e.dataTransfer.files[0]);
  };
  return (
    <label
      onDragOver={(e) => e.preventDefault()}
      onDrop={drop}
      className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-line bg-sunken px-4 py-8 text-center focus-within:border-accent hover:border-accent"
    >
      <span className="font-medium">{label}</span>
      <span className="text-sm text-muted">CSV, Excel (.xlsx), JSON or XML · up to 100,000 rows</span>
      <input type="file" accept=".csv,.xlsx,.json,.xml" onChange={pick} disabled={busy} className="sr-only" />
    </label>
  );
}

const LABEL: Record<Stage, string> = {
  idle: "Choose a file or drop it here",
  reading: "Reading and checking the file…",
  sending: "Sending the checked data…",
  passcode: "",
};

export function UploadPanel() {
  const { stage, error, send, retry } = useUpload();
  if (stage === "passcode") return <PasscodeForm onDone={retry} />;
  return (
    <div className="space-y-3">
      <DropZone busy={stage !== "idle"} label={LABEL[stage]} onFile={(file) => void send(file)} />
      <Toast message={error} tone="bad" />
    </div>
  );
}
