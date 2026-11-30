import type { Answer, Verdict } from "@/server/workflows/ask";

/** The verdict chip (spec §5.6). */
const LABEL: Record<Verdict, string> = {
  answered: "Answered by AI · SQL on your data",
  outside_file: "Not in this file",
  not_answered: "Not answered",
};

export const verdictLabel = (answer: Pick<Answer, "verdict">): string => LABEL[answer.verdict];

/** "Showing 500 of 1,204 rows." when the table holds fewer rows than the query returned; null otherwise. */
export function rowsNote(answer: Pick<Answer, "result" | "totalRows">): string | null {
  const shown = answer.result?.rows.length ?? 0;
  const total = answer.totalRows ?? shown;
  if (total <= shown) return null;
  return `Showing ${shown.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} rows.`;
}
