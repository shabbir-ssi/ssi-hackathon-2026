import { describe, expect, it } from "vitest";
import { placeTip, TIP_MAX_WIDTH, tipWidth } from "./place-tip";

const phone = { width: 375, height: 812 };
const trigger = (left: number, top: number) => ({ left, top, bottom: top + 16, width: 16 });

describe("tooltip placement", () => {
  it("is at most 280 px wide and fits a 375 px screen with margins", () => {
    expect(tipWidth(1280)).toBe(TIP_MAX_WIDTH);
    expect(tipWidth(375)).toBe(280);
    expect(tipWidth(240)).toBe(224);
  });

  it("centres under the trigger when there is room", () => {
    const p = placeTip(trigger(180, 100), { width: 200, height: 40 }, phone);
    expect(p).toEqual({ top: 122, left: 88, side: "below" });
  });

  it("stays inside the left and right edges at 375 px", () => {
    const right = placeTip(trigger(359, 100), { width: 280, height: 40 }, phone);
    expect(right.left + 280).toBeLessThanOrEqual(375 - 8);
    const left = placeTip(trigger(0, 100), { width: 280, height: 40 }, phone);
    expect(left.left).toBe(8);
  });

  it("flips above the trigger near the bottom of the screen", () => {
    const p = placeTip(trigger(100, 790), { width: 200, height: 60 }, phone);
    expect(p.side).toBe("above");
    expect(p.top).toBe(790 - 6 - 60);
  });

  it("stays below when there is no room above either", () => {
    const p = placeTip(trigger(100, 20), { width: 200, height: 900 }, phone);
    expect(p.side).toBe("below");
  });
});
