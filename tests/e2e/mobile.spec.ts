import { expect, test, type Page } from "@playwright/test";

/**
 * T-56 (AC-56): at 375 px, in light and dark, nothing scrolls sideways on any page (the result screen of each
 * sample included, on every panel), and controls are reachable by keyboard. T-60 (AC-60): the Trust panel names
 * Claude and TypeSafe and what each receives.
 */
const PAGES = ["/", "/scoring", "/trust", "/runs/gl-journal", "/runs/sales-orders", "/runs/hr-kestrel"];
const PANELS = ["Audit", "Data Analysis", "Ask", "Agents", "Trust"];

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const path of PAGES) {
  test(`${path} has no horizontal scroll`, async ({ page }) => {
    await page.goto(path);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });
}

test("no result panel scrolls sideways", async ({ page }) => {
  await page.goto("/runs/hr-kestrel");
  for (const tab of PANELS) {
    await page.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
    await expect(page.getByRole("tabpanel")).toBeVisible();
    expect(await overflow(page), tab).toBeLessThanOrEqual(0);
  }
});

test("the result panels are reachable and switchable with the keyboard", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "WebKit skips some controls when tabbing unless the OS setting is on");
  await page.goto("/runs/gl-journal");
  await page.getByRole("tab", { name: /^Audit/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: /^Data Analysis/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tab", { name: /^Data Analysis/ })).toHaveAttribute("aria-selected", "true");
});

test("the Trust panel names Claude and TypeSafe and what each receives", async ({ page }) => {
  await page.goto("/runs/sales-orders");
  await page.getByRole("tab", { name: /^Trust/ }).click();
  const panel = page.getByRole("tabpanel");
  await expect(panel.getByText(/Claude \(Anthropic\)/)).toBeVisible();
  await expect(panel.getByText(/TypeSafe's Jev/)).toBeVisible();
});

test("the disclosure line sits beside the upload box, worded as the spec gives it (T-60)", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByTestId("disclosure")).toHaveText(
    "To read your file, column names and a few masked sample values are sent to Claude and to TypeSafe's Jev. Rows stay on our server. Results are listed under Recent audits for 72 hours, so do not upload confidential files.",
  );
});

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
  expect([...reached]).toEqual(expect.arrayContaining(["/", "/scoring", "/trust", "file"]));
});

test("focus is visible", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "WebKit does not move focus to links on Tab by default");
  await page.goto("/");
  await page.keyboard.press("Tab");
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement as Element).outlineStyle);
  expect(outline).not.toBe("none");
});

test("at 375 px a tooltip opens on tap and stays inside the viewport", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Tap needs a touch device; the desktop project covers hover and focus");
  await page.goto("/runs/gl-journal");
  const width = page.viewportSize()?.width ?? 0;
  for (const name of ["About the Audit tab", "About the domain", "About high severity"]) {
    await page.getByRole("button", { name }).tap();
    const tip = page.getByRole("tooltip");
    await expect(tip).toBeVisible();
    const box = await tip.boundingBox();
    expect(box, name).not.toBeNull();
    expect(box?.x ?? -1, name).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0), name).toBeLessThanOrEqual(width);
    await page.getByRole("heading", { level: 2 }).tap();
    await expect(tip).toHaveCount(0);
  }
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
