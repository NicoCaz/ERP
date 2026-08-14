-- La app corre sobre Drizzle, cuyo schema declara updatedAt con .defaultNow(): el INSERT
-- omite la columna y espera que la base la complete. Las tablas creadas con `prisma db push`
-- traian ese DEFAULT now(); las migraciones equivalentes lo generan sin default (Prisma
-- resuelve @updatedAt del lado del cliente), asi que al reconstruir la base desde el historial
-- todo INSERT de la app fallaba con null value in column "updatedAt" violates not-null.
-- Se restaura el default a nivel base, que es lo que el schema de Drizzle da por sentado.

ALTER TABLE "AccountTransaction" ALTER COLUMN "updatedAt" SET DEFAULT now();
ALTER TABLE "CashSession" ALTER COLUMN "updatedAt" SET DEFAULT now();
ALTER TABLE "Category" ALTER COLUMN "updatedAt" SET DEFAULT now();
ALTER TABLE "Client" ALTER COLUMN "updatedAt" SET DEFAULT now();
ALTER TABLE "DeliveryRoute" ALTER COLUMN "updatedAt" SET DEFAULT now();
ALTER TABLE "Driver" ALTER COLUMN "updatedAt" SET DEFAULT now();
ALTER TABLE "Expense" ALTER COLUMN "updatedAt" SET DEFAULT now();
ALTER TABLE "Inventory" ALTER COLUMN "updatedAt" SET DEFAULT now();
ALTER TABLE "Invoice" ALTER COLUMN "updatedAt" SET DEFAULT now();
ALTER TABLE "Order" ALTER COLUMN "updatedAt" SET DEFAULT now();
ALTER TABLE "Payment" ALTER COLUMN "updatedAt" SET DEFAULT now();
ALTER TABLE "PriceTier" ALTER COLUMN "updatedAt" SET DEFAULT now();
ALTER TABLE "Product" ALTER COLUMN "updatedAt" SET DEFAULT now();
ALTER TABLE "ProductPrice" ALTER COLUMN "updatedAt" SET DEFAULT now();
ALTER TABLE "Settings" ALTER COLUMN "updatedAt" SET DEFAULT now();
ALTER TABLE "StockMovement" ALTER COLUMN "updatedAt" SET DEFAULT now();
ALTER TABLE "User" ALTER COLUMN "updatedAt" SET DEFAULT now();
