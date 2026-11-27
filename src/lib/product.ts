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
