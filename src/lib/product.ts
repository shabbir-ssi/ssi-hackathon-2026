/** Product facts shown across the app, defined once. */
export const PRODUCT = {
  name: "Two-Key Data Auditor",
  short: "Two-Key",
  /** Uploads and everything made from them are deleted after this long (daily cron). */
  retentionHours: 72,
  tagline:
    "Audit a business CSV file and ask it questions. AI reads the file; code computes and checks every number.",
  description: [
    "Two-Key Data Auditor audits a general ledger journal, a sales order export or an employee list saved as CSV, says what is wrong with it with the proof beside each finding, and answers your questions about it.",
    "AI agents read the file and explain it; tested code computes every number, runs every check on every column, and marks each AI claim as verified, unsupported or not checkable.",
    "Every answer is worked out two independent ways and compared before you see it.",
    "Personal data is masked, files are parsed in your browser, and everything is deleted after 72 hours.",
    "The result is an audit you can trust and explain, not a confident guess.",
  ],
} as const;

export const retentionText = `${PRODUCT.retentionHours} hours`;

/** The disclosure line beside the upload box, worded as spec §5.6 gives it (AC-60). */
export const DISCLOSURE = `To read your file, column names and a few masked sample values are sent to Claude and to TypeSafe's Jev. Rows stay on our server. Results are listed under Recent audits for ${retentionText}, so do not upload confidential files.`;

/** The home page's key points, under the upload card: one claim each, at most 8 words, all true in the code. */
export const KEY_POINTS = [
  { icon: "agents", text: "11 AI agents on Vercel AI SDK" },
  { icon: "standards", text: "Industry standards: Kimball, NIST, ISO 30414, OWASP" },
  { icon: "reasoning", text: "AI agents reason; tested code computes every figure" },
  { icon: "verify", text: "Four-eyes verification: answers independently cross-checked" },
  { icon: "privacy", text: "Personal data masked; secrets stay server-side" },
  { icon: "value", text: "Audit-ready findings in minutes, for cents" },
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
  { label: "Scoring", href: "/scoring", external: false },
  { label: "Why trust this", href: "/trust", external: false },
  // The design write-ups, hosted by the app (public/artifacts) because the claude.ai originals are private.
  { label: "Design Artifact", href: "/artifacts/design.html", external: true },
  { label: "Technical Artifact", href: "/artifacts/technical.html", external: true },
  { label: "Spec File", href: "/spec", external: true },
];

/** The binding spec, served by the app at /spec (formatted) and /spec/raw (Markdown) — the repo is private. */
export const SPEC_FILE = "docs/specs/SPEC-S-0001-two-key-app.md";

/** Documents (the spec, the hosted artifacts) and outside sites open in a new tab; app pages open in place. */
export function opensInNewTab(href: string): boolean {
  return href === "/spec" || href.startsWith("/artifacts/") || /^https?:\/\//.test(href);
}

/** True when `href` is the page at `pathname` or one of its children ("/" only matches itself). */
export function isActivePath(href: string, pathname: string | null): boolean {
  if (!pathname) return false;
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}
