import { Bot, KeyRound, ShieldCheck, Zap, type LucideIcon } from "lucide-react";
import { KEY_FACTS, KEY_POINTS } from "@/lib/product";

const ICONS: Record<(typeof KEY_POINTS)[number]["icon"], LucideIcon> = {
  system1: Zap,
  agents: Bot,
  verify: ShieldCheck,
  keys: KeyRound,
};

/** System 1 colours amber, Claude ink blue, code green (spec §5.6); the two keys are code's comparison. */
const INK: Record<(typeof KEY_POINTS)[number]["icon"], string> = {
  system1: "text-warn",
  agents: "text-model",
  verify: "text-accent",
  keys: "text-accent",
};

/** The flow under the upload card: Jev decides fast, Claude reasons, code verifies, two keys answer Ask. */
export function KeyPoints() {
  return (
    <div className="space-y-1.5">
      <ol aria-label="How it works" className="grid gap-2 sm:grid-cols-2">
        {KEY_POINTS.map((point, i) => {
          const Icon = ICONS[point.icon];
          return (
            <li key={point.icon} className="flex gap-2.5 rounded-md border border-line bg-surface px-3 py-2">
              <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${INK[point.icon]}`} strokeWidth={2} />
              <span className="min-w-0">
                <span className="block text-sm font-medium">
                  <span className="tabular mr-1 font-mono text-xs text-muted">{i + 1}</span>
                  {point.title}
                </span>
                <span className="block text-xs leading-snug text-muted">{point.text}</span>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="text-xs text-muted">{KEY_FACTS}</p>
    </div>
  );
}
