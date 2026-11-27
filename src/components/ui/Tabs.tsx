"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

/**
 * Accessible tabs (WAI-ARIA tabs pattern): arrow keys, Home and End move between tabs; the tab bar scrolls
 * horizontally on phones instead of wrapping or pushing the page wider.
 */
export interface Tab {
  id: string;
  label: string;
  count?: number;
  content: ReactNode;
}

function useRovingTabs(tabs: Tab[], initial?: string) {
  const [active, setActive] = useState(initial ?? tabs[0]?.id ?? "");
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  function onKey(event: KeyboardEvent, index: number) {
    const moves: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: tabs.length - 1,
    };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const target = (next + tabs.length) % tabs.length;
    setActive(tabs[target]?.id ?? active);
    refs.current[target]?.focus();
  }
  return { active, setActive, refs, onKey };
}

export function Tabs({ tabs, initial }: { tabs: Tab[]; initial?: string }) {
  const { active, setActive, refs, onKey } = useRovingTabs(tabs, initial);
  const base = useId();
  return (
    <div className="min-w-0">
      <div
        role="tablist"
        aria-label="Result panels"
        className="-mx-4 flex gap-1 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0"
      >
        {tabs.map((tab, i) => (
          <button
            key={tab.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            role="tab"
            id={`${base}-tab-${tab.id}`}
            aria-controls={`${base}-panel-${tab.id}`}
            aria-selected={active === tab.id}
            tabIndex={active === tab.id ? 0 : -1}
            onClick={() => setActive(tab.id)}
            onKeyDown={(e) => onKey(e, i)}
            className={`shrink-0 border-b-2 px-3 py-2 text-sm whitespace-nowrap ${active === tab.id ? "border-accent font-medium text-fg" : "border-transparent text-muted hover:text-fg"}`}
          >
            {tab.label}
            {tab.count !== undefined ? (
              <span className="tabular ml-1.5 text-xs text-muted">{tab.count}</span>
            ) : null}
          </button>
        ))}
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`${base}-panel-${tab.id}`}
          aria-labelledby={`${base}-tab-${tab.id}`}
          hidden={active !== tab.id}
          className="pt-4"
        >
          {tab.content}
        </div>
      ))}
    </div>
  );
}
