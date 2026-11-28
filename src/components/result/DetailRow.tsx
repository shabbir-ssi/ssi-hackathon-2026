import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { DetailBody } from "./DetailBody";
import type { FeedDetail } from "./feed-detail";

/**
 * A row that opens to show its detail: a native <details>, so it is a keyboard-operable button with its
 * expanded state announced, works before hydration, and keeps its open state while the feed re-renders.
 * The height eases open where the browser can animate `::details-content`; reduced motion snaps it.
 * A row without detail renders the same line with an empty chevron slot, so the columns stay aligned.
 */
interface Props {
  summary: ReactNode;
  detail: FeedDetail | null;
  /** Left padding of the opened body, to line it up with the summary's text column. */
  inset?: string;
}

const LINE = "flex items-start gap-1.5 rounded-md px-1 py-1";
const CHEVRON = "mt-0.5 size-3.5 shrink-0";

export function DetailRow({ summary, detail, inset = "" }: Props) {
  if (!detail)
    return (
      <div className={LINE}>
        <div className="min-w-0 flex-1">{summary}</div>
        <span aria-hidden className={CHEVRON} />
      </div>
    );
  return (
    <details className="group/row [interpolate-size:allow-keywords] details-content:h-0 details-content:overflow-clip open:details-content:h-auto motion-safe:details-content:transition-[height,content-visibility] motion-safe:details-content:duration-200 motion-safe:details-content:ease-out motion-safe:details-content:[transition-behavior:allow-discrete]">
      <summary
        className={`${LINE} cursor-pointer list-none select-none hover:bg-sunken group-open/row:bg-sunken/60 [&::-webkit-details-marker]:hidden`}
      >
        <div className="min-w-0 flex-1">{summary}</div>
        <ChevronRight
          aria-hidden
          className={`${CHEVRON} text-muted group-open/row:rotate-90 motion-safe:transition-transform motion-safe:duration-200`}
        />
      </summary>
      <div className={`pt-1.5 pr-1 pb-2.5 ${inset}`}>
        <DetailBody detail={detail} />
      </div>
    </details>
  );
}
