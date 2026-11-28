"use client";

import { useRouter } from "next/navigation";
import { useState, type ChangeEvent, type DragEvent } from "react";
import { encodeDataset } from "@/engine/dataset/codec";
import { parseFile } from "@/engine/parse";
import { CSV_ONLY_MESSAGE, isCsvFileName } from "@/engine/safety/signature";
import { Toast } from "@/components/ui/Toast";
import { rememberRun } from "./recent-runs";

/**
 * Upload: only CSV files are accepted (spec §9 #36). The file is parsed, checked and compressed in this
 * browser (the original never leaves the device), then the canonical dataset is sent. Any other file is
 * refused here with a friendly message before anything is read or sent. A repeat of the same data opens
 * its stored audit.
 */
type Stage = "idle" | "reading" | "sending";

const post = (url: string, body: unknown) =>
  fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const errorOf = async (res: Response) =>
  ((await res.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ??
  "Something went wrong.";

function useUpload() {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>("idle");
  const [error, setError] = useState<string | null>(null);

  /** Remembers the run in this browser (for "Your recent audits"), then opens it. */
  function open(runId: string, fileName: string) {
    rememberRun({ runId, fileName });
    router.push(`/runs/${runId}`);
  }

  async function startRun(uploadId: string, fileName: string) {
    const run = await post("/api/runs", { uploadId });
    if (!run.ok) throw new Error(await errorOf(run));
    open(((await run.json()) as { runId: string }).runId, fileName);
  }

  async function send(file: File) {
    if (!isCsvFileName(file.name)) {
      setError(CSV_ONLY_MESSAGE);
      return;
    }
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
      if (!upload.ok) throw new Error(await errorOf(upload));
      const { uploadId, runId } = (await upload.json()) as { uploadId: string; runId?: string };
      if (runId) return open(runId, file.name);
      await startRun(uploadId, file.name);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That file couldn't be read.");
      setStage("idle");
    }
  }

  return { stage, error, send };
}

function DropZone({ busy, label, onFile }: { busy: boolean; label: string; onFile: (file: File) => void }) {
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) onFile(file);
  };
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
      <span className="text-sm text-muted">CSV · up to 100,000 rows</span>
      <input type="file" accept=".csv,text/csv" onChange={pick} disabled={busy} className="sr-only" />
    </label>
  );
}

const LABEL: Record<Stage, string> = {
  idle: "Choose a CSV file or drop it here",
  reading: "Reading and checking the file…",
  sending: "Sending the checked data…",
};

export function UploadPanel() {
  const { stage, error, send } = useUpload();
  return (
    <div className="space-y-3">
      <DropZone busy={stage !== "idle"} label={LABEL[stage]} onFile={(file) => void send(file)} />
      <Toast message={error} tone="bad" />
    </div>
  );
}
