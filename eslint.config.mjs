import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import tseslint from "typescript-eslint";
import prettier from "eslint-config-prettier";

// Quality gates (spec §7): complexity 10, 60 lines per function, 400 lines per file.
const QUALITY = {
  complexity: ["error", 10],
  "max-lines-per-function": ["error", { max: 60, skipBlankLines: true, skipComments: true }],
  "max-lines": ["error", { max: 400, skipBlankLines: true, skipComments: true }],
  "max-depth": ["error", 4],
  "max-params": ["error", 4],
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  ...tseslint.configs.strict,
  {
    rules: {
      ...QUALITY,
      "no-console": "error",
      "no-empty": ["error", { allowEmptyCatch: false }],
      eqeqeq: ["error", "always"],
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/ban-ts-comment": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    // Test suites group many cases in one describe block; the per-function limit applies to helpers only.
    files: ["**/*.test.ts", "**/*.test.tsx", "evals/**/*.ts", "tests/**/*.ts"],
    rules: { "max-lines-per-function": "off" },
  },
  {
    // The one place allowed to write to stdout.
    files: ["src/lib/log.ts"],
    rules: { "no-console": "off" },
  },
  prettier,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "playwright-report/**",
    "next-env.d.ts",
    "src/app/.well-known/**",
  ]),
]);

export default eslintConfig;
