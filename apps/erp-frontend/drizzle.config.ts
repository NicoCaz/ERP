import { defineConfig } from "drizzle-kit";

// Carga ./.env si existe (Node >= 20.12); no pisa variables ya definidas.
try {
  process.loadEnvFile();
} catch {}

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL is required for drizzle-kit. Source your .env first: `set -a; . ./.env; set +a`.",
  );
}

// NOTE: schema/table names mirror the DB created by `migrations/`. Do not
// `db:push`/`db:migrate` against prod — this config exists for `db:studio` /
// ad-hoc introspection only.
export default defineConfig({
  schema: "./src/lib/server/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL,
  },
  verbose: true,
  strict: true,
});
