"use client";

import { Info } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useReducer, useRef, type Dispatch, type RefObject } from "react";
import { createPortal } from "react-dom";
import { placeTip, tipWidth } from "./place-tip";
import { TIP_CLOSED, tipOpen, tipReducer, type TipEvent } from "./tip-state";
import { useReduceMotion } from "./use-reduce-motion";

/**
 * A small "i" next to a heading that explains it in one line. It opens on mouse hover, on keyboard focus and on
 * tap; Escape, a tap outside, a scroll or a resize close it. The bubble is portalled to <body> with fixed
 * position, so it never shifts the layout or gets clipped, and is placed inside the viewport (place-tip.ts).
 */
interface Props {
  /** The trigger's accessible name, e.g. "About Checks run". */
  label: string;
  /** The one-line explanation shown in the bubble. */
  text: string;
}

/** Writes the bubble's place straight into its style, so opening never re-renders the page. */
function position(trigger: HTMLElement, el: HTMLElement) {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  el.style.maxWidth = `${tipWidth(viewport.width)}px`;
  const size = { width: el.offsetWidth, height: el.offsetHeight };
  const place = placeTip(trigger.getBoundingClientRect(), size, viewport);
  el.style.top = `${place.top}px`;
  el.style.left = `${place.left}px`;
  el.dataset.side = place.side;
  el.style.visibility = "visible";
}

/** Places the open bubble before paint. */
function usePlacement(
  open: boolean,
  trigger: RefObject<HTMLElement | null>,
  bubble: RefObject<HTMLElement | null>,
) {
  useLayoutEffect(() => {
    if (open && trigger.current && bubble.current) position(trigger.current, bubble.current);
  }, [open, trigger, bubble]);
}

function useDismiss(open: boolean, trigger: RefObject<HTMLElement | null>, dispatch: Dispatch<TipEvent>) {
  useEffect(() => {
    if (!open) return;
    const close = () => dispatch("close");
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const onDown = (e: PointerEvent) => !trigger.current?.contains(e.target as Node) && close();
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open, trigger, dispatch]);
}

export function InfoTip({ label, text }: Props) {
  const [state, dispatch] = useReducer(tipReducer, TIP_CLOSED);
  const open = tipOpen(state);
  const id = useId();
  const reduce = useReduceMotion();
  const trigger = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  usePlacement(open, trigger, bubble);
  useDismiss(open, trigger, dispatch);
  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-describedby={open ? id : undefined}
        data-info-tip=""
        onPointerEnter={(e) => e.pointerType === "mouse" && dispatch("enter")}
        onPointerLeave={(e) => e.pointerType === "mouse" && dispatch("leave")}
        onFocus={(e) => e.currentTarget.matches(":focus-visible") && dispatch("focus")}
        onBlur={() => dispatch("blur")}
        onClick={(e) => {
          e.preventDefault();
          dispatch("toggle");
        }}
        className={`relative inline-flex size-4 shrink-0 items-center justify-center rounded-full align-middle transition-colors duration-150 before:absolute before:-inset-1.5 before:content-[''] hover:text-fg ${open ? "text-fg" : "text-muted"}`}
      >
        <Info aria-hidden className="size-3.5" strokeWidth={2} />
      </button>
      {open
        ? createPortal(
            <span
              ref={bubble}
              role="tooltip"
              id={id}
              style={{ top: 0, left: 0, visibility: "hidden" }}
              className={`pointer-events-none fixed z-50 block w-max rounded-md border border-line bg-surface px-3 py-2 text-left text-xs leading-relaxed font-normal tracking-normal text-pretty text-fg normal-case shadow-lift ${reduce ? "" : "tip-in"}`}
            >
              {text}
            </span>,
            document.body,
          )
        : null}
    </>
  );
}
