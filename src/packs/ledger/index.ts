import { benfordCheck, role, ruleCheck } from "../common";
import { distinct, total } from "../measures";
import type { Pack } from "../types";

/** General ledger: journal lines; trial balance as a snapshot. Journal-entry tests follow common audit practice. */
export const ledger: Pack = {
  id: "ledger",
  label: "General ledger",
  rowType: "transaction; snapshot for trial balance",
  roles: [
    role("entry", "Journal entry", /journal|entry|^je_?(no|id)?$|voucher|document_?(no|id)/i, {
      required: true,
    }),
    role("account", "Account", /account|^gl$|gl_?account/i, { required: true }),
    role("date", "Posting date", /posting_date|post_date|entry_date|^date$/i, { type: "date" }),
    role("debit", "Debit", /debit|^dr$/i, { type: "number", required: true }),
    role("credit", "Credit", /credit|^cr$/i, { type: "number", required: true }),
    role("user", "Posted by", /user|posted_by|created_by|preparer|entered_by/i),
    role("close_date", "Period close date", /close_date|closing_date|period_close/i, { type: "date" }),
  ],
  checks: [
    ruleCheck("Debits equal credits in every journal entry", ["entry", "debit", "credit"], (m) => ({
      kind: "group_balance",
      group: m.entry,
      debit: m.debit,
      credit: m.credit,
    })),
    ruleCheck("Trial balance nets to zero", ["debit", "credit"], (m) => ({
      kind: "group_balance",
      debit: m.debit,
      credit: m.credit,
    })),
    ruleCheck("Period-end entries (last 3 days of a month)", ["date"], (m) => ({
      kind: "period_end",
      column: m.date,
      days: 3,
    })),
    ruleCheck("Post-closing entries", ["date", "close_date"], (m) => ({
      kind: "compare",
      left: m.date,
      op: "<=",
      right: m.close_date,
    })),
    ruleCheck("Unusual accounts (under 1% of lines)", ["account"], (m) => ({
      kind: "rare",
      column: m.account,
      maxShare: 0.01,
    })),
    ruleCheck("Unusual users (under 1% of lines)", ["user"], (m) => ({
      kind: "rare",
      column: m.user,
      maxShare: 0.01,
    })),
    ruleCheck("Round amounts (multiples of 1,000)", ["debit"], (m) => ({
      kind: "round",
      column: m.debit,
      multiple: 1000,
    })),
    benfordCheck("debit"),
  ],
  metrics: [
    {
      id: "total_debits",
      label: "Total debits",
      formula: "Σ debit",
      needs: ["debit"],
      compute: (c) => total(c, "debit"),
    },
    {
      id: "total_credits",
      label: "Total credits",
      formula: "Σ credit",
      needs: ["credit"],
      compute: (c) => total(c, "credit"),
    },
    {
      id: "net_balance",
      label: "Net balance",
      formula: "Σ debit − Σ credit (0 when the ledger balances)",
      needs: ["debit", "credit"],
      compute: (c) => Math.round((total(c, "debit") - total(c, "credit")) * 100) / 100,
    },
    {
      id: "entries",
      label: "Journal entries",
      formula: "count of distinct entry numbers",
      needs: ["entry"],
      compute: (c) => distinct(c, "entry"),
    },
    {
      id: "accounts",
      label: "Accounts used",
      formula: "count of distinct accounts",
      needs: ["account"],
      compute: (c) => distinct(c, "account"),
    },
  ],
  questions: [
    "Which accounts have the largest debits?",
    "Do debits equal credits for every entry?",
    "How many entries were posted in the last three days of each month?",
    "Who posted the most journal lines?",
    "What is the total by account and month?",
  ],
};
