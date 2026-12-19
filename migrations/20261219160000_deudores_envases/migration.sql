-- Deudores y envases retornables: alias, vencimiento e incobrable por cliente, claves de
-- importación y movimientos de envases. Solo agrega; el saldo sigue en AccountTransaction.
-- Idempotent on purpose; no CONCURRENTLY because migrate.mjs runs the file as one multi-statement block.

-- 1. Client: búsqueda por alias, estado de cobranza e idempotencia del alta rápida.
ALTER TABLE "Client" ADD COLUMN IF NOT EXISTS "alias" TEXT;
ALTER TABLE "Client" ADD COLUMN IF NOT EXISTS "dueDate" DATE;
ALTER TABLE "Client" ADD COLUMN IF NOT EXISTS "uncollectible" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Client" ADD COLUMN IF NOT EXISTS "clientRequestId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Client_clientRequestId_key"
  ON "Client"("clientRequestId") WHERE "clientRequestId" IS NOT NULL;

-- 2. AccountTransaction: una fila importada por clave de origen, sin importar el cliente.
ALTER TABLE "AccountTransaction" ADD COLUMN IF NOT EXISTS "importKey" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "AccountTransaction_importKey_key"
  ON "AccountTransaction"("importKey") WHERE "importKey" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "AccountTransaction_clientId_seq_idx"
  ON "AccountTransaction"("clientId", "seq" DESC);

-- 3. Envases: cantidades con signo por tipo y etiqueta. Positivo = lo debe el cliente.
DO $$ BEGIN
  CREATE TYPE "ContainerKind" AS ENUM ('BOTTLE', 'CRATE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "ContainerMovement" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "seq" SERIAL NOT NULL,
  "clientId" UUID NOT NULL REFERENCES "Client"("id") ON UPDATE CASCADE,
  "kind" "ContainerKind" NOT NULL,
  "label" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL CHECK ("quantity" <> 0),
  "note" TEXT NOT NULL,
  "cashSessionId" UUID REFERENCES "CashSession"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "userId" UUID REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "clientRequestId" TEXT,
  "importKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "ContainerMovement_clientRequestId_key"
  ON "ContainerMovement"("clientRequestId") WHERE "clientRequestId" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "ContainerMovement_importKey_key"
  ON "ContainerMovement"("importKey") WHERE "importKey" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "ContainerMovement_clientId_idx" ON "ContainerMovement"("clientId");
CREATE INDEX IF NOT EXISTS "ContainerMovement_cashSessionId_idx"
  ON "ContainerMovement"("cashSessionId") WHERE "cashSessionId" IS NOT NULL;

-- 4. Idempotencia de deudores: huella completa de cada operación aceptada. Un reintento con
-- la misma clave (o la misma fila importada) y otra huella es un conflicto, nunca un éxito silencioso.
CREATE TABLE IF NOT EXISTS "DebtorRequest" (
  "clientRequestId" TEXT PRIMARY KEY,
  "importKey" TEXT,
  "clientId" UUID NOT NULL REFERENCES "Client"("id") ON UPDATE CASCADE,
  "fingerprint" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "DebtorRequest_importKey_key"
  ON "DebtorRequest"("importKey") WHERE "importKey" IS NOT NULL;
