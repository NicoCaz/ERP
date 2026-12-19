/**
 * Server-side env validation. Runs once at module load (skipped during `vite build`).
 */
import { z } from "zod";
import { building } from "$app/environment";
import { env as runtimeEnv } from "$env/dynamic/private";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.string().min(16),
  JWT_EXPIRES_IN: z.string().default("12h"),
  ARCA_CUIT: z.string().default("00000000000"),
  ARCA_PUNTO_DE_VENTA: z.coerce.number().int().default(1),
  LLM_MODEL: z.string().default("gpt-4o-mini"),
  LLM_API_KEY: z.string().optional(),
  LLM_BASE_URL: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  OPENROUTER_API_KEY: z.string().optional(),
  // OpenObserve: events are sent only when URL, USER and PASSWORD are all set.
  OPENOBSERVE_URL: z.string().url().optional(),
  OPENOBSERVE_ORG: z.string().default("default"),
  OPENOBSERVE_STREAM: z.string().default("erp"),
  OPENOBSERVE_USER: z.string().optional(),
  OPENOBSERVE_PASSWORD: z.string().optional(),
  APP_RELEASE: z.string().optional(),
});

function parseEnv() {
  const result = schema.safeParse(runtimeEnv);
  if (!result.success) {
    const formatted = result.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    console.error("Invalid environment configuration:\n" + formatted);
    throw new Error("Invalid environment configuration. See log above.");
  }
  return result.data;
}

export const env = building ? ({} as ReturnType<typeof parseEnv>) : parseEnv();
