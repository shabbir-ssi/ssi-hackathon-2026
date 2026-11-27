import type { ReactNode } from "react";

/** A bordered surface with an optional title row. */
export function Card({
  title,
  aside,
  children,
  className = "",
}: {
  title?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-lg border border-line bg-surface p-4 sm:p-5 ${className}`}>
      {title ? (
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-heading text-base font-semibold">{title}</h3>
          {aside}
        </div>
      ) : null}
      {children}
    </section>
  );
}
