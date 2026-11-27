"use client";

import { useSyncExternalStore } from "react";

/**
 * The visitor's reduced-motion setting, hydration-safe. motion's useReducedMotion reads matchMedia during the
 * first client render, so for a visitor with reduced motion on, the first client render differed from the
 * server HTML (React error #418). Here the server and the hydrating render both see `false`; React then
 * re-renders with the real value, and later changes to the setting are followed too.
 */
const QUERY = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void): () => void {
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

const snapshot = () => window.matchMedia(QUERY).matches;
const serverSnapshot = () => false;

export function useReduceMotion(): boolean {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
