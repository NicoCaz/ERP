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

  // --- PriceTier default (Mostrador) ---
  const defaultTier = await prisma.priceTier.upsert({
    where: { name: 'Mostrador' },
    update: {},
    create: {
      name: 'Mostrador',
      isDefault: true,
      isActive: true,
    },
  });
  console.log(`PriceTier default seeded: ${defaultTier.name}`);

  // --- Cliente Consumidor Final (para POS) ---
  const consumidorFinal = await prisma.client.upsert({
    where: { cuit: '00000000000' },
    update: { ivaCondition: 'CONSUMIDOR_FINAL' },
    create: {
      name: 'Consumidor Final',
      cuit: '00000000000',
      ivaCondition: 'CONSUMIDOR_FINAL',
      priceTierId: defaultTier.id,
      creditLimit: 0,
      unlimitedCredit: false,
      isActive: true,
    },
  });
  console.log(`Cliente Consumidor Final seeded: ${consumidorFinal.name}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
