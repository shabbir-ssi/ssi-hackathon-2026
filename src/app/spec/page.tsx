import type { Metadata } from "next";
import { parseSpec, type SpecBlock } from "@/lib/spec-doc";
import { readSpec } from "@/server/spec";

/** The binding spec, served by the app so it can be read next to the live product. Shown as written; headings are linkable. */
export const metadata: Metadata = { title: "Spec" };

const HEADING_CLASS = {
  1: "font-heading text-3xl font-bold",
  2: "font-heading text-xl font-semibold pt-4",
  3: "font-heading text-base font-semibold pt-2",
} as const;

function Block({ block }: { block: SpecBlock }) {
  if (block.kind === "text")
    return (
      <pre className="overflow-x-auto rounded-md border border-line bg-surface p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-fg">
        {block.text}
      </pre>
    );
  const Tag = block.level === 1 ? "h1" : block.level === 2 ? "h2" : "h3";
  return (
    <Tag id={block.id} className={`scroll-mt-20 ${HEADING_CLASS[block.level]}`}>
      <a href={`#${block.id}`} className="hover:underline">
        {block.text}
      </a>
    </Tag>
  );
}

export default async function Spec() {
  const blocks = parseSpec(await readSpec());
  const sections = blocks.filter(
    (b): b is Extract<SpecBlock, { kind: "heading" }> => b.kind === "heading" && b.level === 2,
  );
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        The spec this app was built from, as written.{" "}
        <a href="/spec/raw" className="text-accent hover:underline" download="SPEC-S-0001-two-key-app.md">
          Download the Markdown
        </a>
      </p>
      <nav aria-label="Spec sections" className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
        {sections.map((s) => (
          <a key={s.id} href={`#${s.id}`} className="text-muted hover:text-fg">
            {s.text}
          </a>
        ))}
      </nav>
      {blocks.map((b, i) => (
        <Block key={i} block={b} />
      ))}
    </div>
  );
}
