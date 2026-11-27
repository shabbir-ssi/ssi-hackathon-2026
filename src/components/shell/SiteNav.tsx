"use client";

import { motion } from "motion/react";
import { usePathname } from "next/navigation";
import { isActivePath, NAV_LINKS } from "@/lib/product";
import { MobileMenu } from "./MobileMenu";
import { NavItem, startsExternalGroup } from "./NavItem";

const LINK =
  "relative inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-sm whitespace-nowrap transition-colors duration-150";

/** Inline nav on wide screens, a menu button below lg. `current` is null while the pathname is unknown. */
export function SiteNavView({ current }: { current: string | null }) {
  return (
    <>
      <nav aria-label="Main" className="hidden lg:block">
        <ul className="flex items-center gap-0.5">
          {NAV_LINKS.map((link, i) => {
            const active = isActivePath(link.href, current);
            return (
              <li
                key={link.href}
                className={`relative ${startsExternalGroup(i) ? "ml-2 border-l border-line pl-2" : ""}`}
              >
                <NavItem
                  link={link}
                  active={active}
                  className={`${LINK} ${active ? "text-fg" : "text-muted hover:text-fg"}`}
                />
                {active ? (
                  <motion.span
                    layoutId="nav-active"
                    aria-hidden
                    className="pointer-events-none absolute right-2 bottom-0 left-2 h-0.5 rounded-full bg-accent"
                    transition={{ type: "spring", duration: 0.35, bounce: 0.1 }}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      </nav>
      <MobileMenu current={current} />
    </>
  );
}

/**
 * Reads the pathname for the active state. Under Cache Components usePathname suspends on routes with
 * unknown params (/runs/[id]), so the header renders this inside Suspense with <SiteNavView current={null} />.
 */
export function SiteNav() {
  return <SiteNavView current={usePathname()} />;
}
