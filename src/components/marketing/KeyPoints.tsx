import { BadgeCheck, Bot, BrainCircuit, Eye, ShieldCheck, TrendingUp, type LucideIcon } from "lucide-react";
import { KEY_POINTS } from "@/lib/product";

const ICONS: Record<(typeof KEY_POINTS)[number]["icon"], LucideIcon> = {
  agents: Bot,
  standards: BadgeCheck,
  reasoning: BrainCircuit,
  verify: Eye,
  privacy: ShieldCheck,
  value: TrendingUp,
};

/** Six short claims under the upload card: what the app is built on and what it guarantees. */
export function KeyPoints() {
  return (
    <ul aria-label="Key points" className="grid gap-2 sm:grid-cols-2">
      {KEY_POINTS.map((point) => {
        const Icon = ICONS[point.icon];
        return (
          <li
            key={point.icon}
            className="flex items-center gap-2.5 rounded-md border border-line bg-surface px-3 py-2 text-sm"
          >
            <Icon aria-hidden className="size-4 shrink-0 text-accent" strokeWidth={2} />
            <span>{point.text}</span>
          </li>
        );
      })}
    </ul>
  );
}
