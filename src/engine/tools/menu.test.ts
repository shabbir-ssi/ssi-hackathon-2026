import { describe, expect, it } from "vitest";
import { describeArgs, toolMenu } from "./menu";
import { TOOLS } from "./registry";
import { TOOL_NAMES } from "./types";

/** The catalogue as the AI analyst sees it (spec §10.7): every tool, with its argument shape. */
describe("tool menu", () => {
  it("lists every catalogue tool once, with its rule and argument shape", () => {
    const menu = toolMenu();
    expect(menu.map((m) => m.tool)).toEqual([...TOOLS.keys()]);
    expect(new Set(menu.map((m) => m.tool))).toEqual(new Set(TOOL_NAMES));
    for (const item of menu) {
      expect(item.rule, item.tool).toBe(TOOLS.get(item.tool)?.rule);
      expect(item.args, item.tool).toMatch(/^\{ .*\}$/);
    }
  });

  it("describes required and optional arguments from the schema that validates the call", () => {
    const shape = (tool: (typeof TOOL_NAMES)[number]) => toolMenu().find((m) => m.tool === tool)?.args;
    expect(shape("constant_column")).toBe("{ table: string, column: string }");
    expect(shape("functional_dependency")).toBe("{ table: string, a: string, b: string }");
    expect(shape("noise_column")).toBe("{ table: string, column: string, among?: [string] }");
    const implies = TOOLS.get("cross_field_rule");
    expect(implies && describeArgs(implies.args)).toContain(
      '{ kind: "implies", if: { column: string, op: "<" | "<=" | ">" | ">=" | "==" | "!=", value: number | string }, then:',
    );
  });

  it("stays small enough to send with every analyst call", () => {
    expect(JSON.stringify(toolMenu()).length).toBeLessThan(16_000);
  });
});
