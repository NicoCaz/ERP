-- La tabla Settings se creo con `prisma db push` y nunca entro al historial de migraciones,
-- por eso 20260813233000_pos_surcharge fallaba al hacerle ALTER TABLE en una base limpia.
-- Se crea aca sin cardSurchargePercent: esa columna la agrega pos_surcharge.
CREATE TABLE IF NOT EXISTS "Settings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "businessName" TEXT NOT NULL DEFAULT 'Sede de Bebidas',
    "address" TEXT,
    "phone" TEXT,
    "ticketFooter" TEXT,
    "whatsappNumber" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Settings_pkey" PRIMARY KEY ("id")
);
