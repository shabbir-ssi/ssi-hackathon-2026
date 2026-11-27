"use client";

import { Menu, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useId, useRef, useState, type RefObject } from "react";
import { isActivePath, NAV_LINKS } from "@/lib/product";
import { NavItem, startsExternalGroup } from "./NavItem";

const LINK = "flex items-center gap-1.5 rounded-md px-3 py-2.5 text-base transition-colors duration-150";

/** Escape closes and returns focus to the button; a press outside the panel and button closes too. */
function useDismiss(
  open: boolean,
  close: () => void,
  button: RefObject<HTMLButtonElement | null>,
  panel: RefObject<HTMLDivElement | null>,
) {
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>("a")?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      close();
      button.current?.focus();
    }
    function onPointer(event: PointerEvent) {
      const target = event.target as Node;
      if (panel.current?.contains(target) || button.current?.contains(target)) return;
      close();
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open, close, button, panel]);
}

/** The phone and tablet nav: a menu button that drops a sheet below the sticky header. */
export function MobileMenu({ current }: { current: string | null }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const panelId = useId();
  useDismiss(open, close, button, panel);
  return (
    <div className="lg:hidden">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((o) => !o)}
        className="grid size-9 place-items-center rounded-md border border-line bg-surface text-fg transition-transform duration-150 active:scale-95"
      >
        {open ? <X aria-hidden className="size-4" /> : <Menu aria-hidden className="size-4" />}
      </button>
      <AnimatePresence>
        {open ? (
          <motion.div
            ref={panel}
            id={panelId}
            key="menu"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="absolute inset-x-0 top-full border-b border-line bg-surface shadow-lift"
          >
            <nav aria-label="Main" className="mx-auto max-w-6xl px-4 py-3">
              <ul className="grid gap-0.5">
                {NAV_LINKS.map((link, i) => {
                  const active = isActivePath(link.href, current);
                  return (
                    <li
                      key={link.href}
                      className={startsExternalGroup(i) ? "mt-2 border-t border-line pt-2" : ""}
                    >
                      <NavItem
                        link={link}
                        active={active}
                        onNavigate={close}
                        className={`${LINK} ${active ? "bg-sunken font-medium text-fg" : "text-muted hover:bg-sunken hover:text-fg"}`}
                      />
                    </li>
                  );
                })}
              </ul>
            </nav>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
