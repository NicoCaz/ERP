-- Soporte para N cajas fisicas independientes (Caja 1, Caja 2, Caja 3...)
ALTER TABLE "CashSession" ADD COLUMN IF NOT EXISTS "cajaNumber" integer NOT NULL DEFAULT 1;
