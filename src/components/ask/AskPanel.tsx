"use client";

import { useState, type FormEvent } from "react";
import { Tip } from "@/components/result/Tip";
import { Button } from "@/components/ui/Button";
import type { AnswerResponse } from "@/server/workflows/ask-context";
import { AnswerCard } from "./AnswerCard";
import { askItems, failureReason, NETWORK_REASON, type FailedQuestion } from "./ask-failure";
import type { AskTarget } from "./ask-history";
import { FailedCard } from "./FailedCard";
import { useAskHistory } from "./use-ask-history";

/**
 * Ask the data: the AI analyst's three questions about this file, a box for your own, and every answer with its
 * proof. Answers are kept in this browser (localStorage, 72 hours) so they are still listed after a refresh. A
 * question that got no answer, for any reason including a network error, stays listed with the reason.
 */

function useAsk(target: AskTarget) {
  const { entries, add } = useAskHistory(target);
  const [busy, setBusy] = useState(false);
  const [failures, setFailures] = useState<FailedQuestion[]>([]);
  const fail = (question: string, reason: string) =>
    setFailures((current) => [{ question, reason, at: Date.now() }, ...current]);

  async function ask(text: string): Promise<boolean> {
    setBusy(true);
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...target, question: text }),
      });
      const body = (await res.json().catch(() => null)) as AnswerResponse | null;
      if (!res.ok || !body) return (fail(text, failureReason(body)), false);
      add(body);
      return true;
    } catch {
      fail(text, NETWORK_REASON);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { items: askItems(entries, failures), busy, ask };
}

function Suggestions({
  items,
  disabled,
  onPick,
}: {
  items: string[];
  disabled: boolean;
  onPick: (q: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="inline-flex items-center gap-1 text-xs text-muted">
        Suggested by the AI analyst:
        <Tip id="askSuggestions" />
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

export function AskPanel({ target, suggestions }: { target: AskTarget; suggestions: string[] }) {
  const [question, setQuestion] = useState("");
  const { items, busy, ask } = useAsk(target);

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
      <Suggestions items={suggestions} disabled={busy} onPick={(q) => void ask(q)} />
      <div className="space-y-3">
        {items.map((item) =>
          item.kind === "answer" ? (
            <AnswerCard key={`a-${item.at}-${item.entry.answer.question}`} answer={item.entry.answer} />
          ) : (
            <FailedCard key={`f-${item.at}-${item.failed.question}`} failed={item.failed} />
          ),
        )}
      </div>
    </div>
  );
}
