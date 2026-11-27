import { expect, test } from "@playwright/test";

/** T-18 (AC-18): at 375 px, light and dark, nothing scrolls sideways and controls are reachable by keyboard. */
const PAGES = ["/", "/features", "/trust"];

for (const path of PAGES) {
  test(`${path} has no horizontal scroll`, async ({ page }) => {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test("home controls are reachable with the keyboard", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "WebKit skips links when tabbing unless the OS setting is on");
  await page.goto("/");
  const reached = new Set<string>();
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press("Tab");
    reached.add(
      await page.evaluate(
        () =>
          document.activeElement?.getAttribute("href") ?? document.activeElement?.getAttribute("type") ?? "",
      ),
    );
  }
  expect([...reached]).toEqual(expect.arrayContaining(["/", "/features", "/trust", "file"]));
});

test("focus is visible", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "WebKit does not move focus to links on Tab by default");
  await page.goto("/");
  await page.keyboard.press("Tab");
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement as Element).outlineStyle);
  expect(outline).not.toBe("none");
});
