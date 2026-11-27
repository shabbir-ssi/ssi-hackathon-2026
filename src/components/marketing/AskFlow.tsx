import { Badge } from "@/components/ui/Badge";
import { ASK_STEPS } from "./content";

/** The Ask flow as numbered steps; wraps to one column on phones. */
export function AskFlow() {
  return (
    <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {ASK_STEPS.map((step, i) => (
        <li key={step.title} className="rounded-lg border border-line bg-surface p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="font-heading text-sm font-semibold">
              {i + 1}. {step.title}
            </span>
            <Badge tone={step.who === "Code" ? "code" : "model"}>{step.who}</Badge>
          </div>
          <p className="text-sm text-muted">{step.body}</p>
        </li>
      ))}
    </ol>
  );
}
