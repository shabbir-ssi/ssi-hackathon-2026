import { AI_DESIGN } from "./ai-design";

/** How the AI is arranged and checked, and what each processor receives: compact cards for "Why trust this". */
export function AiDesign() {
  return (
    <section aria-labelledby="ai-design-title" className="space-y-3">
      <h2 id="ai-design-title" className="font-heading text-xl font-semibold">
        How the AI works and is checked
      </h2>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {AI_DESIGN.parts.map((p) => (
          <li key={p.title} className="rounded-md border border-line bg-surface px-3 py-2.5">
            <h3 className="text-sm font-medium">{p.title}</h3>
            <p className="mt-0.5 text-xs text-muted">{p.text}</p>
          </li>
        ))}
      </ul>
      <h3 className="pt-1 text-sm font-medium">What Claude and TypeSafe receive</h3>
      <ul className="grid gap-2 sm:grid-cols-2">
        {AI_DESIGN.processors.map((p) => (
          <li key={p.name} className="rounded-md border border-line bg-surface px-3 py-2.5">
            <h4 className="text-sm font-medium">{p.name}</h4>
            <p className="mt-0.5 text-xs text-muted">{p.receives}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
