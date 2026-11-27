import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { NAV_LINKS, type NavLink } from "@/lib/product";

/**
 * One main-nav link. App routes use <Link> and carry aria-current on the active page; outside pages open in
 * a new tab, say so to screen readers, and show a small arrow.
 */
export function NavItem({
  link,
  active,
  className,
  onNavigate,
}: {
  link: NavLink;
  active: boolean;
  className: string;
  onNavigate?: () => void;
}) {
  if (link.external) {
    return (
      <a
        href={link.href}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
        onClick={onNavigate}
      >
        {link.label}
        <ArrowUpRight aria-hidden className="size-3.5 shrink-0 opacity-70" strokeWidth={2} />
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    );
  }
  return (
    <Link
      href={link.href}
      aria-current={active ? "page" : undefined}
      className={className}
      onClick={onNavigate}
    >
      {link.label}
    </Link>
  );
}

/** True for the first outside link, where the nav draws a divider between app pages and write-ups. */
export function startsExternalGroup(index: number): boolean {
  return Boolean(NAV_LINKS[index]?.external) && !NAV_LINKS[index - 1]?.external;
}
