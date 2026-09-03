/**
 * Server-side env validation. Runs once at module load.
 */
import { z } from "zod";
import { building } from "$app/environment";
import { env as runtimeEnv } from "$env/dynamic/private";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.string().min(16),
  JWT_EXPIRES_IN: z.string().default("12h"),
  ARCA_ENV: z.enum(["homologacion", "produccion"]).default("homologacion"),
  ARCA_CUIT: z.string().default("00000000000"),
  ARCA_PUNTO_DE_VENTA: z.coerce.number().int().default(1),
  ARCA_CERT_PATH: z.string().optional(),
  ARCA_KEY_PATH: z.string().optional(),
  LLM_PROVIDER: z.string().default("openai"),
  LLM_MODEL: z.string().default("gpt-4o-mini"),
  LLM_API_KEY: z.string().optional(),
  LLM_BASE_URL: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  OPENROUTER_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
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

type EnvResult = ReturnType<typeof parseEnv>;
let _cached: EnvResult | undefined;

export const env = new Proxy({} as EnvResult, {
  get(_target, prop: string) {
    if (building) return "";
    if (!_cached) _cached = parseEnv();
    return _cached[prop as keyof EnvResult];
  },
});

export type Env = EnvResult;
