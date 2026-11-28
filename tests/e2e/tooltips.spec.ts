import { expect, test } from "@playwright/test";

/**
 * Result tooltips (spec §9): every panel carries one-line explainers. On a desktop, a tooltip opens on hover
 * and on keyboard focus, is linked to its trigger by aria-describedby, and closes on Escape. Tap at 375 px is
 * in mobile.spec.ts.
 */
const TABS: [tab: RegExp, minTips: number][] = [
  [/^(Findings|Audit)/, 4],
  [/^(Analysis|Data Analysis)/, 8],
  [/^Ask/, 2],
  [/^Agents/, 7],
  [/^Trust/, 13],
];

test.beforeEach(({ isMobile }) => {
  test.skip(isMobile, "Hover and keyboard focus are desktop behaviours");
});

test("a tooltip opens on hover, is described by its bubble and closes when the pointer leaves", async ({
  page,
}) => {
  await page.goto("/runs/gl-journal");
  const trigger = page.getByRole("button", { name: "About checks run" });
  await trigger.hover();
  const tip = page.getByRole("tooltip");
  await expect(tip).toBeVisible();
  await expect(tip).toHaveText(/Every check code ran on this file/);
  const id = await tip.getAttribute("id");
  await expect(trigger).toHaveAttribute("aria-describedby", id ?? "missing");
  await page.mouse.move(0, 0);
  await expect(tip).toHaveCount(0);
  await expect(trigger).not.toHaveAttribute("aria-describedby", /.+/);
});

test("a tooltip opens on keyboard focus and Escape closes it", async ({ page }) => {
  await page.goto("/runs/gl-journal");
  await page.getByRole("tab", { name: /^(Findings|Audit)/ }).focus();
  let focused = "";
  for (let i = 0; i < 40 && !focused.startsWith("About"); i += 1) {
    await page.keyboard.press("Tab");
    focused = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? "");
  }
  expect(focused).toMatch(/^About /);
  await expect(page.getByRole("tooltip")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(focused);
});

test("every result tab and its panel carry tooltips, and each one has text", async ({ page }) => {
  await page.goto("/runs/hr-kestrel");
  for (const [name, minTips] of TABS) {
    await page.getByRole("tab", { name }).click();
    const triggers = page.getByRole("tabpanel").locator("button[data-info-tip]");
    expect(await triggers.count(), String(name)).toBeGreaterThanOrEqual(minTips);
    await expect(page.getByRole("button", { name: /^About the .+ tab$/ })).toHaveCount(1);
  }
  for (const label of ["About the result", "About the domain", "About time and AI cost"]) {
    await page.getByRole("button", { name: label }).hover();
    await expect(page.getByRole("tooltip")).not.toBeEmpty();
  }
});
