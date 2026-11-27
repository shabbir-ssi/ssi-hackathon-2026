import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [
    {
      name: "mobile-light",
      use: { ...devices["iPhone 13"], viewport: { width: 375, height: 812 }, colorScheme: "light" },
    },
    {
      name: "mobile-dark",
      use: { ...devices["iPhone 13"], viewport: { width: 375, height: 812 }, colorScheme: "dark" },
    },
    { name: "desktop", use: { ...devices["Desktop Chrome"], colorScheme: "light" } },
  ],
  webServer: {
    command: `bunx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
