"use client";

import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { useLayoutEffect, useRef, useSyncExternalStore, type KeyboardEvent } from "react";
import { applyTheme, readTheme, saveTheme, subscribeTheme, type ThemeChoice } from "./theme";

const OPTIONS: { value: ThemeChoice; label: string; Icon: LucideIcon }[] = [
  { value: "system", label: "System theme", Icon: Monitor },
  { value: "light", label: "Light theme", Icon: Sun },
  { value: "dark", label: "Dark theme", Icon: Moon },
];

const MOVES: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

const serverTheme = (): ThemeChoice => "system";

/**
 * System / Light / Dark as a segmented control. It is a WAI-ARIA radio group: one Tab stop, arrow keys move
 * and select, so it never lengthens the keyboard path through the header.
 */
export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribeTheme, readTheme, serverTheme);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  // React's dev remount resets <html> attributes; re-apply the stored choice before paint (no-op in production).
  useLayoutEffect(() => applyTheme(readTheme()), []);
  function onKey(event: KeyboardEvent, index: number) {
    const step = MOVES[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = (index + step + OPTIONS.length) % OPTIONS.length;
    saveTheme(OPTIONS[next]?.value ?? "system");
    refs.current[next]?.focus();
  }
  return (
    <div
      role="radiogroup"
      aria-label="Colour theme"
      className="flex items-center rounded-full border border-line bg-surface p-0.5"
    >
      {OPTIONS.map(({ value, label, Icon }, i) => {
        const checked = theme === value;
        return (
          <button
            key={value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={label}
            title={label}
            tabIndex={checked ? 0 : -1}
            onClick={() => saveTheme(value)}
            onKeyDown={(e) => onKey(e, i)}
            className={`relative grid size-7 place-items-center rounded-full transition-colors duration-150 ${checked ? "text-fg" : "text-muted hover:text-fg"}`}
          >
            {checked ? (
              <motion.span
                layoutId="theme-toggle-thumb"
                className="absolute inset-0 rounded-full bg-sunken ring-1 ring-line"
                transition={{ type: "spring", duration: 0.3, bounce: 0.15 }}
              />
            ) : null}
            <Icon aria-hidden className="relative size-3.5" strokeWidth={2} />
          </button>
        );
      })}
    </div>
  );
}
