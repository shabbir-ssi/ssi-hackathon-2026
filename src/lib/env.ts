import "server-only";
import { z } from "zod";
import { ConfigError } from "./errors";

/** Environment variables by concern (spec §8). Each group is validated on first use and fails fast. */
const GROUPS = {
  ai: z.object({
    LITELLM_BASE_URL: z.url(),
    LITELLM_API_KEY: z.string().min(1),
    MODEL_FAST: z.string().min(1),
    MODEL_STRONG: z.string().min(1),
  }),
  db: z.object({ DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//) }),
  session: z.object({ APP_PASSCODE: z.string().min(8), SESSION_SECRET: z.string().min(32) }),
  cron: z.object({ CRON_SECRET: z.string().min(16) }),
} as const;

type Groups = typeof GROUPS;
export type EnvGroup = keyof Groups;
export type Env<G extends EnvGroup> = z.infer<Groups[G]>;

const cache = new Map<EnvGroup, unknown>();

/** Reads one group. `source` is for tests; the real environment is cached after the first read. */
export function env<G extends EnvGroup>(
  group: G,
  source: Record<string, string | undefined> = process.env,
): Env<G> {
  const live = source === process.env;
  if (live && cache.has(group)) return cache.get(group) as Env<G>;
  const parsed = GROUPS[group].safeParse(source);
  // Report variable names only, never values.
  if (!parsed.success) throw new ConfigError([...new Set(parsed.error.issues.map((i) => String(i.path[0])))]);
  if (live) cache.set(group, parsed.data);
  return parsed.data as Env<G>;
}
