import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { analystSchema } from "@/server/agents/ai-analyst";
import { cubeProposalShape } from "@/server/agents/cube-architect";
import { reportSchema } from "@/server/agents/reporter";

/**
 * Owner, 2026-11-29: everything the AI returns is shown somewhere on the screen. Each field of the AI analyst's,
 * the Reporter's and the cube architect's output schema names the component that renders it and the expression that reads it; a new
 * field without a display path fails here.
 */
type Path = { file: string; reads: RegExp };

const at = (file: string, reads: RegExp): Path => ({ file: `src/components/${file}`, reads });

const ANALYST: Record<keyof typeof analystSchema.shape, Path[]> = {
  domain: [
    at("result/ResultView.tsx", /label=\{audit\.domain\.label\}/),
    at("result/DomainChip.tsx", /verdict\.reasons\.map/),
  ],
  packRoles: [
    at("result/AiReading.tsx", /readings=\{audit\.packRoles\}/),
    at("result/AiReading.tsx", /readings\.map/),
  ],
  roles: [at("result/ResultView.tsx", /roles=\{audit\.roles\}/), at("result/DomainChip.tsx", /roles\.map/)],
  analysis: [
    at("result/FindingsPanel.tsx", /insights=\{audit\.insights\}/),
    at("result/InsightsPanel.tsx", /list: "analysis"/),
  ],
  insights: [
    at("result/FindingsPanel.tsx", /insights=\{audit\.insights\}/),
    at("result/InsightsPanel.tsx", /list: "insights"/),
  ],
  trends: [
    at("result/FindingsPanel.tsx", /insights=\{audit\.insights\}/),
    at("result/InsightsPanel.tsx", /list: "trends"/),
  ],
  questions: [
    at("result/AnalysisPanel.tsx", /<SuggestedQuestions audit=\{audit\}/),
    at("result/SuggestedQuestions.tsx", /audit\.questions/),
  ],
  findings: [at("result/FindingsPanel.tsx", /findings=\{ai\}/), at("result/AiReading.tsx", /<AiFindingItem/)],
  notes: [at("result/AiReading.tsx", /audit\.notes/), at("result/AiReading.tsx", /<NoteItem/)],
};

const REPORTER: Record<keyof typeof reportSchema.shape, Path[]> = {
  headline: [at("result/ResultView.tsx", /headline=\{audit\.report\.headline\}/)],
  summary: [at("result/ResultView.tsx", /summary=\{audit\.report\.summary\}/)],
  cleanBill: [at("result/ResultView.tsx", /cleanBill: audit\.report\.cleanBill/)],
  analysis: [at("result/AnalysisPanel.tsx", /audit\.report\.analysis/)],
};

const card = (reads: RegExp) => at("result/cube-cards.ts", reads);
const panel = (reads: RegExp) => at("result/CubePanel.tsx", reads);

/** Each cube the architect designs is one Data Analysis card; every field it returns is read there. */
const CUBE: Record<keyof typeof cubeProposalShape.shape, Path[]> = {
  name: [card(/const name = def\.name/), panel(/\{card\.name\}/)],
  subject: [card(/title: def\.subject/), panel(/title=\{card\.title\}/)],
  table: [card(/def\.name \?\? def\.table/)],
  rollup: [
    { file: "src/engine/cube/pick.ts", reads: /def\.rollup\.by/ },
    card(/rowMeans: rowMeaning\(def\)/),
  ],
  grain: [{ file: "src/engine/cube/pick.ts", reads: /grainColumns\(def\)/ }, panel(/\{card\.rowMeans\}/)],
  factType: [card(/factType: def\.factType/), panel(/card\.factType/)],
  dimensions: [card(/def\.dimensions\.flatMap/), panel(/card\.time\.join/)],
  measures: [card(/def\.measures\.map/), panel(/card\.measures\.map/)],
  metrics: [card(/def\.metrics\.map/), panel(/card\.ratios\.join/)],
  groupingSets: [card(/def\.groupingSets\.map/), panel(/card\.groupings\.map/)],
  privacy: [card(/def\.privacy\?\.minGroupSize/), panel(/card\.privacy/)],
};

const source = (file: string) => readFileSync(join(process.cwd(), file), "utf8");

describe.each([
  ["AI analyst", analystSchema.shape, ANALYST],
  ["Reporter", reportSchema.shape, REPORTER],
  ["cube architect", cubeProposalShape.shape, CUBE],
] as const)("every field the %s returns has a display path", (_agent, shape, paths) => {
  it("names a path for each schema field, and no field that is gone", () => {
    expect(Object.keys(paths).sort()).toEqual(Object.keys(shape).sort());
  });

  it.each(Object.entries(paths as Record<string, Path[]>))("%s is read by the screen", (_field, list) => {
    for (const p of list) expect(source(p.file), `${p.file} ${p.reads}`).toMatch(p.reads);
  });
});
