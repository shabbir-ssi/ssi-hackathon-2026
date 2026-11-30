import { Card } from "@/components/ui/Card";
import type { AuditResult } from "@/server/workflows/audit";
import { Tip } from "./Tip";

/**
 * The AI analyst's three suggested questions (AC-67) on the Data Analysis tab, as written: each is answerable from
 * the file's own columns and holds no number. Results stored before 2026-11-29 kept the Reporter's questions.
 */
export function SuggestedQuestions({ audit }: { audit: Pick<AuditResult, "questions" | "report"> }) {
  const questions = (audit.questions ?? audit.report.questions ?? []).slice(0, 3);
  if (questions.length === 0) return null;
  return (
    <Card title="Questions to explore" tip={<Tip id="aiQuestions" />}>
      <ul aria-label="Questions to explore" className="list-disc space-y-1 pl-5 text-sm">
        {questions.map((q) => (
          <li key={q}>{q}</li>
        ))}
      </ul>
    </Card>
  );
}
