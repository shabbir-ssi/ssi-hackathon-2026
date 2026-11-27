import type { ReactNode } from "react";

/** Lift on hover for cards that are, or wrap, a link or control. Shared with link tiles elsewhere. */
export const INTERACTIVE_SURFACE =
  "transition-[transform,box-shadow,border-color] duration-200 ease-out hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lift motion-reduce:hover:translate-y-0";

/** A bordered surface with an optional title row. `interactive` adds the hover lift. */
export function Card({
  title,
  aside,
  children,
  className = "",
  interactive = false,
}: {
  title?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  interactive?: boolean;
}) {
  return (
    <section
      className={`rounded-lg border border-line bg-surface p-4 sm:p-5 ${interactive ? INTERACTIVE_SURFACE : ""} ${className}`}
    >
      {title ? (
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-heading text-base font-semibold tracking-tight">{title}</h3>
          {aside}
        </div>
      ) : null}
      {children}
    </section>
  );
}
