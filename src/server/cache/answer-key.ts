import "server-only";
import { env } from "@/lib/env";

/**
 * The answer-cache key (spec §9 #88): the normalised question scoped to the deployed commit. A repeat question
 * on the same upload is served free within a deploy; a new deploy never serves an answer its older code wrote.
 */
export function answerCacheKey(
  normalized: string,
  build: string = env("build").VERCEL_GIT_COMMIT_SHA,
): string {
  return `${build.slice(0, 12)}|${normalized}`;
}
