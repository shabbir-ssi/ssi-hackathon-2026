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

/** The home page's key points, under the upload card: one claim each, at most 8 words, all true in the code. */
export const KEY_POINTS = [
  { icon: "agents", text: "12 specialised agents on Vercel AI SDK" },
  { icon: "workflow", text: "Durable audits run as Vercel Workflows" },
  { icon: "code", text: "Every number computed by code, never AI" },
  { icon: "keys", text: "Two independent keys check every answer" },
  { icon: "privacy", text: "Personal data masked; secrets stay server-side" },
  { icon: "cost", text: "Spend capped at $0.50 per audit" },
] as const;

/** One main-nav entry: an app route, or a separate document (a write-up) that opens in a new tab. */
export interface NavLink {
  label: string;
  href: string;
  /** True for documents outside the app's pages: opened in a new tab with an arrow. */
  external: boolean;
}

/** Main navigation, in display order: the app's own pages first, then the published write-ups. */
export const NAV_LINKS: readonly NavLink[] = [
  { label: "Audit a file", href: "/", external: false },
  { label: "Features", href: "/features", external: false },
  { label: "Scoring", href: "/scoring", external: false },
  { label: "Why trust this", href: "/trust", external: false },
  // The design write-ups, hosted by the app (public/artifacts) because the claude.ai originals are private.
  { label: "Research Artifact", href: "/artifacts/research.html", external: true },
  { label: "Technical Artifact", href: "/artifacts/technical.html", external: true },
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
