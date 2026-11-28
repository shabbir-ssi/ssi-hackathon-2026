import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InfoTip } from "./InfoTip";

/**
 * The trigger as the server renders it. Hover, keyboard focus, tap and Escape in a real browser, with the
 * aria-describedby link to the role="tooltip" bubble, are covered in tests/e2e/tooltips.spec.ts; the open and
 * close rules are in tip-state.test.ts and the placement in place-tip.test.ts.
 */
const html = renderToStaticMarkup(<InfoTip label="About checks run" text="Every check code ran." />);

describe("InfoTip", () => {
  it("renders a real button with an accessible name", () => {
    expect(html).toMatch(/^<button[^>]*type="button"/);
    expect(html).toContain('aria-label="About checks run"');
  });

  it("is closed at first: no bubble and no aria-describedby", () => {
    expect(html).not.toContain('role="tooltip"');
    expect(html).not.toContain("aria-describedby");
    expect(html).not.toContain("Every check code ran.");
  });

  it("hides the icon from assistive technology", () => {
    expect(html).toContain('aria-hidden="true"');
  });
});
