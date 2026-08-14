/**
 * Drizzle client — shared singleton (postgres-js driver).
 *
 * Schema mirrors the existing Postgres tables created by the old NestJS
 * backend's Prisma migrations (packages/database/prisma) — table/column
 * names match exactly (PascalCase tables, camelCase columns). Do NOT run
 * `drizzle-kit push`/`migrate` against prod; the schema here is for typed
 * queries only. New schema changes go through a hand-written SQL migration.
 */
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { building } from "$app/environment";
import { env } from "../env";
import * as schema from "./schema";

let _db: PostgresJsDatabase<typeof schema> | undefined;

function initDb(): PostgresJsDatabase<typeof schema> {
  if (!_db) {
    const isDev = env.NODE_ENV !== "production";
    const host = (() => {
      try {
        return new URL(env.DATABASE_URL).hostname;
      } catch {
        return "";
      }
    })();
    const isRemote = host !== "" && host !== "localhost" && host !== "127.0.0.1";

    const client = postgres(env.DATABASE_URL, {
      max: 10,
      idle_timeout: 30,
      connect_timeout: 15,
      prepare: false,
      ssl: isRemote ? "prefer" : false,
    });
    _db = drizzle(client, { schema, logger: isDev });
  }
  return _db;
}

export const db = new Proxy({} as PostgresJsDatabase<typeof schema>, {
  get(_, prop) {
    if (building) return undefined;
    return Reflect.get(initDb(), prop);
  },
});

export type DB = PostgresJsDatabase<typeof schema>;
export { schema };
