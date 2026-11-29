"use client";

import { useState, type FormEvent } from "react";
import { Tip } from "@/components/result/Tip";
import type { TipId } from "@/components/result/tooltips";
import { Button } from "@/components/ui/Button";
import { Toast } from "@/components/ui/Toast";
import type { AnswerResponse } from "@/server/workflows/ask-context";
import { AnswerCard } from "./AnswerCard";
import type { AskTarget } from "./ask-history";
import { useAskHistory } from "./use-ask-history";

/**
 * Ask the data: suggested questions, a box for your own, and every answer with its proof. Answers are kept
 * in this browser (localStorage, 72 hours) so they are still listed after a refresh.
 */

function useAsk(target: AskTarget) {
  const { entries, add } = useAskHistory(target);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function ask(text: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...target, question: text }),
    });
    setBusy(false);
    const body = (await res.json()) as AnswerResponse & { error?: { message: string } };
    if (!res.ok) return (setError(body.error?.message ?? "That question couldn't be answered."), false);
    add(body);
    return true;
  }

  return { entries, busy, error, ask };
}

/** The Reporter's three questions about this file, then the pack's standing ones (spec §5.6). */
export interface SuggestionSets {
  reporter: string[];
  pack: string[];
}

function Suggestions({
  label,
  tip,
  items,
  disabled,
  onPick,
}: {
  label: string;
  tip: TipId;
  items: string[];
  disabled: boolean;
  onPick: (q: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="inline-flex items-center gap-1 text-xs text-muted">
        {label}
        <Tip id={tip} />
      </span>
      {items.map((s) => (
        <button
          key={s}
          type="button"
          disabled={disabled}
          onClick={() => onPick(s)}
          className="rounded-full border border-line px-3 py-1 text-left text-sm hover:bg-sunken"
        >
          {s}
        </button>
      ))}
    </div>
  );
}

export function AskPanel({ target, suggestions }: { target: AskTarget; suggestions: SuggestionSets }) {
  const [question, setQuestion] = useState("");
  const { entries, busy, error, ask } = useAsk(target);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (question.trim() && (await ask(question.trim()))) setQuestion("");
  };

  return (
    <div className="space-y-4">
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="question" className="sr-only">
          Your question
        </label>
        <span className="relative flex flex-1">
          <input
            id="question"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={500}
            placeholder="Ask about totals, rankings, trends or comparisons"
            className="min-h-10 flex-1 rounded-md border border-line bg-surface pr-9 pl-3 text-sm"
          />
          <span className="absolute inset-y-0 right-3 flex items-center">
            <Tip id="askInput" />
          </span>
        </span>
        <Button type="submit" disabled={busy || !question.trim()}>
          {busy ? "Working…" : "Ask"}
        </Button>
      </form>
      <Suggestions
        label="Reporter (AI) suggests:"
        tip="reporterSuggests"
        items={suggestions.reporter}
        disabled={busy}
        onPick={(q) => void ask(q)}
      />
      <Suggestions
        label="Standard questions:"
        tip="askSuggestions"
        items={suggestions.pack}
        disabled={busy}
        onPick={(q) => void ask(q)}
      />
      <Toast message={error} tone="bad" />
      <div className="space-y-3">
        {entries.map((e) => (
          <AnswerCard key={`${e.savedAt}-${e.answer.question}`} answer={e.answer} />
        ))}
      </div>
    </div>
  );
}
