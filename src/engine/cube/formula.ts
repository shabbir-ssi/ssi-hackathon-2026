import { ValidationError } from "@/lib/errors";

/**
 * Metric formulas ("won / (won + lost)") parsed into a tree: + − × ÷, parentheses, numbers and part names.
 * Nothing is ever evaluated as code. Ratios are recomputed from their parts at every cube level, never
 * averaged, which is why a formula is a tree rather than a stored number.
 */
export type Formula =
  | { kind: "number"; value: number }
  | { kind: "part"; name: string }
  | { kind: "negate"; operand: Formula }
  | { kind: "binary"; op: "+" | "-" | "*" | "/"; left: Formula; right: Formula };

const TOKEN = /\s*(\d+(?:\.\d+)?|[A-Za-z_][A-Za-z0-9_]*|[-+*/()])/y;
const MAX_LENGTH = 200;

function tokenize(text: string): string[] {
  if (text.length > MAX_LENGTH) throw new ValidationError(`formula longer than ${MAX_LENGTH} characters`);
  const tokens: string[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.trimEnd().length) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(text);
    if (!match?.[1])
      throw new ValidationError(`unexpected character in formula at ${at}: "${text.slice(at, at + 10)}"`);
    tokens.push(match[1]);
  }
  return tokens;
}

class Parser {
  private index = 0;
  constructor(private readonly tokens: string[]) {}

  parse(): Formula {
    const tree = this.sum();
    if (this.index < this.tokens.length)
      throw new ValidationError(`unexpected "${this.tokens[this.index]}" in formula`);
    return tree;
  }

  private peek(): string | undefined {
    return this.tokens[this.index];
  }

  private sum(): Formula {
    let left = this.product();
    while (this.peek() === "+" || this.peek() === "-") {
      const op = this.tokens[this.index++] as "+" | "-";
      left = { kind: "binary", op, left, right: this.product() };
    }
    return left;
  }

  private product(): Formula {
    let left = this.factor();
    while (this.peek() === "*" || this.peek() === "/") {
      const op = this.tokens[this.index++] as "*" | "/";
      left = { kind: "binary", op, left, right: this.factor() };
    }
    return left;
  }

  private factor(): Formula {
    const token = this.tokens[this.index++];
    if (token === undefined) throw new ValidationError("formula ends early");
    if (token === "-") return { kind: "negate", operand: this.factor() };
    if (token === "(") {
      const inner = this.sum();
      if (this.tokens[this.index++] !== ")") throw new ValidationError("formula has an unclosed parenthesis");
      return inner;
    }
    if (/^\d/.test(token)) return { kind: "number", value: Number(token) };
    if (/^[A-Za-z_]/.test(token)) return { kind: "part", name: token };
    throw new ValidationError(`unexpected "${token}" in formula`);
  }
}

export function parseFormula(text: string): Formula {
  return new Parser(tokenize(text)).parse();
}

export function formulaParts(tree: Formula): string[] {
  if (tree.kind === "part") return [tree.name];
  if (tree.kind === "negate") return formulaParts(tree.operand);
  if (tree.kind === "binary") return [...new Set([...formulaParts(tree.left), ...formulaParts(tree.right)])];
  return [];
}

const OPS = {
  "+": (a: number, b: number) => a + b,
  "-": (a: number, b: number) => a - b,
  "*": (a: number, b: number) => a * b,
  "/": (a: number, b: number) => (b === 0 ? null : a / b),
};

/** Evaluates with the given part values; null when a part is missing or a division is by zero. */
export function evaluateFormula(
  tree: Formula,
  parts: Readonly<Record<string, number | null>>,
): number | null {
  if (tree.kind === "number") return tree.value;
  if (tree.kind === "part") return parts[tree.name] ?? null;
  if (tree.kind === "negate") {
    const v = evaluateFormula(tree.operand, parts);
    return v === null ? null : -v;
  }
  const left = evaluateFormula(tree.left, parts);
  const right = evaluateFormula(tree.right, parts);
  return left === null || right === null ? null : OPS[tree.op](left, right);
}

/** Renders the formula with each part replaced, e.g. by its SQL aggregate for an Ossie export. */
export function renderFormula(tree: Formula, part: (name: string) => string): string {
  if (tree.kind === "number") return String(tree.value);
  if (tree.kind === "part") return part(tree.name);
  if (tree.kind === "negate") return `-(${renderFormula(tree.operand, part)})`;
  return `(${renderFormula(tree.left, part)} ${tree.op} ${renderFormula(tree.right, part)})`;
}
