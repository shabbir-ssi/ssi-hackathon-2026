"use client";

import { animate, motion, useInView, useMotionValue, useTransform } from "motion/react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { useReduceMotion } from "./use-reduce-motion";

/** Same digits as the final value: integers stay integers, decimals keep their places. */
function formatter(value: number): (n: number) => string {
  const places = Number.isInteger(value) ? 0 : (String(value).split(".")[1]?.length ?? 0);
  return (n) => (places === 0 ? String(Math.round(n)) : n.toFixed(places));
}

function onScreen(el: Element): boolean {
  const box = el.getBoundingClientRect();
  return box.bottom > 0 && box.top < window.innerHeight;
}

/**
 * A number that counts up from zero when it first scrolls into view. The server renders the final value, and
 * a figure already on screen at load is left alone, so nothing flashes; reduced motion also leaves it alone.
 */
export function CountUp({ value, duration = 0.6 }: { value: number; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const armed = useRef(false);
  const shown = useMotionValue(value);
  const text = useTransform(shown, formatter(value));
  const inView = useInView(ref, { once: true });
  const reduced = useReduceMotion();
  useLayoutEffect(() => {
    const el = ref.current;
    armed.current = Boolean(el && !reduced && value !== 0 && !onScreen(el));
    shown.jump(armed.current ? 0 : value);
  }, [value, reduced, shown]);
  useEffect(() => {
    if (!inView || !armed.current) return;
    armed.current = false;
    const controls = animate(shown, value, { duration, ease: [0.22, 1, 0.36, 1] });
    return () => controls.stop();
  }, [inView, value, duration, shown]);
  return <motion.span ref={ref}>{text}</motion.span>;
}
