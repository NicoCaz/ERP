-- Product.sku pasa a opcional: los nombres agrupadores (ej. "SKYY SABORIZADOS")
-- no tienen un EAN propio. Sigue siendo unico; Postgres permite varios NULL.
ALTER TABLE "Product" ALTER COLUMN "sku" DROP NOT NULL;
