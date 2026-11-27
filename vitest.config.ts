import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = fileURLToPath(new URL("./src", import.meta.url));
// `server-only` throws outside React Server Components; under Node tests, use its no-op build.
const serverOnly = fileURLToPath(new URL("./node_modules/server-only/empty.js", import.meta.url));

export default defineConfig({
  resolve: { alias: { "@": src, "server-only": serverOnly } },
  test: {
    environment: "node",
    // Database tests share one local test database, so test files run one at a time.
    fileParallelism: false,
    projects: [
      {
        extends: true,
        test: { name: "unit", include: ["src/**/*.test.ts", "src/**/*.test.tsx"] },
      },
      {
        extends: true,
        test: { name: "evals", include: ["evals/**/*.eval.test.ts"], testTimeout: 120_000 },
      },
      {
        // Live agent evals through the real gateway: on demand only (`bun run evals:ai`), never in CI.
        extends: true,
        test: { name: "ai", include: ["evals/ai/**/*.live.test.ts"], testTimeout: 300_000 },
      },
    ],
    coverage: { provider: "v8", include: ["src/**/*.ts"], exclude: ["src/**/*.test.ts"] },
  },
});
