CREATE TABLE IF NOT EXISTS "PriceSignAlert" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "productId" UUID NOT NULL REFERENCES "Product"("id"),
  "productName" TEXT NOT NULL,
  "tierName" TEXT NOT NULL,
  "oldPrice" NUMERIC(12, 2) NOT NULL,
  "newPrice" NUMERIC(12, 2) NOT NULL,
  "acknowledgedAt" TIMESTAMP,
  "acknowledgedBy" UUID REFERENCES "User"("id"),
  "createdAt" TIMESTAMP NOT NULL DEFAULT now()
);
