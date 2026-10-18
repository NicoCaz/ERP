/**
 * Drizzle client — shared singleton (postgres-js driver).
 *
 * Schema mirrors the Postgres tables created by `migrations/` — table/column
 * names match exactly (PascalCase tables, camelCase columns). Do NOT run
 * `drizzle-kit push`/`migrate` against prod; the schema here is for typed
 * queries only. New schema changes go through a hand-written SQL migration.
 */
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { building } from "$app/environment";
import { env } from "../env";
import * as schemaBase from "./schema";
import { priceSignAlerts } from "./price-sign-table";

const schema = { ...schemaBase, priceSignAlerts };

export type DB = PostgresJsDatabase<typeof schema>;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

// postgres-js conecta recién en la primera query; en `vite build` no se crea el cliente.
// DATABASE_URL ya pasó por z.string().url(), así que new URL() no puede tirar.
const host = building ? "" : new URL(env.DATABASE_URL).hostname;
export const db: DB = building
  ? (undefined as unknown as DB)
  : drizzle(
      postgres(env.DATABASE_URL, {
        max: 10,
        idle_timeout: 30,
        connect_timeout: 15,
        prepare: false,
        ssl: host !== "" && host !== "localhost" && host !== "127.0.0.1" ? "prefer" : false,
      }),
      { schema, logger: env.NODE_ENV !== "production" },
    );

export { schema };
