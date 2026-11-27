import { defineConfig } from "drizzle-kit";

// Tooling runs outside Next.js, so it reads the variable directly instead of through src/lib/env.ts.
const url = process.env.DATABASE_URL;

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: url ?? "postgres://localhost/unset" },
  strict: true,
  verbose: true,
});
