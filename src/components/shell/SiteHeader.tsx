import Link from "next/link";
import { Suspense } from "react";
import { PRODUCT } from "@/lib/product";
import { SiteNav, SiteNavView } from "./SiteNav";
import { ThemeToggle } from "./ThemeToggle";

/** Sticky, translucent header: wordmark, main nav (a menu below lg), theme switch. */
export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-bg/80 backdrop-blur-md backdrop-saturate-150 supports-[backdrop-filter]:bg-bg/70">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4">
        <Link
          href="/"
          className="group mr-auto flex items-center gap-2 font-heading text-base font-bold tracking-tight"
        >
          <KeyMark />
          <span className="xl:hidden">{PRODUCT.short}</span>
          <span className="hidden xl:inline">{PRODUCT.name}</span>
        </Link>
        <Suspense fallback={<SiteNavView current={null} />}>
          <SiteNav />
        </Suspense>
        <ThemeToggle />
      </div>
    </header>
  );
}

/** Two offset squares: one green (code), one blue (model) — the two keys. */
function KeyMark() {
  return (
    <span aria-hidden className="relative block size-4">
      <span className="absolute top-0 left-0 size-2.5 rounded-[3px] bg-accent transition-transform duration-200 ease-out group-hover:-translate-x-px group-hover:-translate-y-px" />
      <span className="absolute right-0 bottom-0 size-2.5 rounded-[3px] bg-model transition-transform duration-200 ease-out group-hover:translate-x-px group-hover:translate-y-px" />
    </span>
  );
}
