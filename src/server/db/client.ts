import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "@/lib/env";
import * as schema from "./schema";

export function createDb(url: string) {
  // prepare: false keeps the client compatible with Supabase's transaction pooler as a fallback (spec §9 #34).
  const client = postgres(url, { prepare: false, max: 5, idle_timeout: 20, connect_timeout: 10 });
  return drizzle(client, { schema });
}

export type Db = ReturnType<typeof createDb>;

const holder = globalThis as { twoKeyDb?: Db };

/** The app's single database handle, reused across hot reloads and warm invocations. */
export function db(): Db {
  holder.twoKeyDb ??= createDb(env("db").DATABASE_URL);
  return holder.twoKeyDb;
}
