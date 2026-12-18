-- Empleados que cobran por día desde la caja, administrables desde la UI.
CREATE TABLE IF NOT EXISTS "CashEmployee" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "name" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMP NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "CashEmployee_name_lower_key"
  ON "CashEmployee" (lower("name"));

-- Empleados iniciales (idempotente; ya con Jero corregido).
INSERT INTO "CashEmployee" ("name")
SELECT v.name
FROM (VALUES ('Maxi'), ('Nico'), ('Jero')) AS v(name)
WHERE NOT EXISTS (
  SELECT 1 FROM "CashEmployee" e WHERE lower(e."name") = lower(v.name)
);

-- Migrar historial previo de Gero -> Jero en movimientos de caja y gastos.
UPDATE "CashMovement"
SET "payee" = 'Jero',
    "description" = CASE
      WHEN "description" LIKE 'Pago diario — Gero — %'
        THEN 'Pago diario — Jero — ' || substring("description" FROM char_length('Pago diario — Gero — ') + 1)
      ELSE "description"
    END,
    "updatedAt" = now()
WHERE "type" = 'SALARY' AND "payee" = 'Gero';

UPDATE "Expense"
SET "description" = 'Pago diario — Jero — ' || substring("description" FROM char_length('Pago diario — Gero — ') + 1),
    "updatedAt" = now()
WHERE "category" = 'SALARIES' AND "description" LIKE 'Pago diario — Gero — %';
