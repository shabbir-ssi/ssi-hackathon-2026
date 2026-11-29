"use client";

import { Badge } from "@/components/ui/Badge";
import { WHO_LABEL, WHO_TONE } from "./badges";
import { BandLegend } from "./BandChip";
import {
  Bot,
  Box,
  Check,
  CircleCheck,
  CirclePause,
  ListChecks,
  Search,
  Table2,
  TriangleAlert,
  X,
  type LucideIcon,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { DetailRow } from "./DetailRow";
import { Tip } from "./Tip";
import { clock, type FeedIcon, type FeedItem, type FeedTone } from "./live-feed";

/**
 * The activity log, newest first: time since the run started, an icon, and one plain sentence per event.
 * Every row with more to say opens: a model call shows the agent's reply (or the exact error and what happens
 * next) with its usage; other events show the facts they carry.
 */
const ICONS: Record<FeedIcon, LucideIcon> = {
  call: Bot,
  data: Table2,
  cube: Box,
  plan: ListChecks,
  finding: Search,
  check: Check,
  cross: X,
  flag: TriangleAlert,
  done: CircleCheck,
  pause: CirclePause,
};

const ICON_INK: Record<FeedTone, string> = {
  neutral: "text-muted",
  model: "text-model",
  good: "text-accent",
  warn: "text-warn",
  bad: "text-bad",
};

interface Props {
  items: FeedItem[];
  startMs: number | null;
  reduce: boolean;
}

function Summary({ item, startMs }: { item: FeedItem; startMs: number | null }) {
  const Icon = ICONS[item.icon];
  const offset = startMs === null ? null : Date.parse(item.timestamp) - startMs;
  const ink = item.icon === "call" ? "text-muted" : "text-fg";
  return (
    <span className="grid grid-cols-[2.75rem_0.875rem_minmax(0,1fr)] items-start gap-x-2">
      <span className="tabular pt-px text-right font-mono text-[11px] text-muted">
        {offset === null ? "" : `+${clock(offset)}`}
      </span>
      <Icon aria-hidden className={`mt-0.5 size-3.5 ${ICON_INK[item.tone]}`} />
      <span className={`text-[12.5px] leading-snug ${ink}`}>
        <Badge tone={WHO_TONE[item.who]}>{WHO_LABEL[item.who]}</Badge> {item.text}
      </span>
    </span>
  );
}

function Line({ item, startMs, reduce }: { item: FeedItem; startMs: number | null; reduce: boolean }) {
  return (
    <motion.li
      layout={reduce ? false : "position"}
      initial={reduce ? false : { opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
    >
      <DetailRow
        summary={<Summary item={item} startMs={startMs} />}
        detail={item.detail}
        inset="pl-[3.5rem]"
      />
    </motion.li>
  );
}

export function LiveFeed({ items, startMs, reduce }: Props) {
  const newestFirst = [...items].reverse();
  return (
    <section aria-label="Activity" className="flex min-w-0 flex-col">
      <div className="flex items-baseline justify-between gap-2">
        <span className="flex items-center gap-1">
          <h3 className="text-xs font-medium text-fg">Activity</h3>
          <Tip id="liveActivity" />
        </span>
        <span className="tabular text-[11px] text-muted">
          {items.length} events · newest first · open a row for detail
        </span>
      </div>
      {items.some((i) => i.who === "system1") ? (
        <div className="mt-1">
          <BandLegend />
        </div>
      ) : null}
      {items.length === 0 ? (
        <p className="mt-2 text-[12.5px] text-muted">Waiting for the first event…</p>
      ) : (
        <ol className="mt-1.5 max-h-[26rem] overflow-y-auto overscroll-contain pr-1">
          <AnimatePresence initial={false}>
            {newestFirst.map((item) => (
              <Line key={item.seq} item={item} startMs={startMs} reduce={reduce} />
            ))}
          </AnimatePresence>
        </ol>
      )}
    </section>
  );
}
