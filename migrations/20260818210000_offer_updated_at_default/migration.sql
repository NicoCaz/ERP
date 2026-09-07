-- Offer se creó DESPUÉS de 20260814190000_updated_at_default_now, así que
-- quedó sin DEFAULT en updatedAt. Drizzle inserta DEFAULT y Postgres pone NULL
-- → "null value in column updatedAt violates not-null" al crear ofertas.
ALTER TABLE "Offer" ALTER COLUMN "updatedAt" SET DEFAULT now();
