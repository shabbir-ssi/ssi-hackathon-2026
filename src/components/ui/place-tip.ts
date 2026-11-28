/**
 * Where a tooltip bubble goes: centred under its trigger, above it when there is no room below, and always
 * at least `MARGIN` px inside the viewport, so it never overflows a 375 px phone.
 */
export interface Box {
  top: number;
  bottom: number;
  left: number;
  width: number;
}

export interface Placement {
  top: number;
  left: number;
  side: "below" | "above";
}

export const TIP_MAX_WIDTH = 280;
const MARGIN = 8;
const GAP = 6;

/** The bubble's width for a viewport: at most 280 px, and never wider than the screen minus its margins. */
export const tipWidth = (viewportWidth: number): number =>
  Math.max(0, Math.min(TIP_MAX_WIDTH, viewportWidth - 2 * MARGIN));

export function placeTip(
  trigger: Box,
  bubble: { width: number; height: number },
  viewport: { width: number; height: number },
): Placement {
  const centred = trigger.left + trigger.width / 2 - bubble.width / 2;
  const left = Math.max(MARGIN, Math.min(centred, viewport.width - bubble.width - MARGIN));
  const below = trigger.bottom + GAP;
  const above = trigger.top - GAP - bubble.height;
  const fitsBelow = below + bubble.height <= viewport.height - MARGIN;
  if (fitsBelow || above < MARGIN) return { top: Math.max(MARGIN, below), left, side: "below" };
  return { top: above, left, side: "above" };
}
