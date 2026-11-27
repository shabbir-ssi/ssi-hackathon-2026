/**
 * Splits the spec's Markdown into headings and text blocks for the /spec page. Only headings get structure
 * (so they can be linked and listed); everything else is shown as written, in a monospace block.
 */
export type SpecBlock =
  { kind: "heading"; level: 1 | 2 | 3; text: string; id: string } | { kind: "text"; text: string };

const HEADING = /^(#{1,3})\s+(.*)$/;

export function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function flush(blocks: SpecBlock[], lines: string[]): void {
  const text = lines.join("\n").trim();
  if (text) blocks.push({ kind: "text", text });
  lines.length = 0;
}

export function parseSpec(markdown: string): SpecBlock[] {
  const blocks: SpecBlock[] = [];
  const pending: string[] = [];
  let fenced = false;
  for (const line of markdown.split("\n")) {
    if (line.startsWith("```")) fenced = !fenced;
    const match = fenced ? null : HEADING.exec(line);
    if (!match) {
      pending.push(line);
      continue;
    }
    flush(blocks, pending);
    const text = (match[2] ?? "").trim();
    blocks.push({ kind: "heading", level: (match[1] ?? "#").length as 1 | 2 | 3, text, id: slug(text) });
  }
  flush(blocks, pending);
  return blocks;
}
