import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

/**
 * T-55 (AC-55) and T-57 (AC-57): each pre-run sample renders the full result screen with no model call and no
 * database query: exactly five panels, the AI's reading first, a "checks run" card, and no control that changes
 * the domain.
 */
const dir = join(process.cwd(), "samples");
const built = existsSync(dir)
  ? readdirSync(dir).filter((id) => existsSync(join(dir, id, "result.json")))
  : [];
const PANELS = ["Audit", "Data Analysis", "Ask", "Agents", "Trust"];

test("all three samples are committed", () => {
  expect(built.sort()).toEqual(["gl-journal", "hr-kestrel", "sales-orders"]);
});

for (const id of built) {
  test(`sample ${id} opens with no API call and five panels`, async ({ page }) => {
    const apiCalls: string[] = [];
    page.on("request", (r) => {
      if (new URL(r.url()).pathname.startsWith("/api/")) apiCalls.push(r.url());
    });
    await page.goto(`/runs/${id}`);
    const tablist = page.getByRole("tablist", { name: "Result panels" });
    await expect(tablist).toBeVisible();
    await expect(tablist.getByRole("tab")).toHaveCount(PANELS.length);
    for (const tab of PANELS) {
      await page.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
      await expect(page.getByRole("tabpanel")).toBeVisible();
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    expect(apiCalls).toEqual([]);
  });

  test(`sample ${id} shows the AI's reading first, a checks-run card and no domain control`, async ({
    page,
  }) => {
    await page.goto(`/runs/${id}`);
    await page.getByRole("tab", { name: /^Audit/ }).click();
    const panel = page.getByRole("tabpanel");
    const headings = await panel.locator("h3").allTextContents();
    const order = ["The AI's reading", "Verified findings", "Checks run"].map((h) => headings.indexOf(h));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    await expect(panel.locator('dl[aria-label="Checks run"]')).toBeVisible();
    await expect(page.getByRole("button", { name: /^Change$/ })).toHaveCount(0);
    await expect(page.getByText("Which kind of data is this?")).toHaveCount(0);
  });
}

test("the written summary shows without a toggle, and the Agents panel explains System 1's chips", async ({
  page,
}) => {
  await page.goto("/runs/gl-journal");
  await expect(page.getByRole("region", { name: "Written summary" })).toBeVisible();
  await page.getByRole("tab", { name: /^Agents/ }).click();
  const panel = page.getByRole("tabpanel");
  await expect(panel.getByRole("list", { name: "What the System 1 chips mean" })).toBeVisible();
  await expect(panel.getByText("Jev · domain pick")).toBeVisible();
  // The label sits in a row with its tooltip, so the stat card is two levels up.
  const calls = panel.getByText("Claude calls").locator("../..");
  await expect(calls).not.toContainText(/^Claude calls0$/);
});

/** The cube set: every cube of a sample is its own card on the Data Analysis tab, with its sample cells. */
function cubeCount(id: string): number {
  const sample = JSON.parse(readFileSync(join(dir, id, "result.json"), "utf8")) as {
    audit: { cubes?: { built: unknown[] } };
    cubes: unknown[];
  };
  return sample.audit.cubes?.built.length ?? sample.cubes.length;
}

for (const id of built) {
  test(`sample ${id} shows each of its cubes as a card on the Data Analysis tab`, async ({ page }) => {
    await page.goto(`/runs/${id}`);
    await page.getByRole("tab", { name: /^Data Analysis/ }).click();
    const cards = page.getByRole("list", { name: "Data cubes" }).getByRole("listitem");
    await expect(cards).toHaveCount(cubeCount(id));
    await expect(cards.first().getByText("One row")).toBeVisible();
    await cards
      .first()
      .locator("summary", { hasText: /^Sample/ })
      .click();
    await expect(cards.first().getByRole("table")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test("the HR sample shows several cubes, the monthly headcount among them", async ({ page }) => {
  await page.goto("/runs/hr-kestrel");
  await page.getByRole("tab", { name: /^Data Analysis/ }).click();
  const cards = page.getByRole("list", { name: "Data cubes" }).getByRole("listitem");
  expect(await cards.count()).toBeGreaterThanOrEqual(2);
  // Named by its table in a sample built before cube sets; headcount_by_month after.
  await expect(cards.filter({ hasText: /hr-kestrel_headcount|headcount_by_month/ })).toHaveCount(1);
});
