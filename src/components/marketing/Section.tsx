import type { ReactNode } from "react";

/** One titled band of a long page (Home, Scoring); `id` is the anchor the section nav links to. */
export function Section({
  id,
  title,
  intro,
  children,
}: {
  id: string;
  title: string;
  intro?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-20 space-y-3">
      <div className="max-w-3xl space-y-1">
        <h2 id={`${id}-title`} className="font-heading text-xl font-semibold">
          {title}
        </h2>
        {intro ? <p className="text-sm text-muted">{intro}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** Anchor links to each section; scrolls inside itself on phones, wraps on wider screens. */
export function SectionNav({ items }: { items: { id: string; title: string }[] }) {
  return (
    <nav aria-label="On this page" className="max-w-full overflow-x-auto">
      <ul className="flex min-w-max gap-2 text-sm sm:min-w-0 sm:flex-wrap">
        {items.map((item) => (
          <li key={item.id}>
            <a
              href={`#${item.id}`}
              className="block rounded-md border border-line px-3 py-1.5 text-muted hover:text-fg"
            >
              {item.title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
