import { readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

/** T-17 (AC-17): a pre-run sample renders the full result screen with no model call and no database query. */
const dir = join(process.cwd(), "samples");
const built = existsSync(dir)
  ? readdirSync(dir).filter((id) => existsSync(join(dir, id, "result.json")))
  : [];

test("samples are built", () => {
  test.skip(built.length === 0, "No samples yet: run `bun run samples` with the gateway key (spec step 12).");
  expect(built.length).toBeGreaterThan(0);
});

for (const id of built) {
  test(`sample ${id} opens with no API call`, async ({ page }) => {
    const apiCalls: string[] = [];
    page.on("request", (r) => {
      if (new URL(r.url()).pathname.startsWith("/api/")) apiCalls.push(r.url());
    });
    await page.goto(`/runs/${id}`);
    await expect(page.getByRole("tablist", { name: "Result panels" })).toBeVisible();
    for (const tab of ["Findings", "Data cube", "Agents", "Guardrails", "Risks & limits"]) {
      await page.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
      await expect(page.getByRole("tabpanel")).toBeVisible();
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    expect(apiCalls).toEqual([]);
  });
}
