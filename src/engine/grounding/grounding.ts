/**
 * Grounding (AC-10). Model prose carries `{{placeholders}}`; code fills them from computed values. Then every
 * number left in the text must be one that code computed (or appears in an allowed label such as a column
 * header); anything else blocks the text. A placeholder with no value also blocks it.
 */
export type Values = Readonly<Record<string, number | string | null | undefined>>;

export interface Grounded {
  ok: boolean;
  text: string;
  /** Numbers in the text that no computed value explains, and placeholders with no value. */
  untraced: string[];
  /** Count of numbers in the text and how many were traced (for the "numbers traced to code" stat). */
  numbers: number;
  traced: number;
}

const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g;
// A data value: not glued to letters (ids such as f4 or Q4 are labels), thousands separators only inside it.
const NUMBER = /(?<![A-Za-z_\d.])-?\d+(?:,\d{3})*(?:\.\d+)?%?(?![A-Za-z_\d])/g;

/** How a computed number is shown: grouped digits, at most 2 decimals (or 4 below 1). */
export function display(value: number): string {
  const digits = Math.abs(value) < 1 && value !== 0 ? 4 : 2;
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(value);
}

const canonical = (token: string) => {
  const n = Number(token.replace(/[,%]/g, ""));
  return Number.isFinite(n) ? String(Math.round(n * 1e4) / 1e4) : token;
};

function fill(text: string, values: Values, missing: string[]): string {
  return text.replace(PLACEHOLDER, (_m, key: string) => {
    const value = values[key];
    if (value === undefined || value === null) {
      missing.push(`{{${key}}}`);
      return "—";
    }
    return typeof value === "number" ? display(value) : value;
  });
}

/** The set of numbers a text may contain: every computed value (as displayed and raw) and numbers inside labels. */
function allowedNumbers(values: Values, labels: readonly string[]): Set<string> {
  const allowed = new Set<string>();
  for (const value of Object.values(values)) {
    if (typeof value === "number") {
      allowed.add(canonical(display(value)));
      allowed.add(canonical(String(value)));
    } else if (typeof value === "string")
      for (const n of value.match(NUMBER) ?? []) allowed.add(canonical(n));
  }
  for (const label of labels) for (const n of label.match(NUMBER) ?? []) allowed.add(canonical(n));
  return allowed;
}

export function ground(text: string, values: Values, labels: readonly string[] = []): Grounded {
  const missing: string[] = [];
  const filled = fill(text, values, missing);
  const allowed = allowedNumbers(values, labels);
  const found = filled.match(NUMBER) ?? [];
  const untraced = found.filter((n) => !allowed.has(canonical(n)));
  return {
    ok: untraced.length === 0 && missing.length === 0,
    text: filled,
    untraced: [...missing, ...untraced],
    numbers: found.length,
    traced: found.length - untraced.length,
  };
}
