import type { AuditResult } from "@/server/workflows/audit";
import { retentionText } from "@/lib/product";

/** What this result can't tell you, stated plainly. */
export function RisksPanel({ audit }: { audit: AuditResult }) {
  const items = [
    "Accuracy is not measured: checking values against the real world needs a trusted reference source, which the file doesn't contain.",
    "Statistical patterns are observations, not causes. A trend or outlier needs a person to explain it.",
    "HR screening flags (impact ratio, pay gap) are prompts for HR review, not findings of discrimination. Groups under 5 people are hidden.",
    "The AI decided the domain, designed the cube and wrote the prose; no calculation can prove the domain, so it carries no tick. Every number was computed and re-checked by code, but a model can still describe a correct number in a misleading way.",
    ...audit.notRun.map((n) =>
      n.reason
        ? `“${n.title}” did not run: it ${n.reason}.`
        : `“${n.title}” did not run: the file has no ${n.missing.join(", ")} column.`,
    ),
    `Uploads and everything derived from them are deleted after ${retentionText}. The original file never left your browser.`,
  ];
  return (
    <ul className="list-disc space-y-2 pl-5 text-sm">
      {items.map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>
  );
}
