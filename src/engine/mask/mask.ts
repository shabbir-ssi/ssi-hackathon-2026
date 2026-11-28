import type { Cell, Column, Dataset, SemanticType } from "../dataset/types";

/** Personal-data detection and masking (spec §5.7, §5.9.5). Masked columns never reach a model unmasked. */

// Letters only on either side count as part of the word, so snake_case headers (health_condition) still match.
const SPECIAL_HEADER =
  /(^|[^a-z])(ethnic(ity)?|race|religio(n|us)|belief|health|medical|disab(led|ility)|sexual|sexuality|orientation|union|political|biometric|genetic)([^a-z]|$)/i;
// A person's name: "name" or a personal-name word as a whole token, or "first"/"last"/"contact" as the whole header.
const NAME_HEADER =
  /(^|[\s_-])(name|surname|forename|(full|first|last|given|family|contact)[\s_-]?name)([\s_-]|$)|^(first|last|contact)$/i;
// Names of things are never personal data (account, product, department names stay readable).
const THING_NAME =
  /(^|[\s_-])(account|product|item|sku|company|business|organi[sz]ation|brand|store|shop|branch|department|dept|team|project|category|region|file|sheet|table|column|field|plan|campaign|ledger|bank|warehouse|site|location|country|city)([\s_-]|$)/i;
// A party's name (customer, supplier) is a person's only when its values read as people's names.
const PARTY_NAME = /(^|[\s_-])(customer|client|vendor|supplier|merchant|buyer|payee)([\s_-]|$)/i;
const PERSON_VALUE = /^[A-Z][a-z'’-]+( [A-Z][a-z'’.-]+){1,2}$/;
const BUSINESS_WORD =
  /\b(ltd|limited|inc|llc|llp|plc|gmbh|co|corp|corporation|company|group|holdings|partners|trading|traders|services|supplies|solutions|systems|industries|logistics|foods|retail|media|labs|works|studio|enterprises|international|global|bank|store|shop)\b/i;

function looksLikePeople(values: readonly Cell[]): boolean {
  const texts = values
    .filter((v): v is string => typeof v === "string" && v.trim() !== "")
    .map((v) => v.trim());
  if (texts.length === 0) return false;
  const people = texts.filter((t) => PERSON_VALUE.test(t) && !BUSINESS_WORD.test(t)).length;
  return people / texts.length >= DETECT_SHARE;
}

function isPersonName(header: string, values: readonly Cell[]): boolean {
  if (!NAME_HEADER.test(header) || THING_NAME.test(header)) return false;
  return PARTY_NAME.test(header) ? looksLikePeople(values) : true;
}
const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
const PHONE = /^\+?[\d\s().-]{7,20}$/;
const DETECT_SHARE = 0.8;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}/;

export function luhnValid(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
}

export function ibanValid(value: string): boolean {
  const iban = value.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const moved = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
  let remainder = 0;
  for (const digit of moved) remainder = (remainder * 10 + Number(digit)) % 97;
  return remainder === 1;
}

const VALUE_DETECTORS: [SemanticType, (text: string) => boolean][] = [
  ["email", (t) => EMAIL.test(t)],
  ["card", (t) => luhnValid(t.replace(/[\s-]/g, ""))],
  ["iban", (t) => ibanValid(t)],
  // ISO dates (2026-01-05) look like phone numbers to the pattern; they are never personal data.
  ["phone", (t) => PHONE.test(t) && !ISO_DAY.test(t) && (t.match(/\d/g)?.length ?? 0) >= 7],
];

function detectByValues(values: Cell[]): SemanticType | undefined {
  const texts = values
    .filter((v): v is string => typeof v === "string" && v.trim() !== "")
    .map((v) => v.trim());
  if (texts.length === 0) return undefined;
  return VALUE_DETECTORS.find(([, test]) => texts.filter(test).length / texts.length >= DETECT_SHARE)?.[0];
}

/** Flags one column as special-category, personal (masked) or neither. */
export function classifyColumn(column: Column, values: Cell[]): Column {
  if (SPECIAL_HEADER.test(column.header))
    return { ...column, semantic: "special", specialCategory: true, masked: true };
  const byValue = column.physical === "date" ? undefined : detectByValues(values);
  if (byValue) return { ...column, semantic: byValue, masked: true };
  if (column.physical === "string" && isPersonName(column.header, values))
    return { ...column, semantic: "name", masked: true };
  return column;
}

export function applyMasking(dataset: Dataset): Dataset {
  return {
    ...dataset,
    tables: dataset.tables.map((table) => ({
      ...table,
      columns: table.columns.map((column, c) => classifyColumn(column, table.values[c] ?? [])),
    })),
  };
}

const keepLast = (text: string, n: number) => `${"•".repeat(4)}${text.slice(-n)}`;

const MASKERS: Partial<Record<SemanticType, (text: string) => string>> = {
  email: (t) => `${t[0] ?? ""}•••@•••.${t.split(".").pop() ?? ""}`,
  card: (t) => keepLast(t.replace(/\D/g, ""), 2),
  phone: (t) => keepLast(t.replace(/\D/g, ""), 2),
  iban: (t) => `${t.slice(0, 2)}${keepLast(t.replace(/\s/g, ""), 2)}`,
  name: (t) => `${t[0] ?? ""}•••`,
};

/** A masked rendering of one value, safe to show a model as a sample. */
export function maskValue(value: Cell, semantic: SemanticType | undefined): Cell {
  if (value === null) return null;
  const masker = semantic ? MASKERS[semantic] : undefined;
  return typeof value === "string" && masker ? masker(value) : "•••";
}
