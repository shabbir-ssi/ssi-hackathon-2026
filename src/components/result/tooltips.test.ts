import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TAB_TIPS, TIP_TOPICS, TIPS } from "./tooltips";

/** Every tooltip id written in the result UI, read from the source: `<Tip id="…"`, `tip="…"` and `tip: "…"`. */
const ROOTS = ["src/components/result", "src/components/ask", "src/app/runs"];
const USE = /(?:<Tip\s+id=|\btip=|\btip:\s*)"([A-Za-z0-9]+)"/g;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const used = ROOTS.flatMap(sources).flatMap((file) =>
  [...readFileSync(join(process.cwd(), file), "utf8").matchAll(USE)].map((m) => ({ file, id: m[1] ?? "" })),
);

describe("result tooltips", () => {
  it("finds tooltip ids in the UI source", () => {
    expect(used.length).toBeGreaterThan(40);
  });

  it("every id used in the UI has a text", () => {
    const missing = used.filter((u) => !(u.id in TIPS));
    expect(missing).toEqual([]);
  });

  it("every tab tooltip points at a text, for each of the five tabs", () => {
    for (const id of Object.values(TAB_TIPS)) expect(TIPS[id]).toBeTruthy();
    for (const tab of ["findings", "analysis", "ask", "agents", "trust"]) expect(TAB_TIPS[tab]).toBeDefined();
  });

  it("every text is used somewhere", () => {
    const ids = new Set([...used.map((u) => u.id), ...Object.values(TAB_TIPS)]);
    expect(Object.keys(TIPS).filter((id) => !ids.has(id))).toEqual([]);
  });

  it.each(Object.entries(TIPS))("%s is one short, non-empty line", (id, text) => {
    expect(text.trim()).not.toBe("");
    expect(text).not.toMatch(/[\r\n]/);
    expect(text.split(/\s+/).length, id).toBeLessThanOrEqual(20);
    expect(text).toMatch(/[.]$/);
  });

  it("uses the new tab names", () => {
    expect(TIPS.tabAudit.startsWith("Audit:")).toBe(true);
    expect(TIPS.tabDataAnalysis.startsWith("Data Analysis:")).toBe(true);
  });

  it("every text has a topic for its trigger's name", () => {
    for (const id of Object.keys(TIPS) as (keyof typeof TIPS)[]) expect(TIP_TOPICS[id].trim()).not.toBe("");
  });
});
