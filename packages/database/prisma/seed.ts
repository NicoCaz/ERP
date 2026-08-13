import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import * as bcrypt from 'bcrypt';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (!adminPassword) {
    throw new Error(
      'SEED_ADMIN_PASSWORD es requerido. Setealo como variable de entorno antes de correr el seed.',
    );
  }

  // --- Usuario admin (propietario) ---
  const adminHash = await bcrypt.hash(adminPassword, 10);
  const admin = await prisma.user.upsert({
    where: { username: 'marisol' },
    update: { passwordHash: adminHash, role: 'PROPIETARIO' },
    create: {
      username: 'marisol',
      passwordHash: adminHash,
      role: 'PROPIETARIO',
      isActive: true,
    },
  });
  console.log(`Admin seeded: ${admin.username} (role: ${admin.role})`);

  // --- Cajero local de ejemplo (solo dev) ---
  const cajeroPassword = process.env.SEED_CAJERO_PASSWORD || adminPassword;
  const cajeroHash = await bcrypt.hash(cajeroPassword, 10);
  const cajero = await prisma.user.upsert({
    where: { username: 'cajero1' },
    update: { passwordHash: cajeroHash, role: 'CAJERO_LOCAL' },
    create: {
      username: 'cajero1',
      passwordHash: cajeroHash,
      role: 'CAJERO_LOCAL',
      isActive: true,
    },
  });
  console.log(`Cajero seeded: ${cajero.username} (role: ${cajero.role})`);

  // --- Listas de precios: solo Local (default/POS) y Mayorista (B2B) ---
  const localTier = await prisma.priceTier.upsert({
    where: { name: 'Local' },
    update: { isDefault: true },
    create: { name: 'Local', isDefault: true, isActive: true },
  });

  // Migrar "Mostrador" viejo a "Local" si existe
  const mostradorTier = await prisma.priceTier.findUnique({ where: { name: 'Mostrador' } });
  if (mostradorTier && mostradorTier.id !== localTier.id) {
    await prisma.productPrice.updateMany({
      where: { priceTierId: mostradorTier.id },
      data: { priceTierId: localTier.id },
    });
    await prisma.client.updateMany({
      where: { priceTierId: mostradorTier.id },
      data: { priceTierId: localTier.id },
    });
    await prisma.order.updateMany({
      where: { priceTierId: mostradorTier.id },
      data: { priceTierId: localTier.id },
    });
    await prisma.priceTier.update({
      where: { id: mostradorTier.id },
      data: { isActive: false, isDefault: false },
    });
    console.log('PriceTier "Mostrador" migrado a "Local"');
  }

  const mayoristaTier = await prisma.priceTier.upsert({
    where: { name: 'Mayorista' },
    update: {},
    create: { name: 'Mayorista', isDefault: false, isActive: true },
  });

  // Desactivar tiers extra (Kiosco, Balneario, etc.)
  await prisma.priceTier.updateMany({
    where: {
      name: { notIn: ['Local', 'Mayorista'] },
      isActive: true,
    },
    data: { isActive: false },
  });

  console.log(`PriceTiers seeded: Local (default POS), Mayorista (B2B)`);

  // --- Cliente Consumidor Final (para POS) ---
  const consumidorFinal = await prisma.client.upsert({
    where: { cuit: '00000000000' },
    update: { ivaCondition: 'CONSUMIDOR_FINAL', priceTierId: localTier.id },
    create: {
      name: 'Consumidor Final',
      cuit: '00000000000',
      ivaCondition: 'CONSUMIDOR_FINAL',
      priceTierId: localTier.id,
      creditLimit: 0,
      unlimitedCredit: false,
      isActive: true,
    },
  });
  console.log(`Cliente Consumidor Final seeded: ${consumidorFinal.name}`);

  // --- Categoría "Sistema" y producto genérico "Monto Ajuste" (para cobrar montos sueltos en POS) ---
  const sysCat = await prisma.category.upsert({
    where: { id: '00000000-0000-0000-0000-000000000001' },
    update: {},
    create: {
      id: '00000000-0000-0000-0000-000000000001',
      name: 'Sistema',
      isActive: false,
    },
  });

  await prisma.product.upsert({
    where: { sku: 'MONTO-AJUSTE' },
    update: { isStockManaged: false },
    create: {
      sku: 'MONTO-AJUSTE',
      name: 'Monto Ajuste',
      categoryId: sysCat.id,
      unitLabel: '$',
      isStockManaged: false,
      isActive: true,
    },
  });
  console.log('Producto genérico "Monto Ajuste" seeded (isStockManaged=false)');

  // --- Settings por defecto ---
  const existingSettings = await prisma.settings.findFirst();
  if (!existingSettings) {
    await prisma.settings.create({
      data: {
        businessName: 'Sede de Bebidas',
        address: 'Mar del Plata',
        ticketFooter: 'Gracias por su compra',
      },
    });
    console.log('Settings por defecto seeded');
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
