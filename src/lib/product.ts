/** Product facts shown across the app, defined once. */
export const PRODUCT = {
  name: "Two-Key Data Auditor",
  short: "Two-Key",
  /** Uploads and everything made from them are deleted after this long (daily cron). */
  retentionHours: 72,
  tagline:
    "Audit any business file and ask it questions. Every number is computed twice and shown with its working.",
  description: [
    "Two-Key Data Auditor checks any business file — a ledger, invoice list, sales export, HR list or timesheet — for errors and risks, then answers your questions about it.",
    "AI agents plan the work, but every number is computed by code, and every answer is worked out two independent ways and compared before you see it.",
    "Each finding is re-checked before it is shown, with the method, the exact cells and the proof alongside.",
    "Personal data is masked, files are parsed in your browser, and everything is deleted after 72 hours.",
    "The result is an audit you can trust and explain, not a confident guess.",
  ],
} as const;

export const retentionText = `${PRODUCT.retentionHours} hours`;

/** One main-nav entry: an app route, or an outside page that opens in a new tab. */
export interface NavLink {
  label: string;
  href: string;
  external: boolean;
}

/** Main navigation, in display order: the app's own pages first, then the published write-ups. */
export const NAV_LINKS: readonly NavLink[] = [
  { label: "Audit a file", href: "/", external: false },
  { label: "Features", href: "/features", external: false },
  { label: "Scoring", href: "/scoring", external: false },
  { label: "Why trust this", href: "/trust", external: false },
  { label: "Research Artifact", href: "https://claude.ai/artifact/2G9yv2t32hiN78gWueXRht", external: true },
  { label: "Technical Artifact", href: "https://claude.ai/artifact/MnPGWKZ3Wcs2gZfjbEaTWw", external: true },
  { label: "Spec File", href: "/spec", external: false },
];

/** The binding spec, served by the app at /spec (formatted) and /spec/raw (Markdown) — the repo is private. */
export const SPEC_FILE = "docs/specs/SPEC-S-0001-two-key-app.md";

/** True when `href` is the page at `pathname` or one of its children ("/" only matches itself). */
export function isActivePath(href: string, pathname: string | null): boolean {
  if (!pathname) return false;
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}
