import "server-only";

/**
 * The pack roles System 1 is asked about (spec §5.9.4): each role id with the description that is its option
 * text (§5.10.2), and the short label used in the `has_role` question. Kept here, in the words of the spec, so
 * the typed questions do not change when a pack's matching rules do. Option ids must not change (§2).
 */
export type S1Pack = "ledger" | "sales-orders" | "hr";

interface PackRoles {
  /** The kind of file in words, for `<domain>` in the questions. */
  words: string;
  roles: { id: string; label: string; description: string }[];
}

export const PACK_ROLES: Record<S1Pack, PackRoles> = {
  ledger: {
    words: "general ledger journal",
    roles: [
      { id: "entry", label: "entry number", description: "journal entry or voucher number" },
      { id: "account", label: "account", description: "account code or name" },
      {
        id: "date",
        label: "posting date",
        description: "the date the line was posted, not the date the period was closed",
      },
      { id: "debit", label: "debit", description: "debit amount" },
      { id: "credit", label: "credit", description: "credit amount" },
      { id: "user", label: "posted by", description: "the person who posted the entry" },
      {
        id: "close_date",
        label: "period close date",
        description: "the date the accounting period was closed, not the posting date",
      },
    ],
  },
  "sales-orders": {
    words: "sales order file",
    roles: [
      { id: "order", label: "order number", description: "order number" },
      { id: "customer", label: "customer", description: "customer name or id" },
      { id: "order_date", label: "order date", description: "the date the order was placed" },
      { id: "product", label: "product", description: "the product or item sold, by name or code" },
      { id: "quantity", label: "quantity", description: "units ordered" },
      { id: "unit_price", label: "unit price", description: "price per unit" },
      { id: "amount", label: "line amount", description: "revenue for the line, not a price or a discount" },
      { id: "discount", label: "discount", description: "discount given" },
    ],
  },
  hr: {
    words: "employee list",
    roles: [
      { id: "employee", label: "employee id", description: "employee id" },
      { id: "department", label: "department", description: "department or team" },
      { id: "gender", label: "gender", description: "gender" },
      { id: "hire_date", label: "hire date", description: "the date the person joined" },
      { id: "termination_date", label: "termination date", description: "the date the person left" },
      { id: "exit_type", label: "exit type", description: "why the person left" },
      { id: "manager", label: "manager", description: "the id of the person's manager" },
      { id: "hourly_pay", label: "hourly pay", description: "pay per hour" },
      { id: "bonus", label: "bonus", description: "bonus paid" },
      {
        id: "outcome",
        label: "selection outcome",
        description: "a selection result such as promoted or offered",
      },
    ],
  },
};

/** The domain first pick: a supported pack or `generic`. */
export type FirstPick = S1Pack | "generic";

export const isS1Pack = (pick: string): pick is S1Pack => pick in PACK_ROLES;
