import "server-only";
import { z } from "zod";
import { ConfigError } from "./errors";

/** An empty value (as `.env.example` leaves it) counts as not set. */
const unset = (value: unknown) => (value === "" ? undefined : value);

/** The pinned Jev release (spec §5.7): a full version, never an alias such as `jev-latest`. */
export const JEV_DEFAULT_MODEL = "jev-1.14.0";

/** Environment variables by concern (spec §8). Each group is validated on first use and fails fast. */
const GROUPS = {
  /**
   * System 1 (spec §5.10). Every value is optional: a missing key behaves like `SYSTEM1_MODE=off`, and the
   * typed judge (Claude) answers every typed question.
   */
  system1: z.object({
    TYPESAFE_API_KEY: z.preprocess(unset, z.string().min(1).optional()),
    SYSTEM1_MODE: z.preprocess(unset, z.enum(["on", "off"]).default("on")),
    JEV_MODEL: z.preprocess(
      unset,
      z
        .string()
        .regex(/^jev-\d+\.\d+\.\d+$/)
        .default(JEV_DEFAULT_MODEL),
    ),
  }),
  ai: z.object({
    LITELLM_BASE_URL: z.url(),
    LITELLM_API_KEY: z.string().min(1),
    MODEL_FAST: z.string().min(1),
    MODEL_STRONG: z.string().min(1),
  }),
  db: z.object({ DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//) }),
  session: z.object({ SESSION_SECRET: z.string().min(32) }),
  cron: z.object({ CRON_SECRET: z.string().min(16) }),
  /** Set by Vercel on every deploy; scopes the answer cache to the code that wrote it (spec §9 #88). */
  build: z.object({ VERCEL_GIT_COMMIT_SHA: z.preprocess(unset, z.string().min(1).default("local")) }),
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
