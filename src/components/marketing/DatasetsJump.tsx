"use client";

import { ChevronRight } from "lucide-react";
import type { MouseEvent } from "react";
import { DATASETS_ID } from "./datasets";

/** "› Free public datasets for judging": opens the collapsed datasets section and scrolls to it. */
export function DatasetsJump() {
  const jump = (event: MouseEvent<HTMLAnchorElement>) => {
    const target = document.getElementById(DATASETS_ID);
    if (!(target instanceof HTMLDetailsElement)) return;
    event.preventDefault();
    target.open = true;
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    target.querySelector("summary")?.focus({ preventScroll: true });
  };
  return (
    <a
      href={`#${DATASETS_ID}`}
      onClick={jump}
      className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline"
    >
      <ChevronRight aria-hidden className="size-4" strokeWidth={2.25} />
      Free public datasets for judging
    </a>
  );
}
