/**
 * Theme choice: "system" follows the operating system; "light" and "dark" pin it.
 * The choice lives in localStorage and is mirrored as data-theme on <html>; globals.css maps data-theme to
 * `color-scheme`, which every light-dark() token follows. Every storage access is guarded: private windows
 * and blocked storage throw, and the app must still render.
 */
export type ThemeChoice = "system" | "light" | "dark";

export const THEME_KEY = "two-key-theme";
const CHANGE_EVENT = "two-key-theme-change";

function isPinned(value: unknown): value is "light" | "dark" {
  return value === "light" || value === "dark";
}

export function readTheme(): ThemeChoice {
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    return isPinned(stored) ? stored : "system";
  } catch {
    return "system";
  }
}

/** Sets data-theme on <html> (or removes it for "system"). */
export function applyTheme(choice: ThemeChoice): void {
  const root = document.documentElement;
  if (isPinned(choice)) root.setAttribute("data-theme", choice);
  else root.removeAttribute("data-theme");
}

export function saveTheme(choice: ThemeChoice): void {
  try {
    if (isPinned(choice)) window.localStorage.setItem(THEME_KEY, choice);
    else window.localStorage.removeItem(THEME_KEY);
  } catch {
    // Storage is unavailable (private window, blocked site data): the choice still applies to this page view.
  }
  applyTheme(choice);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** useSyncExternalStore subscriber: another tab (storage) or this tab (custom event) changed the theme. */
export function subscribeTheme(onChange: () => void): () => void {
  const sync = () => {
    applyTheme(readTheme());
    onChange();
  };
  window.addEventListener("storage", sync);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", sync);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

/** Runs in <head> before first paint, so a pinned theme never flashes the wrong colours. */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(THEME_KEY)});if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}})()`;
