import { Tip } from "@/components/result/Tip";
import { Badge } from "@/components/ui/Badge";
import type { FailedQuestion } from "./ask-failure";

/** A question that got no answer: it stays in the list with the reason, instead of vanishing. */
export function FailedCard({ failed }: { failed: FailedQuestion }) {
  return (
    <article className="space-y-2 rounded-lg border border-line p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="bad">Not answered</Badge>
        <Tip id="askFailed" />
        <span className="text-sm text-muted">{failed.question}</span>
      </div>
      <p>Not answered: {failed.reason}.</p>
    </article>
  );
}
