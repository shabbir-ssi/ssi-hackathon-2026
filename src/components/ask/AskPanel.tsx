"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Toast } from "@/components/ui/Toast";
import { PasscodeForm } from "@/components/upload/PasscodeForm";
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
  const [needPasscode, setNeedPasscode] = useState<string | null>(null);

  async function ask(text: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...target, question: text }),
    });
    setBusy(false);
    if (res.status === 401) return (setNeedPasscode(text), false);
    const body = (await res.json()) as AnswerResponse & { error?: { message: string } };
    if (!res.ok) return (setError(body.error?.message ?? "That question couldn't be answered."), false);
    add(body);
    return true;
  }

  function retryAfterPasscode() {
    const pending = needPasscode;
    setNeedPasscode(null);
    if (pending) void ask(pending);
  }

  return { entries, busy, error, needPasscode, ask, retryAfterPasscode };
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
  return (
    <div className="flex flex-wrap gap-2">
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
  const { entries, busy, error, needPasscode, ask, retryAfterPasscode } = useAsk(target);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (question.trim() && (await ask(question.trim()))) setQuestion("");
  };

  if (needPasscode) return <PasscodeForm onDone={retryAfterPasscode} />;
  return (
    <div className="space-y-4">
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="question" className="sr-only">
          Your question
        </label>
        <input
          id="question"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={500}
          placeholder="Ask about totals, rankings, trends or comparisons"
          className="min-h-10 flex-1 rounded-md border border-line bg-surface px-3 text-sm"
        />
        <Button type="submit" disabled={busy || !question.trim()}>
          {busy ? "Working…" : "Ask"}
        </Button>
      </form>
      <Suggestions items={suggestions} disabled={busy} onPick={(q) => void ask(q)} />
      <Toast message={error} tone="bad" />
      <div className="space-y-3">
        {entries.map((e) => (
          <AnswerCard key={`${e.savedAt}-${e.answer.question}`} answer={e.answer} />
        ))}
      </div>
    </div>
  );
}
