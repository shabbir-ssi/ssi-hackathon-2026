"use client";

import { useCallback, useEffect, useState } from "react";
import type { AnswerResponse } from "@/server/workflows/ask-context";
import {
  historyKey,
  loadHistory,
  mergeHistory,
  saveHistory,
  type AskTarget,
  type HistoryStorage,
  type StoredAnswer,
} from "./ask-history";

/** localStorage, or null when the browser blocks it (reading `window.localStorage` itself can throw). */
function browserStorage(): HistoryStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * The panel's answers, newest first, kept in localStorage per target so they survive a refresh. Loaded after
 * mount (the server render has no storage), saved on every new answer.
 */
export function useAskHistory(target: AskTarget) {
  const key = historyKey(target);
  const [entries, setEntries] = useState<StoredAnswer[]>([]);

  useEffect(() => {
    const storage = browserStorage();
    const now = Date.now();
    const stored = loadHistory(storage, target, now);
    // Writing back what was read prunes expired or malformed entries from the browser.
    saveHistory(storage, target, stored, now);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- storage only exists after hydration
    setEntries((current) => mergeHistory(current, stored, now));
    // `key` identifies the target; the object itself is rebuilt on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const add = useCallback(
    (answer: AnswerResponse) => {
      const now = Date.now();
      setEntries((current) => {
        const next = mergeHistory([{ savedAt: now, answer }], current, now);
        saveHistory(browserStorage(), target, next, now);
        return next;
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );

  return { entries, add };
}
