import { describe, expect, it } from "vitest";
import { TIP_CLOSED, tipOpen, tipReducer, type TipEvent, type TipState } from "./tip-state";

const run = (...events: TipEvent[]): TipState => events.reduce(tipReducer, TIP_CLOSED);

describe("tooltip state", () => {
  it("starts closed", () => {
    expect(tipOpen(TIP_CLOSED)).toBe(false);
  });

  it("opens on hover and closes when the pointer leaves", () => {
    expect(tipOpen(run("enter"))).toBe(true);
    expect(tipOpen(run("enter", "leave"))).toBe(false);
  });

  it("opens on keyboard focus and closes on blur", () => {
    expect(tipOpen(run("focus"))).toBe(true);
    expect(tipOpen(run("focus", "blur"))).toBe(false);
  });

  it("Escape closes it however it was opened", () => {
    expect(tipOpen(run("enter", "close"))).toBe(false);
    expect(tipOpen(run("focus", "close"))).toBe(false);
    expect(tipOpen(run("toggle", "close"))).toBe(false);
  });

  it("a tap pins it open and a second tap closes it", () => {
    expect(tipOpen(run("toggle"))).toBe(true);
    expect(tipOpen(run("toggle", "toggle"))).toBe(false);
  });

  it("a click while hovering keeps it open after the pointer leaves", () => {
    expect(tipOpen(run("enter", "toggle", "leave"))).toBe(true);
  });

  it("a second click closes it even while hovered or focused", () => {
    expect(tipOpen(run("enter", "toggle", "toggle"))).toBe(false);
    expect(tipOpen(run("focus", "toggle", "toggle"))).toBe(false);
  });
});
