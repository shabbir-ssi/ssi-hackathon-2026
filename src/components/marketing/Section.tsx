import type { ReactNode } from "react";
import { Table } from "@/components/ui/Table";

/** One titled band of the Features page; `id` is the anchor the section nav links to. */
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

/** A plain text table from content rows: `columns` maps each row key to its header. */
export function TextTable<R extends Record<string, string>>({
  rows,
  columns,
  caption,
}: {
  rows: readonly R[];
  columns: Record<keyof R & string, string>;
  caption: string;
}) {
  const cols = Object.entries(columns).map(([key, label]) => ({ key, label: String(label) }));
  return <Table columns={cols} rows={[...rows]} caption={caption} wrap />;
}
